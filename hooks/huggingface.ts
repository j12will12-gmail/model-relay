// Hugging Face's models for LM Studio: plain functions over its public API's JSON. Requests are
// made in hub.ts.
import type { HubHit } from '../types'
import type { Fit, Hardware } from './hardware'
import { gb, judge, verdict } from './hardware'
import { LOAD_CONTEXTS } from './lmstudio'

const SITE = 'https://huggingface.co'
// Fewer tokens of context than this and Claude Code's own instructions leave no room to work.
const NEEDED = LOAD_CONTEXTS.at(-1)!

type Gguf = { total?: number; architecture?: string; context_length?: number; chat_template?: string }
export type HubModel = { id: string; gated?: boolean | string; downloads?: number; gguf?: Gguf; siblings?: { rfilename: string; size?: number }[] }
// `bytes` is the whole download, `text` the part of it that writes.
export type HubFile = { quant: string; bytes: number; text: number }

export const repoUrl = (repo: string) => `${SITE}/${repo}`
export const detailUrl = (repo: string) => `${SITE}/api/models/${repo}?blobs=true`
export const searchUrl = (words: string) =>
  `${SITE}/api/models?search=${encodeURIComponent(words)}&filter=gguf&gated=false&sort=downloads&direction=-1&limit=30&expand[]=gguf&expand[]=downloads`

// The model named by a pasted link or an owner/name; null when the text is a search.
export function repoOf(text: string) {
  const path = text.trim().replace(/^https?:\/\/(www\.)?huggingface\.co\//i, '')
  const match = /^([\w.-]+\/[\w.-]+?)(?:\/(?:tree|blob|resolve)\/.*)?\/?(?:[?#].*)?$/.exec(path)

  return match ? match[1]! : null
}

// Why Claude Code couldn't work with a model, however strong the computer; '' when it could.
export function unsuitable(m: HubModel) {
  if (m.gated) {
    return 'its owner asks people to request access on Hugging Face first'
  }
  if (!m.gguf) {
    return 'it has no GGUF files, the kind LM Studio runs; look for a version with GGUF in its name'
  }
  if (!(m.gguf.chat_template ?? '').includes('tools')) {
    return "it can't use tools, which Claude Code needs"
  }
  if ((m.gguf.context_length ?? 0) < NEEDED) {
    return `it can hold only ${m.gguf.context_length ?? 'an unknown number of'} tokens at once, and Claude Code needs ${NEEDED}`
  }

  return ''
}

// Compressed versions worth using, best trade of quality for size first. Anything smaller than
// these loses too much to be trusted with tools.
const QUANTS = ['Q4_K_M', 'Q4_K_S', 'Q4_0', 'Q5_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'IQ4_XS', 'Q3_K_L', 'Q3_K_M']

// A repository's downloads by version. A model in several parts counts whole, and a vision model's
// second file comes with every version. A version two different files claim is left out: which one
// LM Studio would fetch can't be told. So is a file far too small for the model's size: a helper
// that only speeds up the real one.
export function filesOf(m: HubModel): HubFile[] {
  const found = new Map<string, Map<string, number>>()
  const billions = sizeInName(m.id)?.total ?? 0
  let vision = 0
  for (const { rfilename, size = 0 } of m.siblings ?? []) {
    const name = rfilename.split('/').at(-1)!
    if (!/\.gguf$/i.test(name) || /imatrix|draft|^(?:mtp|dflash)/i.test(name)) {
      continue
    }
    if (/mmproj/i.test(name)) {
      vision = Math.max(vision, size)
      continue
    }
    const whole = name.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, '')
    const quant = /[-._](I?Q\d+(?:_[A-Z0-9]+)*)$/i.exec(whole)?.[1]?.toUpperCase()
    if (quant && size > 0) {
      const files = found.get(quant) ?? new Map<string, number>()
      files.set(whole, (files.get(whole) ?? 0) + size)
      found.set(quant, files)
    }
  }

  return QUANTS.flatMap(quant => {
    const files = found.get(quant)

    const text = files?.size === 1 ? [...files.values()][0]! : 0

    return text > billions * 0.3e9 ? [{ quant, bytes: text + vision, text }] : []
  })
}

// Billions of weights as names give them: "30B-A3B" has 30, of which 3 are in use for each word.
function sizeInName(id: string) {
  const [, total, active] = /(?<![\w.])(\d+(?:\.\d+)?)B(?:-A(\d+(?:\.\d+)?)B)?(?![a-z0-9])/i.exec(id) ?? []

  return total === undefined ? undefined : { total: Number(total), active: active === undefined ? undefined : Number(active) }
}

// How much of a file is read for each word: all of it, or a mixture of experts' part. Other models
// known to be such mixtures, by their architecture, leave it undefined.
export function activeBytes(m: HubModel, text: number) {
  const named = sizeInName(m.id)
  if (named?.active !== undefined) {
    return (text * named.active) / Math.max(named.total, (m.gguf?.total ?? 0) / 1e9)
  }

  return /moe|oss|mixtral|deepseek|next|minimax|llama4|inkling|nemotron_h/i.test(m.gguf?.architecture ?? '') ? undefined : text
}

// The best version of a model that runs on this computer, at full speed if any does, or with none
// the smallest there is, and how it does; null when the repository has no version worth using.
export function choose(m: HubModel, h: Hardware): { file: HubFile; fit: Fit } | null {
  const judged = filesOf(m).map(file => ({ file, fit: judge(h, file.bytes, activeBytes(m, file.text)) }))

  return judged.find(j => j.fit.state === 'fits') ?? judged.find(j => j.fit.state === 'partly') ?? judged.sort((a, b) => a.file.bytes - b.file.bytes)[0] ?? null
}

export function hubHit(m: HubModel, h: Hardware, isHere: boolean): HubHit | null {
  const best = choose(m, h)
  if (best === null) {
    return null
  }
  const { file, fit } = best

  return {
    repo: m.id,
    quant: file.quant,
    bytes: file.bytes,
    canAdd: fit.state !== 'no',
    isFull: fit.state === 'fits',
    text: `${file.quant}, ${gb(file.bytes / 1e9)}, ${isHere ? 'already downloaded, ' : ''}${verdict(h, fit)}`,
  }
}

export const hubAsText = (query: string, hits: HubHit[]) =>
  hits.length === 0
    ? noneFor(query)
    : [`Hugging Face models for "${query}":`, ...hits.map(h => `${h.repo}  -  ${h.text}`), 'Download one with: /huggingface add <owner/name>'].join('\n')

export const noneFor = (query: string) =>
  `No model on Hugging Face matches "${query}" that LM Studio can run and Claude Code can work with (it must be able to use tools and hold ${NEEDED} tokens).`

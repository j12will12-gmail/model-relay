// "Add or Remove Hugging Face Models": finding a model, checking that this computer can run it,
// having LM Studio download it, and deleting one.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Download, HubHit, HubPanel, Installed } from '../types'
import { addedModels, keepLocal, messageOf, readSettings, refresh, saveAdded } from './base'
import type { Hardware } from './hardware'
import { describe, gb, judge, mostGB, verdict } from './hardware'
import type { HubModel } from './huggingface'
import { detailUrl, activeBytes, filesOf, hubHit, noneFor, repoOf, repoUrl, searchUrl, unsuitable } from './huggingface'
import { estimate, fetchLocal, freeDisk, hardware, installed, progress, removeFiles, startDownload, unload } from './local'

// The values the band draws, as register.tsx declares them.
const note = atom({ plugin: 'model-relay', key: 'note' } as const, '')
const hub = atom({ plugin: 'model-relay', key: 'hub' } as const, null)
const downloads = atom({ plugin: 'model-relay', key: 'downloads' } as const, [])
const confirm = atom({ plugin: 'model-relay', key: 'confirm' } as const, null)

const SHOWN = 8
const POLL_MS = 2000
// Room left on the disk after a download.
const SPARE_BYTES = 5e9
// How often a finished download may be missing from LM Studio's list before giving up on it.
const PATIENT_FOR = 15

// Each panel's and search's number: closing the panel or a newer search moves it on, and a search
// whose number is no longer current has its result thrown away.
let run = 0
let timer: { cancel: () => void } | null = null
let isPolling = false

async function say($: EngineInterface, text: string) {
  await update($, note, () => text)
}

async function show($: EngineInterface, change: Partial<HubPanel>) {
  await update($, hub, panel => (panel === null ? null : { ...panel, ...change }))
}

const sizeOf = (bytes: number) => gb(bytes / 1e9)

async function get($: EngineInterface, url: string) {
  const res = await $.http.fetch(url, { headers: { 'User-Agent': 'model-relay' }, timeoutMs: 20000 }).catch(() => {
    throw new Error("Couldn't reach Hugging Face. Check your internet connection and try again.")
  })
  if (res.status === 401 || res.status === 404) {
    throw new Error('Hugging Face has no public model by that name.')
  }
  if (!res.ok) {
    throw new Error(`Hugging Face answered with status ${res.status}. Try again in a moment.`)
  }

  return res.text
}

export async function openHub($: EngineInterface) {
  const mine = ++run
  await update($, hub, () => ({ computer: '', busy: 'Checking this computer...', query: '', hits: [], here: [] }))
  await update($, confirm, () => null)
  await say($, '')
  try {
    const [h, here] = await Promise.all([hardware($), installed($)])
    if (mine === run) {
      await show($, { computer: describe(h), here, busy: '' })
    }
  } catch (err) {
    if (mine === run) {
      await show($, { busy: '' })
      await say($, messageOf(err))
    }
  }
}

export async function closeHub($: EngineInterface) {
  run += 1
  await update($, hub, () => null)
  await update($, confirm, () => null)
}

const isHere = (here: Installed[], repo: string) => here.some(m => m.path.toLowerCase().startsWith(`${repo.toLowerCase()}/`))

// The models that match, each with the version that suits this computer and the check's outcome:
// those that fit first. A pasted link or owner/name answers with that one, or says what is wrong
// with it.
export async function searchHub($: EngineInterface, text: string): Promise<HubHit[]> {
  const [h, here] = await Promise.all([hardware($), installed($)])
  const repo = repoOf(text)
  let models: HubModel[]
  if (repo !== null) {
    const model = await detail($, repo)
    const why = unsuitable(model)
    if (why) {
      throw new Error(`${model.id} can't be used: ${why}.`)
    }
    models = [model]
  } else {
    const found = JSON.parse(await get($, searchUrl(text))) as HubModel[]
    const fine = found.filter(m => unsuitable({ ...m, gated: false }) === '').slice(0, SHOWN)
    // One that fails to answer is left out rather than failing the search.
    models = (await Promise.all(fine.map(m => detail($, m.id).catch(() => null)))).filter(m => m !== null)
  }
  const hits = models.map(m => hubHit(m, h, isHere(here, m.id))).filter(hit => hit !== null)

  const rank = (hit: HubHit) => (hit.isFull ? 0 : hit.canAdd ? 1 : 2)

  return hits.sort((a, b) => rank(a) - rank(b))
}

async function detail($: EngineInterface, repo: string) {
  return JSON.parse(await get($, detailUrl(repo))) as HubModel
}

export async function findInHub($: EngineInterface, text: string) {
  const query = text.trim()
  if (query === '') {
    return
  }
  const mine = ++run
  await say($, '')
  await show($, { busy: `Searching Hugging Face for "${query}" and checking what fits this computer...` })
  let hits: HubHit[] = []
  let problem = ''
  try {
    hits = await searchHub($, query)
    problem = hits.length === 0 ? noneFor(query) : ''
  } catch (err) {
    problem = messageOf(err)
  }
  if (mine === run) {
    await show($, { busy: '', query, hits })
    await say($, problem)
  }
}

// Has LM Studio download a model, once a fresh check of its size against this computer's memory
// and free disk says it will run. Answers what happened.
export async function addFromHub($: EngineInterface, repo: string, quant?: string): Promise<string> {
  await show($, { busy: `Checking that ${repo} will run on this computer...` })
  try {
    const text = await checkAndStart($, repo, quant)
    await say($, text)

    return text
  } finally {
    await show($, { busy: '' })
  }
}

async function checkAndStart($: EngineInterface, repo: string, quant?: string) {
  const [h, model] = await Promise.all([hardware($), detail($, repo)])
  const why = unsuitable(model)
  if (why) {
    return `${model.id} wasn't added: ${why}.`
  }
  const wanted = quant ?? hubHit(model, h, false)?.quant
  const file = filesOf(model).find(f => f.quant === wanted)
  if (file === undefined) {
    return `${model.id} wasn't added: it has no version Model-Relay can use.`
  }
  const fit = judge(h, file.bytes, activeBytes(model, file.text))
  if (fit.state === 'no') {
    return `${model.id} wasn't added: ${verdict(h, fit)}.`
  }
  const waiting = await pending($)
  if (waiting.some(d => d.repo === model.id && d.quant === file.quant)) {
    return `${model.id} is already downloading.`
  }
  const there = (await installed($)).find(m => matches(m, model.id, file.quant))
  if (there) {
    return finish($, h, there)
  }
  const free = await freeDisk($).catch(() => undefined)
  const coming = waiting.reduce((sum, d) => sum + d.bytes - d.done, 0)
  if (free !== undefined && free < file.bytes + coming + SPARE_BYTES) {
    return `${model.id} wasn't added: it is ${sizeOf(file.bytes)}, and the disk LM Studio uses has ${sizeOf(free)} free.`
  }
  await fetchLocal($) // starts LM Studio's server when it is off
  const { status, job_id } = await startDownload($, repoUrl(model.id), file.quant)
  if (!job_id) {
    return `LM Studio didn't start the download (it said "${status}"). Look for ${model.id} in LM Studio.`
  }
  await savePending($, [...waiting, { job: job_id, repo: model.id, quant: file.quant, bytes: file.bytes, done: 0, tries: 0 }])
  watch($)

  return `Downloading ${model.id} (${file.quant}, ${sizeOf(file.bytes)}): ${verdict(h, fit)}. You can keep working, and it joins the dropdown when it's done. To cancel it, use Downloads in LM Studio.`
}

const matches = (m: Installed, repo: string, quant: string) => isHere([m], repo) && m.quant === quant

async function pending($: EngineInterface) {
  const stored = await $.store.get('downloads')

  return Array.isArray(stored) ? (stored as Download[]) : []
}

async function savePending($: EngineInterface, list: Download[]) {
  await $.store.set('downloads', list)
  await update($, downloads, () => list)
}

// Puts a downloaded model in the dropdown, with a warning should LM Studio's own estimate, which
// it can only make now, be more than this computer has.
async function finish($: EngineInterface, h: Hardware | null, m: Installed) {
  const label = `${m.name} (local)`
  await keepLocal($, { id: m.key, label, detail: `${m.name}, a local model from Hugging Face` })
  await refresh($)
  const needs = await estimate($, m.key).catch(() => undefined)
  const isTooMuch = h !== null && needs !== undefined && needs > mostGB(h)
  if ((await read($, hub)) !== null) {
    await show($, { here: await installed($) })
  }

  return isTooMuch
    ? `${label} is downloaded, but LM Studio now puts it at ${gb(needs)} of memory, more than this computer can give it. It may not load.`
    : `${label} is ready. Pick it from the dropdown to load it and switch to it.`
}

// Follows LM Studio's downloads until none is left. LM Studio does them by itself, so they go on
// with every session closed, and the next one to start picks them up here.
export function watch($: EngineInterface) {
  timer ??= $.clock.every(POLL_MS, () => {
    if (!isPolling) {
      isPolling = true
      poll($)
        .catch((err: unknown) => say($, `Something went wrong: ${messageOf(err)}`))
        .finally(() => {
          isPolling = false
        })
    }
  })
}

async function poll($: EngineInterface) {
  const list = await pending($)
  if (list.length === 0) {
    timer?.cancel()
    timer = null
    await update($, downloads, () => [])
    return
  }
  const left: Download[] = []
  const news: string[] = []
  for (const d of list) {
    const now = await progress($, d.job)
    if (now?.status === 'failed') {
      news.push(`LM Studio couldn't download ${d.repo}. Look at its Downloads for the reason, or try again.`)
    } else if (now?.status === 'completed' || now?.status === 'unknown') {
      // LM Studio forgets a download when it restarts, finished or not: its list of models tells.
      const m = (await installed($)).find(i => matches(i, d.repo, d.quant))
      if (m) {
        news.push(await finish($, await hardware($).catch(() => null), m))
      } else if (d.tries < PATIENT_FOR) {
        left.push({ ...d, tries: d.tries + 1 })
      } else {
        news.push(`LM Studio is no longer downloading ${d.repo}: it was cancelled, or LM Studio restarted. Add it again if you still want it.`)
      }
    } else {
      left.push({ ...d, done: now?.downloaded_bytes ?? d.done })
    }
  }
  // Another download may have been added meanwhile: only those looked at here are replaced.
  const looked = new Set(list.map(d => d.job))
  await savePending($, [...left, ...(await pending($)).filter(d => !looked.has(d.job))])
  for (const text of news) {
    await say($, text)
    $.ui.toast(text)
  }
}

export const downloadText = (d: Download) => `Downloading ${d.repo} (${d.quant}): ${Math.min(99, Math.floor((d.done / d.bytes) * 100))}% of ${sizeOf(d.bytes)}`

async function isInUse($: EngineInterface, key: string) {
  const env = (await readSettings($)).env ?? {}

  return env.ANTHROPIC_BASE_URL?.includes('localhost:1234') === true && env.ANTHROPIC_MODEL === key
}

export async function askToDelete($: EngineInterface, model: Installed) {
  if (await isInUse($, model.key)) {
    await say($, `New sessions use ${model.name}. Switch to another model first, then remove it.`)
    return
  }
  await say($, '')
  await update($, confirm, () => ({ kind: 'delete' as const, model, text: `Delete ${model.name} (${sizeOf(model.bytes)}) from this computer? To use it again you would have to download it again.` }))
}

export async function deleteModel($: EngineInterface, model: Installed) {
  await update($, confirm, () => null)
  await show($, { busy: `Removing ${model.name}...` })
  try {
    if (await isInUse($, model.key)) {
      throw new Error(`New sessions use ${model.name}. Switch to another model first, then remove it.`)
    }
    const theirs = (await fetchLocal($)).find(m => m.key === model.key)
    if (theirs) {
      await unload($, theirs)
    }
    await removeFiles($, model)
    await saveAdded($, (await addedModels($)).filter(a => !(a.provider === 'lmstudio' && a.model === model.key)))
    await refresh($)
    await show($, { here: (await installed($)).filter(m => m.path !== model.path), hits: [] })
    await say($, `Deleted ${model.name}, which frees ${sizeOf(model.bytes)}.`)
  } finally {
    await show($, { busy: '' })
  }
}

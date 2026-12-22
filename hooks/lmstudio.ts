// LM Studio's local models: plain functions over its model list. The request itself is made in
// register.tsx.
import type { SearchHit, SearchResult } from '../types'

// LM Studio's local server, on its default port. It answers in Anthropic's own format, so Claude
// Code talks to it directly and sessions stay on this computer.
export const LMSTUDIO_BASE_URL = 'http://localhost:1234'
export const LMSTUDIO_MODELS_URL = `${LMSTUDIO_BASE_URL}/api/v1/models`
// Claude Code's instructions and tools take about 13,000 tokens. With less context than this, too
// little is left to work in and it keeps summing up the conversation.
const MIN_CONTEXT = 40000
// What a model Model-Relay loads is given: the roomier one, or the smallest that will do.
export const LOAD_CONTEXTS = [65536, 40960]

// The tools a session on LM Studio is offered. LM Studio can't load tools on demand, so every tool
// offered goes with every request: a few MCP servers' worth is more than a local model's whole
// context, and the rest of Claude Code's own (scheduling, subagents, worktrees...) would be
// minutes of reading before its first word.
export const LOCAL_TOOLS = new Set([
  'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep', 'Bash', 'PowerShell', 'TaskStop', 'WebFetch', 'Skill', 'AskUserQuestion', 'ExitPlanMode',
])

// Whether a response's cached part is counted twice: `input_tokens` should leave out what the cache
// served, but LM Studio's includes it, and Claude Code adds the two. undefined when nothing was
// cached, which says nothing either way.
export const countsTwice = (usage: { input_tokens: number; cache_read_input_tokens: number }) =>
  usage.cache_read_input_tokens === 0 ? undefined : usage.cache_read_input_tokens <= usage.input_tokens

// Claude Code sums up a conversation once its count comes within this many tokens of the window.
const MARGIN = 33000

// The window to have Claude Code assume so that it sums up a conversation at the right moment for a
// model with `size` tokens of context. A small context gets a smaller margin than Claude Code's own,
// which would leave no room to work in; a count that runs double gets a window to match.
export function assumedWindow(size: number, isDouble: boolean) {
  const sumUpAt = Math.max(size - MARGIN, Math.floor(size * 0.6))

  return sumUpAt * (isDouble ? 2 : 1) + MARGIN
}

export const NO_LOCAL_MODELS = 'LM Studio has no chat models downloaded. Download one in LM Studio, then try again.'

export type LocalModel = {
  key: string
  type?: string
  display_name?: string
  max_context_length?: number
  loaded_instances?: { id?: string; config?: { context_length?: number } }[]
  capabilities?: { trained_for_tool_use?: boolean }
}

export const parseLocal = (text: string) => (JSON.parse(text) as { models: LocalModel[] }).models

const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// What the list says about a model where an OpenRouter model has its price: whether it is loaded,
// its context, and a warning when Claude Code is unlikely to work with it.
export function condition(m: LocalModel) {
  const loaded = m.loaded_instances?.[0]?.config?.context_length
  const parts: string[] = []
  if (loaded !== undefined) {
    parts.push(`loaded, ${withCommas(loaded)} context`)
    if (loaded < MIN_CONTEXT) {
      parts.push('too little context for Claude Code')
    }
  } else {
    parts.push(m.max_context_length ? `not loaded, up to ${withCommas(m.max_context_length)} context` : 'not loaded')
  }
  if (m.capabilities?.trained_for_tool_use !== true) {
    parts.push('not trained for tool use')
  }

  return parts.join(', ')
}

// The context Claude Code should assume for a model: what it is loaded with, or the most it can
// be loaded with while LM Studio hasn't loaded it.
export const windowOf = (m: LocalModel) => m.loaded_instances?.[0]?.config?.context_length ?? m.max_context_length

// What to tell the user as they switch to a model Claude Code may struggle with; '' when it looks fine.
export function advice(m: LocalModel) {
  const loaded = m.loaded_instances?.[0]?.config?.context_length
  const parts: string[] = []
  if (loaded === undefined) {
    parts.push(`It isn't loaded: load it in LM Studio with more than ${withCommas(MIN_CONTEXT)} tokens of context, then run /switchlmstudio.`)
  } else if (loaded < MIN_CONTEXT) {
    parts.push(`It is loaded with ${withCommas(loaded)} tokens of context, and Claude Code needs more than ${withCommas(MIN_CONTEXT)}. Reload it in LM Studio with more, then run /switchlmstudio.`)
  }
  if (m.capabilities?.trained_for_tool_use !== true) {
    parts.push("LM Studio doesn't list it as trained for tool use, so Claude Code may not work well with it.")
  }

  return parts.join(' ')
}

// The chat model LM Studio has loaded: with several, one trained for tool use comes first.
export function loadedModel(models: LocalModel[]) {
  const loaded = models.filter(m => m.type === 'llm' && (m.loaded_instances?.length ?? 0) > 0)

  return loaded.find(m => m.capabilities?.trained_for_tool_use === true) ?? loaded[0]
}

// One of LM Studio's models as the menus show it.
export function localHit(m: LocalModel): SearchHit {
  const name = m.display_name ?? m.key

  return { id: m.key, name, label: `${name} (local)`, price: condition(m), detail: `${name}, a local model in LM Studio`, rank: null }
}

// LM Studio's chat models (an embedding model can't hold a conversation). Those trained for tool
// use come first, as Claude Code leans on tools; the rest are listed with a warning, not hidden.
export function localModels(models: LocalModel[]): SearchResult {
  const untrained = (m: LocalModel) => Number(m.capabilities?.trained_for_tool_use !== true)
  const hits = models
    .filter(m => m.type === 'llm')
    .sort((a, b) => untrained(a) - untrained(b))
    .map(localHit)

  return { title: 'Models in LM Studio on this computer', hits, provider: 'lmstudio' }
}

// LM Studio's models as text, for the /lmstudio command.
export function localAsText(result: SearchResult) {
  if (result.hits.length === 0) {
    return NO_LOCAL_MODELS
  }
  const lines = result.hits.map(h => `${h.id}  -  ${h.name}, ${h.price}`)

  return [`${result.title}:`, ...lines, 'Switch to one with: /lmstudio <id>'].join('\n')
}

// Which model new sessions use: plain functions over the settings.json object. Reading and
// writing the file happens in register.tsx.
import type { AddedModel, SwitchChoice, SwitchState } from '../types'
import { LMSTUDIO_BASE_URL } from './lmstudio'

// Claude Code reads these from the `env` block of its user settings.json when a session starts.
// Switching to OpenRouter or LM Studio sets them; switching back removes exactly these. Nothing
// else in the file is ever changed, permissions included.
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api'
// Every model Claude Code may call: the main one, background tasks, helper agents, and the
// haiku/sonnet/opus aliases, so nothing falls back to a paid Claude model through OpenRouter.
const MODEL_KEYS = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
]
const KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', ...MODEL_KEYS]

// LM Studio's server asks for no key unless its "Require Authentication" setting is on; this
// placeholder and the extra entry are what LM Studio's own guide for Claude Code sets.
const LMSTUDIO_TOKEN = 'lmstudio'
const ATTRIBUTION_KEY = 'CLAUDE_CODE_ATTRIBUTION_HEADER'
// The model's real context, so Claude Code sums up a long conversation before it overflows.
// Without it Claude Code assumes a window far larger than a local model has.
const WINDOW_KEY = 'CLAUDE_CODE_MAX_CONTEXT_TOKENS'

// A local model can be silent for minutes while it reads Claude Code's instructions, and Claude
// Code gives up on a silent response after five. These let it wait thirty, the most it allows.
const PATIENCE: Record<string, string> = { CLAUDE_STREAM_IDLE_TIMEOUT_MS: '1800000', API_FORCE_IDLE_TIMEOUT: '0' }

// LM Studio refuses the form in which Claude Code loads tools on demand. Turned off, Claude Code
// doesn't try it first and have every such request refused.
const TOOL_SEARCH_KEY = 'ENABLE_TOOL_SEARCH'

// The context of the local model new sessions use, as the switch wrote it; undefined when none is set.
export function windowIn(settings: Settings) {
  const env = settings.env ?? {}
  const size = Number(env[WINDOW_KEY])

  return isLmStudio(env) && size > 0 ? size : undefined
}

function withoutLmStudioKeys(env: Record<string, string>) {
  delete env[ATTRIBUTION_KEY]
  delete env[TOOL_SEARCH_KEY]
  delete env[WINDOW_KEY]
  for (const key of Object.keys(PATIENCE)) {
    delete env[key]
  }
}

const ANTHROPIC: SwitchChoice = { key: 'anthropic', label: 'Anthropic (Claude login)', detail: "Anthropic's Claude models on your Claude login" }
// The built-in LM Studio choice: whichever model LM Studio has loaded when it is picked, so it
// has no model id of its own.
export const LMSTUDIO_KEY = 'lmstudio'
const LMSTUDIO: SwitchChoice = { key: LMSTUDIO_KEY, label: 'LM Studio (local model)', detail: 'the model loaded in LM Studio on this computer', provider: 'lmstudio' }
// The built-in OpenRouter choices; models the user adds join them. key: [model id, label, detail]
export const BUILT_IN: Record<string, [string, string, string]> = {
  free: ['openrouter/free', 'OpenRouter free router', "OpenRouter's free router (a different free model each request)"],
  coder: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra (free coder)', 'NVIDIA Nemotron 3 Ultra, a free coding model'],
  qwen: ['qwen/qwen3-coder', 'Qwen3 Coder (paid)', 'Qwen3 Coder, paid (about $0.30 in / $1.00 out per million tokens)'],
  gpt: ['openai/gpt-6.1-terra', 'GPT-6.1 Terra (OpenAI, paid)', 'OpenAI GPT-6.1 Terra, paid (about $1.00 in / $5.00 out per million tokens)'],
}
export const isBuiltIn = (model: string) => Object.values(BUILT_IN).some(([id]) => id === model.toLowerCase())

export type Settings = Record<string, unknown> & { env?: Record<string, string> }

export function parseSettings(text: string, path: string): Settings {
  try {
    return JSON.parse(text) as Settings
  } catch {
    // Never overwrite a file this plugin can't read.
    throw new Error(`${path} isn't valid JSON, so model-relay left it alone. Fix the file, then try again.`)
  }
}

export const formatSettings = (settings: Settings) => `${JSON.stringify(settings, null, 2)}\n`

const isOpenRouter = (env: Record<string, string>) => (env.ANTHROPIC_BASE_URL ?? '').includes('openrouter.ai')
const isLmStudio = (env: Record<string, string>) => env.ANTHROPIC_BASE_URL === LMSTUDIO_BASE_URL

// The dropdown key of one of LM Studio's models, so it never collides with an OpenRouter id.
export const localKey = (model: string) => `lmstudio:${model}`

// What the plugin keeps in its store, read defensively.
export const asAdded = (stored: unknown): AddedModel[] => (Array.isArray(stored) ? (stored as AddedModel[]) : [])
export const asLastModel = (stored: unknown) => (typeof stored === 'string' && stored !== '' ? stored : BUILT_IN.free![0])

export function stateFrom(settings: Settings, added: AddedModel[]): SwitchState {
  const env = settings.env ?? {}
  const mode = isOpenRouter(env) ? 'openrouter' : isLmStudio(env) ? 'lmstudio' : 'anthropic'
  const model = mode === 'anthropic' ? null : (env.ANTHROPIC_MODEL ?? null)
  const theirs: SwitchChoice[] = added.map(a => ({
    key: a.provider ? localKey(a.model) : a.model,
    model: a.model,
    label: a.label,
    detail: a.detail,
    custom: true,
    provider: a.provider,
  }))
  // The same id can be OpenRouter's and LM Studio's: only the one where sessions go is current.
  const provider = mode === 'lmstudio' ? mode : undefined
  const builtIn: SwitchChoice[] = Object.entries(BUILT_IN).map(([key, [id, label, detail]]) => ({ key, model: id, label, detail }))
  const listed = [...builtIn, ...theirs].find(c => c.model === model && c.provider === provider)
  // While sessions go to a local model the user never added, LM Studio's own entry names it.
  const local: SwitchChoice =
    mode === 'lmstudio' && listed === undefined && model !== null
      ? { ...LMSTUDIO, label: `LM Studio: ${model}`, detail: 'the model it had loaded when you switched' }
      : LMSTUDIO
  const choices: SwitchChoice[] = [ANTHROPIC, ...builtIn, local, ...theirs]
  const choice = mode === 'anthropic' ? ANTHROPIC : (listed ?? (local === LMSTUDIO ? undefined : local))
  const where = mode === 'lmstudio' ? 'LM Studio on this computer' : 'OpenRouter'
  const summary =
    mode === 'anthropic'
      ? 'New sessions use Anthropic (your Claude login).'
      : `New sessions use ${where}: ${choice?.detail ?? 'a model not in the list'} (${model ?? 'no model set'}).`

  return { mode, model, current: choice?.key ?? 'other', summary, choices }
}

// The settings with the OpenRouter or LM Studio entries removed, or 'already' when there are none.
export function withAnthropic(settings: Settings): Settings | 'already' {
  const env = { ...(settings.env ?? {}) }
  if (!isOpenRouter(env) && !isLmStudio(env)) {
    return 'already'
  }
  if (isLmStudio(env)) {
    withoutLmStudioKeys(env)
  }
  for (const key of KEYS) {
    delete env[key]
  }
  const next: Settings = { ...settings, env }
  if (Object.keys(env).length === 0) {
    delete next.env
  }

  return next
}

// The settings pointing new sessions at OpenRouter with `model`. The key is the one the user gave
// the plugin's settings; with none, an OpenRouter key already in settings.json is left where it is.
export function withModel(settings: Settings, model: string, apiKey: string): Settings | 'already' | 'no-key' {
  const env = { ...(settings.env ?? {}) }
  const keepsKey = apiKey === '' && isOpenRouter(env) && Boolean(env.ANTHROPIC_AUTH_TOKEN)
  if (apiKey === '' && !keepsKey) {
    return 'no-key'
  }
  if (isOpenRouter(env) && MODEL_KEYS.every(k => env[k] === model) && (keepsKey || env.ANTHROPIC_AUTH_TOKEN === apiKey)) {
    return 'already'
  }
  if (isLmStudio(env)) {
    withoutLmStudioKeys(env)
  }
  env.ANTHROPIC_BASE_URL = OPENROUTER_BASE_URL
  if (!keepsKey) {
    env.ANTHROPIC_AUTH_TOKEN = apiKey
  }
  env.ANTHROPIC_API_KEY = ''
  for (const key of MODEL_KEYS) {
    env[key] = model
  }

  return { ...settings, env }
}

// The settings pointing new sessions at LM Studio's local server with `model`, whose context is
// `window` tokens when LM Studio says. No key of the user's is involved: an OpenRouter key in
// settings.json is replaced by LM Studio's placeholder.
export function withLmStudio(settings: Settings, model: string, window?: number): Settings | 'already' {
  const env = { ...(settings.env ?? {}) }
  const size = window === undefined ? undefined : String(window)
  if (isLmStudio(env) && MODEL_KEYS.every(k => env[k] === model) && env[WINDOW_KEY] === size) {
    return 'already'
  }
  env.ANTHROPIC_BASE_URL = LMSTUDIO_BASE_URL
  env.ANTHROPIC_AUTH_TOKEN = LMSTUDIO_TOKEN
  env.ANTHROPIC_API_KEY = ''
  env[ATTRIBUTION_KEY] = '0'
  env[TOOL_SEARCH_KEY] = 'false'
  Object.assign(env, PATIENCE)
  if (size === undefined) {
    delete env[WINDOW_KEY]
  } else {
    env[WINDOW_KEY] = size
  }
  for (const key of MODEL_KEYS) {
    env[key] = model
  }

  return { ...settings, env }
}

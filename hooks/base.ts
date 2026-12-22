// What register.tsx and hub.ts share: Claude Code's settings.json and the models the user added.
import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { AddedModel, SwitchState } from '../types'
import type { Settings } from './switching'
import { asAdded, formatSettings, parseSettings, stateFrom } from './switching'

const setting = atom({ plugin: 'model-relay', key: 'setting' } as const, null)

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

// Claude Code's user settings.json, where the env block that picks the model lives.
export async function settingsPath($: EngineInterface) {
  const dir = await $.env.get('CLAUDE_CONFIG_DIR')
  if (dir) {
    return `${dir}/settings.json`
  }
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  if (!home) {
    throw new Error('Could not find your home folder.')
  }

  return `${home}/.claude/settings.json`
}

export async function readSettings($: EngineInterface): Promise<Settings> {
  const path = await settingsPath($)

  return (await $.fs.exists(path)) ? parseSettings(await $.fs.read(path), path) : {}
}

export async function writeSettings($: EngineInterface, settings: Settings) {
  await $.fs.write(await settingsPath($), formatSettings(settings))
}

// The models the user added, and the OpenRouter model used last, in the plugin's own store.
export async function addedModels($: EngineInterface) {
  return asAdded(await $.store.get('added'))
}

export async function saveAdded($: EngineInterface, models: AddedModel[]) {
  await $.store.set('added', models)
}

export function labelOf(state: SwitchState) {
  const choice = state.choices.find(c => c.key === state.current)

  return choice ? choice.label : (state.model ?? 'unknown model')
}

export async function refresh($: EngineInterface) {
  const state = stateFrom(await readSettings($), await addedModels($))
  await update($, setting, () => state)
  $.ui.status(`Model: ${labelOf(state)}`)

  return state
}

// Keeps one of LM Studio's models in the dropdown; false when it is there already. Nothing is
// looked up: the model came from LM Studio's own list.
export async function keepLocal($: EngineInterface, hit: { id: string; label: string; detail: string }) {
  const added = await addedModels($)
  if (added.some(a => a.provider === 'lmstudio' && a.model === hit.id)) {
    return false
  }
  await saveAdded($, [...added, { model: hit.id, label: hit.label, detail: hit.detail, provider: 'lmstudio' }])

  return true
}

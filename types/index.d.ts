// Where a model runs when it isn't OpenRouter's: LM Studio, on this computer.
export type Provider = 'lmstudio'
// One entry of the dropdown: Anthropic, a built-in OpenRouter model, or one the user added
// (`provider` set when it is LM Studio's, not OpenRouter's).
export type SwitchChoice = { key: string; label: string; detail: string; model?: string; custom?: boolean; provider?: Provider }
// What new sessions will use, read from settings.json, and the choices to switch between.
export type SwitchState = {
  mode: 'anthropic' | 'openrouter' | 'lmstudio'
  model: string | null
  current: string
  summary: string
  choices: SwitchChoice[]
}
// One model from OpenRouter's catalog (tool-capable models only); `rank` is its place in
// OpenRouter's ranking when the search was for a type such as coding. For one of LM Studio's
// models `price` says whether it is loaded and how much context it has.
export type SearchHit = { id: string; name: string; label: string; price: string; detail: string; rank: number | null }
// A search's answer: a heading saying what the list is, and the models.
export type SearchResult = { title: string; hits: SearchHit[]; provider?: Provider }
// The add/remove panel while it is open: what was searched and what came back.
export type Manage = { query: string; title: string; hits: SearchHit[]; provider?: Provider }
// A model the user added to the dropdown, kept in the plugin's store across sessions.
export type AddedModel = { model: string; label: string; detail: string; provider?: Provider }

// A model on Hugging Face, in the version that suits this computer best, and what the check of it
// said. `canAdd` is false when it wouldn't run here, `isFull` true when it does at full speed.
export type HubHit = { repo: string; quant: string; bytes: number; canAdd: boolean; isFull: boolean; text: string }
// A Hugging Face model on this computer: LM Studio's key for it, and its file in LM Studio's folder.
export type Installed = { key: string; name: string; path: string; bytes: number; quant: string }
// The Hugging Face panel: this computer, what was searched and came back, and what is here already.
// `busy` is what it is doing right now, '' when nothing.
export type HubPanel = { computer: string; busy: string; query: string; hits: HubHit[]; here: Installed[] }
// A download LM Studio is doing, kept in the store so any session can finish it. `done` is bytes.
export type Download = { job: string; repo: string; quant: string; bytes: number; done: number; tries: number }
export type Confirm = { kind: 'delete'; model: Installed; text: string } | { kind: 'load'; key: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    // `searching`: what the search box is looking for right now, or null when no search runs.
    // `hub`: the Hugging Face panel while it is open. `downloads`: what LM Studio is fetching.
    // `confirm`: a question the user must answer before something is deleted or replaced.
    'model-relay': {
      setting: SwitchState | null
      note: string
      manage: Manage | null
      searching: string | null
      hub: HubPanel | null
      downloads: Download[]
      confirm: Confirm | null
    }
  }
}

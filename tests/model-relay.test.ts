import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

// Everything beneath the plugin is faked here: settings.json, OpenRouter's catalog, the store.
const HOME = 'C:/Users/me'
const SETTINGS = `${HOME}/.claude/settings.json`
const KEY = { options: { openrouter_api_key: 'sk-or-test' } }

const model = (id: string, name: string, prompt: string, completion: string, params: string[], image = false) => ({
  id,
  name,
  pricing: { prompt, completion },
  supported_parameters: params,
  architecture: { input_modalities: image ? ['image', 'text'] : ['text'] },
})
const CATALOG = [
  model('deepseek/deepseek-v4-pro', 'DeepSeek: DeepSeek V4 Pro', '0.00000021', '0.00000042', ['tools', 'reasoning']),
  model('deepseek/deepseek-v4-flash:free', 'DeepSeek: DeepSeek V4 Flash (free)', '0', '0', ['tools']),
  model('meta-llama/llama-5-70b', 'Meta: Llama 5 70B', '0.0000001', '0.0000003', ['tools'], true),
  model('acme/no-tools', 'Acme: No Tools', '0', '0', ['temperature']),
  model('qwen/qwen3-coder', 'Qwen: Qwen3 Coder 480B A35B', '0.0000003', '0.000001', ['tools']),
  model('openai/gpt-6.1-terra', 'OpenAI: GPT-6.1 Terra', '0.000001', '0.000005', ['tools']),
  model('openai/gpt-6.1-terra:batch', 'OpenAI: GPT-6.1 Terra', '0.0000005', '0.0000025', ['tools']),
  model('openai/gpt-6-luna', 'OpenAI: GPT-6 Luna', '0.0000001', '0.0000005', ['tools']),
  model('openai/text-embed-4', 'OpenAI: Text Embed 4', '0.0000001', '0', ['temperature']),
  // A router that picks a model per request: OpenRouter lists its price as -1.
  model('openrouter/auto', 'Auto Router', '-1', '-1', ['tools']),
]
// What LM Studio's local server lists: a loaded model, an embedding model, one not trained for
// tool use, and one that is.
const local = (key: string, display_name: string, type: string, max: number, tools: boolean, loaded?: number) => ({
  key,
  display_name,
  type,
  max_context_length: max,
  loaded_instances: loaded === undefined ? [] : [{ id: key, config: { context_length: loaded } }],
  capabilities: { trained_for_tool_use: tools },
})
const LOCAL = [
  local('qwen2.5-vl-7b-instruct', 'Qwen2.5 VL 7B Instruct', 'llm', 128000, false),
  local('text-embedding-nomic-embed-text-v1.5', 'Nomic Embed Text v1.5', 'embedding', 2048, false),
  local('thinkingmachines/inkling-2-mini', 'Inkling 2 Mini', 'llm', 1048576, true, 65536),
  local('qwen/qwen3-vl-4b', 'Qwen3 VL 4B', 'llm', 262144, true),
]
// OpenRouter's programming ranking, best first; the model without tools is ranked but never shown.
const CODING = ['meta-llama/llama-5-70b', 'acme/no-tools', 'deepseek/deepseek-v4-pro']

type World = {
  settings?: object | string // what settings.json holds at the start; absent, no file
  status?: number // OpenRouter's answer to the catalog request
  slow?: { clock: MockClock; ms: number } // OpenRouter answers only after this long
  env?: Record<string, string>
  lmstudio?: 'off' | 'locked' | 'idle' // LM Studio's server isn't running, asks for a token, or has no model loaded
  stored?: Record<string, unknown> // what the plugin's store holds from earlier sessions
  only?: string // the one local model LM Studio has loaded, in place of Inkling
  noLoad?: string // why LM Studio refuses to load a model
}

function world(on: On, { settings, status = 200, slow, env = { USERPROFILE: HOME }, lmstudio, stored, only, noLoad }: World = {}) {
  mock.env(on, env)
  mock.store(on, stored)
  // Paths reach the hooks beneath in the platform's own spelling (backslashes on Windows).
  const norm = (path: string) => path.split('\\').join('/')
  const files = new Map<string, string>()
  if (settings !== undefined) {
    const path = env.CLAUDE_CONFIG_DIR ? `${env.CLAUDE_CONFIG_DIR}/settings.json` : SETTINGS
    files.set(path, typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2))
  }
  const writes: string[] = []
  on('fs.exists', async (_$, e) => ({ value: files.has(norm(e.path)) }))
  on('fs.read', async (_$, e) => {
    const text = files.get(norm(e.path))
    if (text === undefined) {
      throw new Error(`ENOENT: ${e.path}`)
    }
    return { value: text }
  })
  on('fs.write', async (_$, e) => {
    files.set(norm(e.path), e.text)
    writes.push(norm(e.path))
    return { value: undefined }
  })

  // LM Studio's tools, when a test needs them, sit above this: with none, nothing can be run.
  on('process.run', async () => {
    throw new Error('ENOENT')
  })

  const fetched: string[] = []
  const sent: { url: string; body: Record<string, unknown> }[] = []
  let loaded = LOCAL.map(m => ({ ...m, loaded_instances: (only ? m.key === only : m.loaded_instances.length > 0) ? [{ id: m.key, config: { context_length: 65536 } }] : [] }))
  if (lmstudio === 'idle') {
    loaded = LOCAL.map(m => ({ ...m, loaded_instances: [] }))
  }
  on('http.fetch', async (_$, e) => {
    fetched.push(e.url)
    if (/localhost:1234.*models\/(load|unload)$/.test(e.url)) {
      const body = JSON.parse(String(e.init?.body)) as Record<string, unknown>
      sent.push({ url: e.url.split('/').at(-1)!, body })
      if (noLoad && e.url.endsWith('/load')) {
        return { value: { status: 400, ok: false, headers: {}, text: JSON.stringify({ error: { message: noLoad } }) } }
      }
      loaded = loaded.map(m =>
        m.key === (body.model ?? body.instance_id) ? { ...m, loaded_instances: body.model ? [{ id: m.key, config: { context_length: Number(body.context_length) } }] : [] } : m,
      )
      return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    }
    if (e.url.startsWith('http://localhost:1234/')) {
      if (lmstudio === 'off') {
        throw new Error('connect ECONNREFUSED 127.0.0.1:1234')
      }
      const answer = lmstudio === 'locked' ? 401 : 200
      return { value: { status: answer, ok: answer === 200, headers: {}, text: JSON.stringify({ models: loaded }) } }
    }
    if (slow) {
      await slow.clock.sleep(slow.ms)
    }
    const category = new URL(e.url).searchParams.get('category')
    const data = category === 'programming' ? CODING.map(id => CATALOG.find(m => m.id === id)) : category ? [] : CATALOG
    const text = JSON.stringify({ data })
    return { value: { status, ok: status >= 200 && status < 300, headers: {}, text } }
  })

  const commands: string[] = []
  const status_: string[] = []
  const toasts: string[] = []
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  on('command.register', async (_$, e) => {
    commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('ui.status', async (_$, e) => {
    status_.push(e.text ?? '')
    return { value: undefined }
  })
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  const read = (path = SETTINGS) => JSON.parse(files.get(path) ?? '{}') as { env?: Record<string, string> } & Record<string, unknown>

  return { files, sent, writes, fetched, commands, status: status_, toasts, read }
}

const START = { cwd: 'C:/work', surface: 'terminal', isInteractive: true } as const
const typed = (command: string, args = '') => ({
  command,
  args,
  origin: { kind: 'composer' } as const,
  presentation: { isFullscreen: false, columns: 100 },
})
const BAND = {
  plugin: 'model-relay',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const OPENROUTER_QWEN = {
  env: {
    ANTHROPIC_BASE_URL: 'https://openrouter.ai/api',
    ANTHROPIC_AUTH_TOKEN: 'sk-or-old',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: 'qwen/qwen3-coder',
  },
}

test('the dropdown and status line show the model new sessions use', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: OPENROUTER_QWEN })
  await $.session.start(START)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ key: 'model' }))?.props.value).toBe('qwen')
    await ui.unmount()
  }
  expect(w.status.at(-1)).toBe('Model: Qwen3 Coder (paid)')
  expect(w.writes).toEqual([])
})

test('switching to OpenRouter writes only its env entries, and switching back removes only those', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: { permissions: { defaultMode: 'auto' }, theme: 'dark', env: { MY_VAR: 'keep' } } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('anthropic')

  await ui.select({ key: 'model', value: 'qwen' })
  const on_ = w.read()
  expect(on_.permissions).toEqual({ defaultMode: 'auto' })
  expect(on_.theme).toBe('dark')
  expect(on_.env).toEqual({
    MY_VAR: 'keep',
    ANTHROPIC_BASE_URL: 'https://openrouter.ai/api',
    ANTHROPIC_AUTH_TOKEN: 'sk-or-test',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: 'qwen/qwen3-coder',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: 'qwen/qwen3-coder',
    ANTHROPIC_SMALL_FAST_MODEL: 'qwen/qwen3-coder',
    ANTHROPIC_DEFAULT_SONNET_MODEL: 'qwen/qwen3-coder',
    ANTHROPIC_DEFAULT_OPUS_MODEL: 'qwen/qwen3-coder',
    CLAUDE_CODE_SUBAGENT_MODEL: 'qwen/qwen3-coder',
  })
  expect(w.files.get(SETTINGS)?.endsWith('}\n')).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Switched to Qwen3 Coder \(paid\)\. Start a new session/ })).toBeDefined()
  expect(w.toasts.at(-1)).toMatch(/Switched to Qwen3 Coder/)

  await ui.select({ key: 'model', value: 'anthropic' })
  expect(w.read()).toEqual({ permissions: { defaultMode: 'auto' }, theme: 'dark', env: { MY_VAR: 'keep' } })
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('anthropic')
  await ui.unmount()
})

test('without an OpenRouter key it says how to set one and changes nothing', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: { theme: 'dark' } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'model', value: 'free' })
  expect(await ui.find({ type: 'Text', text: /Set your OpenRouter API key first: run \/plugin configure model-relay/ })).toBeDefined()
  expect(w.writes).toEqual([])
  await ui.unmount()
})

test('an OpenRouter key already in settings.json is kept when the plugin has none', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: OPENROUTER_QWEN })
  await $.session.start(START)
  expect((await $.command.run(typed('switchcoder')))?.text).toMatch(/Switched to Nemotron 3 Ultra/)
  expect(w.read().env?.ANTHROPIC_AUTH_TOKEN).toBe('sk-or-old')
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('nvidia/nemotron-3-ultra-550b-a55b:free')
})

test('a settings.json that is not valid JSON is reported and left alone', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: '{ "theme": "dark", ' })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /isn't valid JSON, so model-relay left it alone/ })).toBeDefined()
  await ui.unmount()
  expect((await $.command.run(typed('switchqwen')))?.text).toMatch(/isn't valid JSON/)
  expect(w.writes).toEqual([])
})

test("typing a type such as coding lists OpenRouter's ranking for it", async ($, on) => {
  mock.clock(on)
  const w = world(on)
  await $.session.start(START)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'manage' })
    expect((await ui.find({ key: 'search' }))?.props.placeholder).toMatch(/name, model id, or type/)
    await ui.input({ key: 'search', text: 'coding' })
    expect(w.fetched.at(-1)).toBe('https://openrouter.ai/api/v1/models?category=programming')
    expect(await ui.find({ type: 'Text', text: /top coding models, in its ranking order/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /#1 Meta: Llama 5 70B \(paid\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /#3 DeepSeek: DeepSeek V4 Pro \(paid\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /No Tools/ })).toBeUndefined()

    // A type and a name together, and an ability.
    await ui.input({ key: 'search', text: 'coding deepseek' })
    expect(await ui.find({ type: 'Text', text: /Llama/ })).toBeUndefined()
    await ui.input({ key: 'search', text: 'vision' })
    expect(await ui.find({ type: 'Text', text: /OpenRouter models with vision/ })).toBeDefined()
    expect((await ui.find({ key: 'add-0' }))?.props.label).toBe('Add')
    expect(await ui.find({ key: 'add-1' })).toBeUndefined()
    await ui.press({ key: 'done' })
    await ui.unmount()
  }
})

test('an added model joins the dropdown, picking it switches to its id, and it can be removed', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.select({ key: 'model', value: '__manage' })
  await ui.input({ key: 'search', text: 'deepseek' })
  // Free models come first in a name search.
  expect(await ui.find({ type: 'Text', text: /^ DeepSeek: DeepSeek V4 Flash \(free\)/ })).toBeDefined()
  await ui.press({ key: 'add-0' })
  expect(await ui.find({ key: 'search' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Added DeepSeek: DeepSeek V4 Flash \(free\)/ })).toBeDefined()

  await ui.select({ key: 'model', value: 'deepseek/deepseek-v4-flash:free' })
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('deepseek/deepseek-v4-flash:free')
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('deepseek/deepseek-v4-flash:free')

  await ui.press({ key: 'manage' })
  expect(await ui.find({ type: 'Text', text: /Models you added/ })).toBeDefined()
  await ui.press({ key: 'remove-0' })
  expect(await ui.find({ type: 'Text', text: /Removed deepseek\/deepseek-v4-flash:free/ })).toBeDefined()
  expect(await ui.find({ key: 'remove-0' })).toBeUndefined()
  await ui.unmount()
})

test("a pasted model id is added straight away; ids that don't exist or can't use tools are refused", async ($, on) => {
  mock.clock(on)
  world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'manage' })
  await ui.input({ key: 'search', text: 'meta-llama/llama-5-70b' })
  expect(await ui.find({ key: 'search' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Added Meta: Llama 5 70B \(paid\)/ })).toBeDefined()
  await ui.unmount()

  expect((await $.command.run(typed('addmodel', 'meta-llama/llama-5-70b')))?.text).toMatch(/already in the list/)
  expect((await $.command.run(typed('addmodel', 'acme/no-tools')))?.text).toMatch(/can't use tools, which Claude Code needs/)
  expect((await $.command.run(typed('addmodel', 'nope/nothing')))?.text).toMatch(/OpenRouter has no model with the id "nope\/nothing"/)
  expect((await $.command.run(typed('removemodel', 'qwen/qwen3-coder')))?.text).toMatch(/built in and can't be removed/)
})

test('Stop ends a slow search, and its late answer is thrown away', async ($, on) => {
  const clock = mock.clock(on)
  world(on, { slow: { clock, ms: 15000 } })
  await $.session.start(START)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'manage' })
    await ui.input({ key: 'search', text: 'coding' })
    expect(await ui.find({ type: 'Text', text: /Searching OpenRouter for "coding"/ })).toBeDefined()
    await ui.press({ key: 'stop' })
    expect(await ui.find({ key: 'stop' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Stopped searching for "coding"/ })).toBeDefined()
    await clock.advance(15000)
    expect(await ui.find({ key: 'add-0' })).toBeUndefined()

    // A new search works as usual.
    await ui.input({ key: 'search', text: 'deepseek' })
    await clock.advance(15000)
    expect((await ui.find({ key: 'add-0' }))?.props.label).toBe('Add')
    await ui.press({ key: 'done' })
    await ui.unmount()
  }
})

test('Done during a search closes the panel and drops the search', async ($, on) => {
  const clock = mock.clock(on)
  world(on, { slow: { clock, ms: 15000 } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'manage' })
  await ui.input({ key: 'search', text: 'coding' })
  await ui.press({ key: 'done' })
  await clock.advance(15000)
  expect(await ui.find({ key: 'search' })).toBeUndefined()
  expect(await ui.find({ key: 'model' })).toBeDefined()
  await ui.unmount()
})

test('a search that takes too long gives up after 25 seconds', async ($, on) => {
  const clock = mock.clock(on)
  world(on, { slow: { clock, ms: 600000 } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'manage' })
  await ui.input({ key: 'search', text: 'coding' })
  await clock.advance(24000)
  expect(await ui.find({ key: 'stop' })).toBeDefined()
  await clock.advance(1000)
  expect(await ui.find({ key: 'stop' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Search failed: it didn't finish within 25 seconds/ })).toBeDefined()
  await ui.unmount()
})

test('OpenRouter being down is reported, not left hanging', async ($, on) => {
  mock.clock(on)
  world(on, { status: 503 })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'manage' })
  await ui.input({ key: 'search', text: 'coding' })
  expect(await ui.find({ type: 'Text', text: /Search failed: OpenRouter's model list answered with status 503/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Searching/ })).toBeUndefined()
  await ui.unmount()
})

test('the slash commands switch, search, add and remove', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  expect(w.commands).toEqual([
    'switchback', 'switchopenrouter', 'switchfree', 'switchcoder', 'switchqwen', 'switchgpt', 'switchlmstudio', 'claudemode',
    'addmodel', 'findmodel', 'removemodel', 'switchmodel', 'lmstudio', 'huggingface',
  ])

  expect((await $.command.run(typed('switchcoder')))?.text).toMatch(/Switched to Nemotron 3 Ultra/)
  expect((await $.command.run(typed('switchback')))?.text).toMatch(/Switched to Anthropic/)
  expect(w.read()).toEqual({})
  expect((await $.command.run(typed('switchback')))?.text).toMatch(/Already set to Anthropic/)
  // /switchopenrouter brings back the OpenRouter model used last.
  expect((await $.command.run(typed('switchopenrouter')))?.text).toMatch(/Switched to Nemotron 3 Ultra/)
  expect((await $.command.run(typed('claudemode')))?.text).toMatch(/New sessions use OpenRouter: NVIDIA Nemotron 3 Ultra/)

  expect((await $.command.run(typed('findmodel', 'coding')))?.text).toMatch(/#1  meta-llama\/llama-5-70b/)
  expect((await $.command.run(typed('addmodel', 'deepseek')))?.text).toMatch(/deepseek\/deepseek-v4-pro/)
  expect((await $.command.run(typed('addmodel', 'deepseek/deepseek-v4-pro')))?.text).toMatch(/Added DeepSeek: DeepSeek V4 Pro/)
  expect((await $.command.run(typed('switchmodel', 'deepseek/deepseek-v4-pro')))?.text).toMatch(/Switched to DeepSeek: DeepSeek V4 Pro/)
  expect(w.read().env?.CLAUDE_CODE_SUBAGENT_MODEL).toBe('deepseek/deepseek-v4-pro')
  expect((await $.command.run(typed('removemodel', 'deepseek/deepseek-v4-pro')))?.text).toMatch(/Removed/)
  expect((await $.command.run(typed('findmodel')))?.text).toMatch(/Usage: \/findmodel/)

  // No argument: the search box opens above the prompt.
  await $.command.run(typed('addmodel'))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'search' })).toBeDefined()
  await ui.unmount()
})

test('an OpenAI model is built in, and the OpenAI button lists the rest without their batch variants', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  expect((await $.command.run(typed('switchgpt')))?.text).toMatch(/Switched to GPT-6\.1 Terra \(OpenAI, paid\)/)
  // OpenAI models go through OpenRouter like any other: same base URL, same key.
  expect(w.read().env?.ANTHROPIC_BASE_URL).toBe('https://openrouter.ai/api')
  expect(w.read().env?.ANTHROPIC_AUTH_TOKEN).toBe('sk-or-test')
  expect(w.read().env?.CLAUDE_CODE_SUBAGENT_MODEL).toBe('openai/gpt-6.1-terra')

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('gpt')
  await ui.press({ key: 'manage' })
  await ui.press({ key: 'openai' })
  expect(await ui.find({ type: 'Text', text: /OpenAI's models on OpenRouter, newest first/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /openai\/gpt-6\.1-terra / })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /:batch/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Text Embed/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /DeepSeek/ })).toBeUndefined()
  expect(await ui.find({ key: 'add-2' })).toBeUndefined()

  await ui.press({ key: 'add-1' })
  expect(await ui.find({ type: 'Text', text: /Added OpenAI: GPT-6 Luna \(paid\) \(openai\/gpt-6-luna\)/ })).toBeDefined()
  await ui.select({ key: 'model', value: 'openai/gpt-6-luna' })
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('openai/gpt-6-luna')
  await ui.unmount()
})

test("LM Studio's chat models are listed, added and switched to with no key, and switching back removes its entries", async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: { theme: 'dark', env: { MY_VAR: 'keep' } } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'manage' })
  await ui.press({ key: 'lmstudio' })
  expect(w.fetched.at(-1)).toBe('http://localhost:1234/api/v1/models')
  expect(await ui.find({ type: 'Text', text: /Models in LM Studio on this computer/ })).toBeDefined()
  // Models trained for tool use first; the rest carry a warning; embedding models are left out.
  expect(await ui.find({ type: 'Text', text: /^ Inkling 2 Mini \(local\)  thinkingmachines\/inkling-2-mini  loaded, 65,536 context$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Qwen2\.5 VL 7B Instruct \(local\).*not loaded, up to 128,000 context, not trained for tool use/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Nomic/ })).toBeUndefined()
  expect(await ui.find({ key: 'add-3' })).toBeUndefined()

  await ui.press({ key: 'add-0' })
  expect(await ui.find({ type: 'Text', text: /Added Inkling 2 Mini \(local\) \(thinkingmachines\/inkling-2-mini\)/ })).toBeDefined()
  expect(w.fetched.filter(url => url.includes('openrouter.ai'))).toEqual([])

  await ui.select({ key: 'model', value: 'lmstudio:thinkingmachines/inkling-2-mini' })
  expect(w.read()).toEqual({
    theme: 'dark',
    env: {
      MY_VAR: 'keep',
      ANTHROPIC_BASE_URL: 'http://localhost:1234',
      ANTHROPIC_AUTH_TOKEN: 'lmstudio',
      ANTHROPIC_API_KEY: '',
      CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
      ENABLE_TOOL_SEARCH: 'false',
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '1800000', // a slow local model gets 30 minutes of silence, not 5
      API_FORCE_IDLE_TIMEOUT: '0',
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: '65536', // what it is loaded with, not the most it can hold
      ANTHROPIC_MODEL: 'thinkingmachines/inkling-2-mini',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'thinkingmachines/inkling-2-mini',
      ANTHROPIC_SMALL_FAST_MODEL: 'thinkingmachines/inkling-2-mini',
      ANTHROPIC_DEFAULT_SONNET_MODEL: 'thinkingmachines/inkling-2-mini',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'thinkingmachines/inkling-2-mini',
      CLAUDE_CODE_SUBAGENT_MODEL: 'thinkingmachines/inkling-2-mini',
    },
  })
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('lmstudio:thinkingmachines/inkling-2-mini')
  expect(w.status.at(-1)).toBe('Model: Inkling 2 Mini (local)')
  expect(await ui.find({ type: 'Text', text: /Don't carry on in this one.*Keep LM Studio's server running\.$/ })).toBeDefined()
  expect((await $.command.run(typed('claudemode')))?.text).toMatch(
    /New sessions use LM Studio on this computer: Inkling 2 Mini, a local model in LM Studio \(thinkingmachines\/inkling-2-mini\)/,
  )

  await ui.select({ key: 'model', value: 'anthropic' })
  expect(w.read()).toEqual({ theme: 'dark', env: { MY_VAR: 'keep' } })

  // It stays in the list until removed.
  await ui.press({ key: 'manage' })
  await ui.press({ key: 'remove-0' })
  expect(await ui.find({ type: 'Text', text: /Removed thinkingmachines\/inkling-2-mini/ })).toBeDefined()
  await ui.unmount()
})

test('/lmstudio lists and switches, and moving on to OpenRouter clears what was set for LM Studio', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  const listed = (await $.command.run(typed('lmstudio')))?.text
  expect(listed).toMatch(/thinkingmachines\/inkling-2-mini  -  Inkling 2 Mini, loaded, 65,536 context/)
  expect(listed).not.toMatch(/Nomic/)
  expect((await $.command.run(typed('lmstudio', 'nope')))?.text).toMatch(/LM Studio has no model with the id "nope"/)
  expect(w.writes).toEqual([])

  // The id matches whatever its capitals, and the model joins the dropdown under its name.
  expect((await $.command.run(typed('lmstudio', 'Qwen/Qwen3-VL-4B')))?.text).toMatch(
    /Switched to Qwen3 VL 4B \(local\)\. Start a new session to use it\. Don't carry on in this one: .* Keep LM Studio's server running\.$/,
  )
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('qwen/qwen3-vl-4b')
  // It wasn't loaded, so it was, with room for Claude Code to work in.
  expect(w.sent).toEqual([{ url: 'load', body: { model: 'qwen/qwen3-vl-4b', context_length: 65536 } }])
  expect(w.read().env?.CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe('65536')
  expect((await $.command.run(typed('lmstudio', 'qwen/qwen3-vl-4b')))?.text).toMatch(/Already set to Qwen3 VL 4B \(local\)/)
  // /switchopenrouter still means the OpenRouter model used last, never a local one.
  expect((await $.command.run(typed('switchopenrouter')))?.text).toMatch(/Switched to OpenRouter free router/)
  expect(w.read().env).toEqual({
    ANTHROPIC_BASE_URL: 'https://openrouter.ai/api',
    ANTHROPIC_AUTH_TOKEN: 'sk-or-test',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: 'openrouter/free',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: 'openrouter/free',
    ANTHROPIC_SMALL_FAST_MODEL: 'openrouter/free',
    ANTHROPIC_DEFAULT_SONNET_MODEL: 'openrouter/free',
    ANTHROPIC_DEFAULT_OPUS_MODEL: 'openrouter/free',
    CLAUDE_CODE_SUBAGENT_MODEL: 'openrouter/free',
  })
})

test('LM Studio is in the dropdown from the start: picking it switches to the model LM Studio has loaded', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const options = (await ui.find({ key: 'model' }))?.props.options as { value: string; label: string }[]
  expect(options.map(o => o.label)).toContain('LM Studio (local model)')

  await ui.select({ key: 'model', value: 'lmstudio' })
  expect(w.read().env?.ANTHROPIC_BASE_URL).toBe('http://localhost:1234')
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('thinkingmachines/inkling-2-mini')
  expect(w.read().env?.CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe('65536')
  // Nothing was added to the list: LM Studio's own entry names the model.
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('lmstudio')
  expect(w.status.at(-1)).toBe('Model: LM Studio: thinkingmachines/inkling-2-mini')
  expect(await ui.find({ type: 'Text', text: /^Switched to LM Studio: thinkingmachines\/inkling-2-mini\. Start a new session to use it\. Don't carry on in this one: .* Keep LM Studio's server running\.$/ })).toBeDefined()
  expect((await $.command.run(typed('claudemode')))?.text).toMatch(
    /New sessions use LM Studio on this computer: the model it had loaded when you switched \(thinkingmachines\/inkling-2-mini\)/,
  )
  expect((await $.command.run(typed('switchlmstudio')))?.text).toMatch(/Already set to LM Studio: thinkingmachines\/inkling-2-mini/)

  await ui.select({ key: 'model', value: 'anthropic' })
  expect(w.read()).toEqual({})
  expect((await ui.find({ key: 'model' }))?.props.options).toEqual(options)
  await ui.unmount()
})

test('picking LM Studio with no model loaded lists its models and changes nothing', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, lmstudio: 'idle' })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'model', value: 'lmstudio' })
  expect(await ui.find({ type: 'Text', text: /^LM Studio has no model loaded\. Load one in LM Studio and run \/switchlmstudio/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Models in LM Studio on this computer/ })).toBeDefined()
  expect(await ui.find({ key: 'add-0' })).toBeDefined()
  expect(w.writes).toEqual([])
  await ui.unmount()
})

// The tools of a pool the plugin lets through, for a session whose requests go to `url`.
const offered = async ($: Engine, tools: string[]) => {
  const answers = await Promise.all(tools.map(tool => $.tool.offer({ tool, provider: { plugin: 'engine', tier: 'core' }, for: 'list' })))

  return tools.filter((_, i) => answers[i]?.isOffered)
}
const POOL = ['Read', 'Bash', 'Agent', 'CronCreate', 'mcp__rea__open_binary']

test('a session on LM Studio is offered the core tools alone', async ($, on) => {
  mock.clock(on)
  on('tool.offer', async () => ({ isOffered: true }))
  world(on, { settings: {}, env: { USERPROFILE: HOME, ANTHROPIC_BASE_URL: 'http://localhost:1234' } })
  expect(await offered($, POOL)).toEqual(['Read', 'Bash'])
})

test('sessions on Anthropic and OpenRouter are offered every tool', async ($, on) => {
  mock.clock(on)
  on('tool.offer', async () => ({ isOffered: true }))
  world(on, { settings: {}, env: { USERPROFILE: HOME, ANTHROPIC_BASE_URL: 'https://openrouter.ai/api' } })
  expect(await offered($, POOL)).toEqual(POOL)
})

// A session on LM Studio with 65,536 tokens of context; `sent` collects the windows Claude Code is given.
const LOCAL_ENV = { ANTHROPIC_BASE_URL: 'http://localhost:1234', CLAUDE_CODE_MAX_CONTEXT_TOKENS: '65536' }
const windows = (on: On) => {
  const sent: (string | undefined)[] = []
  on('env.set', async (_$, e) => {
    sent.push(`${e.name}=${e.value}`)
    return { value: {} }
  })

  return sent
}
// Has every model request answered with these token counts.
const counting = (on: On, input_tokens: number, cache_read_input_tokens: number) =>
  on('turn.step', async function* (_$, e) {
    const usage = { input_tokens, cache_read_input_tokens, cache_creation_input_tokens: 0, output_tokens: 5, model: e.model }

    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn' as const, usage }
  })
// Runs one model request.
async function step($: Engine) {
  const pieces = $.turn.step({ turnId: 't', index: 0, model: 'local', messageCount: 1 })[Symbol.asyncIterator]()
  let piece = await pieces.next()
  while (!piece.done) {
    piece = await pieces.next()
  }

  return piece.value
}

test('on LM Studio the window makes up for tokens counted twice, from before the first request', async ($, on) => {
  mock.clock(on)
  const sent = windows(on)
  counting(on, 16145, 15896)
  world(on, { settings: { env: LOCAL_ENV }, env: { USERPROFILE: HOME, ...LOCAL_ENV } })
  await $.session.start(START)
  // Claude Code sums up 33,000 short of the window: at 78,642 counted, 39,321 real.
  expect(sent).toEqual(['CLAUDE_CODE_EFFORT_LEVEL=low', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS=111642'])
  expect((await step($)).answer).toBe('ok')
  expect(sent.at(-1)).toBe('CLAUDE_CODE_MAX_CONTEXT_TOKENS=111642')
})

test('should LM Studio count right, the window follows, and the next session starts with it', async ($, on) => {
  mock.clock(on)
  const sent = windows(on)
  counting(on, 249, 15896)
  world(on, { settings: { env: LOCAL_ENV }, env: { USERPROFILE: HOME, ...LOCAL_ENV } })
  await step($)
  expect(sent).toEqual(['CLAUDE_CODE_MAX_CONTEXT_TOKENS=72321'])
  await $.session.start(START)
  expect(sent.at(-1)).toBe('CLAUDE_CODE_MAX_CONTEXT_TOKENS=72321')
})

test('an effort level the user set stands on LM Studio', async ($, on) => {
  mock.clock(on)
  const sent = windows(on)
  world(on, { settings: { env: LOCAL_ENV }, env: { USERPROFILE: HOME, ...LOCAL_ENV, CLAUDE_CODE_EFFORT_LEVEL: 'medium' } })
  await $.session.start(START)
  expect(sent.filter(s => s?.includes('EFFORT'))).toEqual([])
})

test('sessions elsewhere keep their window and effort', async ($, on) => {
  mock.clock(on)
  const sent = windows(on)
  counting(on, 16145, 15896)
  world(on, { settings: { env: LOCAL_ENV }, env: { USERPROFILE: HOME } }) // switched, but this session began before
  await $.session.start(START)
  await step($)
  expect(sent).toEqual([])
})

test('/switchlmstudio says how to start LM Studio when it is off', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, lmstudio: 'off' })
  await $.session.start(START)
  expect((await $.command.run(typed('switchlmstudio')))?.text).toMatch(/^model-relay: LM Studio isn't answering|^LM Studio isn't answering/)
  expect(w.writes).toEqual([])
})

test('with LM Studio off or locked it says what to do, and settings stay as they were', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, lmstudio: 'off' })
  await $.session.start(START)
  expect((await $.command.run(typed('lmstudio')))?.text).toMatch(/LM Studio isn't answering at http:\/\/localhost:1234, and Model-Relay couldn't start it\. Open LM Studio and start its server/)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'manage' })
  await ui.press({ key: 'lmstudio' })
  expect(await ui.find({ type: 'Text', text: /^LM Studio isn't answering/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Asking LM Studio/ })).toBeUndefined()
  await ui.unmount()
  expect(w.writes).toEqual([])
})

test('picking a local model added earlier asks LM Studio first, and changes nothing while it is off', async ($, on) => {
  mock.clock(on)
  const off = world(on, { settings: {}, lmstudio: 'off', stored: { added: [{ model: 'thinkingmachines/inkling-2-mini', label: 'Inkling 2 Mini (local)', detail: 'Inkling 2 Mini, a local model in LM Studio', provider: 'lmstudio' }] } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'model', value: 'lmstudio:thinkingmachines/inkling-2-mini' })
  expect(await ui.find({ type: 'Text', text: /^LM Studio isn't answering/ })).toBeDefined()
  expect(off.writes).toEqual([])
  await ui.unmount()
})

test('a local model LM Studio no longer has is not switched to', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, stored: { added: [{ model: 'deleted/model', label: 'Deleted (local)', detail: 'Deleted, a local model in LM Studio', provider: 'lmstudio' }] } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'model', value: 'lmstudio:deleted/model' })
  expect(await ui.find({ type: 'Text', text: /LM Studio no longer has a model with the id "deleted\/model"/ })).toBeDefined()
  expect(w.writes).toEqual([])
  await ui.unmount()
})

test('an LM Studio server that asks for a token is reported as such', async ($, on) => {
  mock.clock(on)
  world(on, { settings: {}, lmstudio: 'locked' })
  await $.session.start(START)
  expect((await $.command.run(typed('lmstudio')))?.text).toMatch(/asks for an API token.*Turn off Require Authentication/)
})

test('mobile gets one button per model', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: OPENROUTER_QWEN })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect((await ui.find({ key: 'model-qwen' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'model-anthropic' })
  expect(w.read().env).toBeUndefined()
  await ui.unmount()
})

test('settings live in CLAUDE_CONFIG_DIR when it is set', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: { theme: 'dark' }, env: { USERPROFILE: HOME, CLAUDE_CONFIG_DIR: 'D:/claude-config' } })
  await $.session.start(START)
  await $.command.run(typed('switchfree'))
  expect(w.writes).toEqual(['D:/claude-config/settings.json'])
  expect(w.read('D:/claude-config/settings.json').env?.ANTHROPIC_MODEL).toBe('openrouter/free')
})

test('ids match whatever their capitals, and /switchmodel checks the id with OpenRouter first', KEY, async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)

  // No second copy of a built-in or added model, however it's capitalized.
  expect((await $.command.run(typed('addmodel', 'Qwen/Qwen3-Coder')))?.text).toMatch(/Qwen\/Qwen3-Coder is already in the list/)
  expect((await $.command.run(typed('addmodel', 'DeepSeek/DeepSeek-V4-Pro')))?.text).toMatch(/Added DeepSeek: DeepSeek V4 Pro \(paid\) \(deepseek\/deepseek-v4-pro\)/)
  expect((await $.command.run(typed('addmodel', 'deepseek/DEEPSEEK-v4-pro')))?.text).toMatch(/already in the list/)
  expect((await $.command.run(typed('removemodel', 'DEEPSEEK/deepseek-v4-pro')))?.text).toMatch(/Removed deepseek\/deepseek-v4-pro from the list/)

  // A typo or a model without tools never reaches settings.json.
  expect((await $.command.run(typed('switchmodel', 'deepseek/deepseek-v4-prro')))?.text).toMatch(/OpenRouter has no model with the id "deepseek\/deepseek-v4-prro"/)
  expect((await $.command.run(typed('switchmodel', 'acme/no-tools')))?.text).toMatch(/can't use tools, which Claude Code needs, so new sessions weren't switched to it/)
  expect(w.writes).toEqual([])
  expect((await $.command.run(typed('switchmodel', 'Meta-Llama/Llama-5-70B')))?.text).toMatch(/Switched to meta-llama\/llama-5-70b/)
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('meta-llama/llama-5-70b')

  // A model that isn't in the dropdown shows as "Other".
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'model' }))?.props.value).toBe('other')
  await ui.unmount()
})

test("a router whose price varies isn't called free", async ($, on) => {
  mock.clock(on)
  world(on)
  await $.session.start(START)
  const text = (await $.command.run(typed('findmodel', 'auto router')))?.text
  expect(text).toMatch(/openrouter\/auto  -  Auto Router, price varies/)
  expect(text).not.toMatch(/Auto Router, free/)
})

const QWEN_LOCAL = { added: [{ model: 'qwen/qwen3-vl-4b', label: 'Qwen3 VL 4B (local)', detail: 'x', provider: 'lmstudio' }] }

test('picking a local model that is not loaded asks before unloading another, then loads it', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, stored: QWEN_LOCAL })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.select({ key: 'model', value: 'lmstudio:qwen/qwen3-vl-4b' })
  expect(await ui.find({ type: 'Text', text: /^LM Studio has Inkling 2 Mini loaded\. Unload it to make room for Qwen3 VL 4B\?/ })).toBeDefined()
  expect(w.sent).toEqual([])
  expect(w.writes).toEqual([])

  await ui.press({ key: 'confirm-yes' })
  expect(w.sent).toEqual([
    { url: 'unload', body: { instance_id: 'thinkingmachines/inkling-2-mini' } },
    { url: 'load', body: { model: 'qwen/qwen3-vl-4b', context_length: 65536 } },
  ])
  expect(w.read().env?.ANTHROPIC_MODEL).toBe('qwen/qwen3-vl-4b')
  expect(await ui.find({ key: 'confirm-yes' })).toBeUndefined()
  await ui.unmount()
})

test('both models can stay loaded, and Cancel changes nothing', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, stored: QWEN_LOCAL })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.select({ key: 'model', value: 'lmstudio:qwen/qwen3-vl-4b' })
  await ui.press({ key: 'confirm-no' })
  expect(w.sent).toEqual([])
  expect(w.writes).toEqual([])
  await ui.select({ key: 'model', value: 'lmstudio:qwen/qwen3-vl-4b' })
  await ui.press({ key: 'confirm-both' })
  expect(w.sent.map(s => s.url)).toEqual(['load'])
  await ui.unmount()
})

test('a model LM Studio refuses to load is not switched to, and it says why', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {}, stored: QWEN_LOCAL, lmstudio: 'idle', noLoad: 'insufficient system resources' })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.select({ key: 'model', value: 'lmstudio:qwen/qwen3-vl-4b' })
  expect(await ui.find({ type: 'Text', text: /^LM Studio couldn't load Qwen3 VL 4B, so nothing was switched\. It said: insufficient system resources/ })).toBeDefined()
  expect(w.sent.map(s => s.body.context_length)).toEqual([65536, 40960])
  expect(w.writes).toEqual([])
  await ui.unmount()
})

test('after a model is reloaded with more context, /switchlmstudio passes on the new size', async ($, on) => {
  mock.clock(on)
  const w = world(on, { settings: {} })
  await $.session.start(START)
  await $.command.run(typed('switchlmstudio'))
  const env = w.read().env!
  w.files.set(SETTINGS, JSON.stringify({ env: { ...env, CLAUDE_CODE_MAX_CONTEXT_TOKENS: '8192' } })) // as it was before the reload
  expect((await $.command.run(typed('switchlmstudio')))?.text).toMatch(/^(model-relay: )?Switched to /)
  expect(w.read().env).toEqual(env)
  expect(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe('65536')
})

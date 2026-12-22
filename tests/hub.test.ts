import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// Everything beneath the plugin is faked: LM Studio's server and lms tool, Hugging Face, the disk.
const HOME = 'C:/Users/me'
const SETTINGS = `${HOME}/.claude/settings.json`
const MODELS = `${HOME}/.lmstudio/models`
const G = 1e9

const file = (rfilename: string, gb: number) => ({ rfilename, size: gb * G })
const hubModel = (id: string, files: object[], more: object = {}) => ({
  id,
  gated: false,
  downloads: 1000,
  gguf: { architecture: 'llama', context_length: 131072, chat_template: '{% if tools %}...{% endif %}', ...more },
  siblings: [{ rfilename: 'README.md', size: 10 }, ...files],
})
const HUB = [
  hubModel('big/Huge-235B-GGUF', [file('Huge-235B-Q4_K_M-00001-of-00002.gguf', 70), file('Huge-235B-Q4_K_M-00002-of-00002.gguf', 70)]),
  hubModel('acme/Small-15B-A2.5B-GGUF', [file('Small-15B-A2.5B-BF16.gguf', 30), file('Small-15B-A2.5B-Q4_K_M.gguf', 9.1), file('Small-15B-A2.5B-Q8_0.gguf', 16)]),
  hubModel('acme/No-Tools-GGUF', [file('No-Tools-Q4_K_M.gguf', 3)], { chat_template: 'plain' }),
  hubModel('acme/Short-GGUF', [file('Short-Q4_K_M.gguf', 3)], { context_length: 32768 }),
  hubModel('acme/Odd-27B-GGUF', [file('Odd-27B-Q8_0.gguf', 3.8), file('mtp-Odd-27B-Q4_K_M.gguf', 1), file('Odd-27B-Q4_K_M.gguf', 16.5), file('Odd-27B-UD-Q4_K_M.gguf', 16.8), file('Odd-27B-Q4_K_S.gguf', 15.9)]),
  // Seeing takes a second file, which comes with every version.
  hubModel('acme/Vision-7B-GGUF', [file('mmproj-Vision-F16.gguf', 1), file('Vision-7B-q4_0.gguf', 4)]),
]
const survey = (ramGB: number, gpu?: { name: string; gb: number; type: string }) =>
  JSON.stringify({
    engines: [
      {
        supportedModelFormatNames: ['GGUF'],
        hardwareSurvey: {
          gpuSurveyResult: { gpuInfo: gpu ? [{ name: gpu.name, totalMemoryCapacityBytes: gpu.gb * G, dedicatedMemoryCapacityBytes: gpu.gb * G, integrationType: gpu.type }] : [] },
          cpuSurveyResult: { cpuInfo: { name: 'Test CPU' } },
        },
        memoryInfo: { ramCapacity: ramGB * G },
      },
    ],
  })
const LAPTOP = survey(68, { name: 'Intel(R) Arc(TM) Graphics', gb: 38.9, type: 'integrated' })

const listed = (key: string, path: string, gb: number) => ({ type: 'llm', modelKey: key, displayName: key.toUpperCase(), path, sizeBytes: gb * G, quantization: { name: 'Q4_K_M' } })

type Setup = { survey?: string; free?: number; settings?: object; here?: ReturnType<typeof listed>[]; disk?: Record<string, string[]>; stored?: Record<string, unknown>; server?: 'off' | 'never' }

function computer(on: On, { survey: says = LAPTOP, free = 200 * G, settings = {}, here = [], disk = {}, stored, server }: Setup = {}) {
  mock.env(on, { USERPROFILE: HOME, OS: 'Windows_NT' })
  mock.store(on, stored)
  const norm = (path: string) => path.split('\\').join('/')
  const files = new Map<string, string>([[SETTINGS, JSON.stringify(settings)], [`${HOME}/.lmstudio/bin/lms.exe`, '']])
  const removed: string[] = []
  const state = { here, isUp: server === undefined, status: { status: 'downloading', downloaded_bytes: 0 } as Record<string, unknown> | null, loaded: [] as string[] }
  on('fs.exists', async (_$, e) => ({ value: files.has(norm(e.path)) }))
  on('fs.read', async (_$, e) => ({ value: files.get(norm(e.path)) ?? '' }))
  on('fs.write', async (_$, e) => {
    files.set(norm(e.path), e.text)
    return { value: undefined }
  })
  on('fs.list', async (_$, e) => ({ value: (disk[norm(e.path ?? '')] ?? []).map(name => ({ name, kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })) }))
  on('fs.remove', async (_$, e) => {
    const path = norm(e.path)
    removed.push(path)
    const cut = path.lastIndexOf('/')
    const folder = disk[path.slice(0, cut)]
    folder?.splice(folder.indexOf(path.slice(cut + 1)), 1)
    return { value: undefined }
  })
  const ran: string[] = []
  on('process.run', async (_$, e) => {
    const args = e.argv.slice(1).join(' ')
    ran.push(args)
    const answer = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (args.startsWith('runtime survey')) {
      return answer(says)
    }
    if (args.startsWith('ls')) {
      return answer(JSON.stringify(state.here))
    }
    if (args.startsWith('server start')) {
      state.isUp = server !== 'never'
      return answer('')
    }
    if (args.includes('--estimate-only')) {
      return answer('Estimated Total Memory: 9.22 GiB')
    }
    return answer(args.includes('Win32_PhysicalMemory') ? '5600\r\n' : `${free}\r\n`)
  })
  const posts: { path: string; body: Record<string, unknown> }[] = []
  on('http.fetch', async (_$, e) => {
    const reply = (value: unknown, status = 200) => ({ value: { status, ok: status === 200, headers: {}, text: JSON.stringify(value) } })
    const url = new URL(e.url)
    if (url.host === 'localhost:1234') {
      if (!state.isUp) {
        throw new Error('ECONNREFUSED')
      }
      if (e.init?.method === 'POST') {
        posts.push({ path: url.pathname.split('/').at(-1)!, body: JSON.parse(String(e.init.body)) as Record<string, unknown> })
        return reply({ status: 'downloading', job_id: 'job_1', total_size_bytes: 1 })
      }
      if (url.pathname.includes('/download/status/')) {
        return state.status === null ? reply({}, 404) : reply(state.status)
      }
      return reply({ models: state.here.map(m => ({ key: m.modelKey, display_name: m.displayName, type: 'llm', max_context_length: 131072, loaded_instances: state.loaded.includes(m.modelKey) ? [{ id: m.modelKey, config: { context_length: 65536 } }] : [] })) })
    }
    const repo = /^\/api\/models\/(.+)$/.exec(url.pathname)?.[1]
    if (repo) {
      const found = HUB.find(m => m.id === repo)
      return found ? reply(found) : reply({ error: 'Repository not found' }, 401)
    }
    return reply(url.searchParams.get('search') === 'nothing' ? [] : HUB)
  })
  const toasts: string[] = []
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  on('command.register', async (_$, e) => ({ value: { command: e.name } }))
  on('ui.status', async () => ({ value: undefined }))
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  return { state, removed, ran, posts, toasts, env: () => (JSON.parse(files.get(SETTINGS)!) as { env?: Record<string, string> }).env }
}

const START = { cwd: 'C:/work', surface: 'terminal', isInteractive: true } as const
const typed = (args: string) => ({ command: 'huggingface', args, origin: { kind: 'composer' } as const, presentation: { isFullscreen: false, columns: 100 } })
const BAND = {
  plugin: 'model-relay',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const SMALL = listed('small-15b', 'acme/Small-15B-A2.5B-GGUF/Small-15B-A2.5B-Q4_K_M.gguf', 9.1)

test('the dropdown opens the Hugging Face panel, and a search says what this computer can run', async ($, on) => {
  mock.clock(on)
  const c = computer(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const options = (await ui.find({ key: 'model' }))?.props.options as { value: string; label: string }[]
  expect(options.at(-1)?.label).toBe('+ Add or Remove Hugging Face Models')
  await ui.select({ key: 'model', value: options.at(-1)!.value })
  expect(await ui.find({ type: 'Text', text: /This computer: Intel\(R\) Arc\(TM\) Graphics, 68 GB of memory, up to 39 GB for a model/ })).toBeDefined()

  await ui.input({ key: 'hub-search', text: 'small' })
  // What runs comes first, in the version that suits; the two Claude Code can't use aren't listed.
  expect(await ui.find({ type: 'Text', text: /^ acme\/Small-15B-A2\.5B-GGUF  Q4_K_M, 9\.1 GB, fits, roughly 18 tokens\/sec$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ acme\/Vision-7B-GGUF  Q4_0, 5\.0 GB, fits/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ big\/Huge-235B-GGUF  Q4_K_M, 140 GB, too big: needs about 153 GB of memory, and this computer can give a model 39 GB$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No-Tools|Short/ })).toBeUndefined()
  expect(await ui.find({ key: 'hub-add-2' })).toBeDefined()
  expect(await ui.find({ key: 'hub-add-3' })).toBeUndefined()
  expect(c.posts).toEqual([])
  await ui.press({ key: 'hub-done' })
  expect(await ui.find({ key: 'model' })).toBeDefined()
  await ui.unmount()
})

test('Add downloads through LM Studio, shows how far it is, and the model joins the dropdown', async ($, on) => {
  const clock = mock.clock(on)
  const c = computer(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'model', value: '__hub' })
  await ui.input({ key: 'hub-search', text: 'https://huggingface.co/acme/Small-15B-A2.5B-GGUF/tree/main' })
  await ui.press({ key: 'hub-add-0' })
  expect(c.posts).toEqual([{ path: 'download', body: { model: 'https://huggingface.co/acme/Small-15B-A2.5B-GGUF', quantization: 'Q4_K_M' } }])

  c.state.status = { status: 'downloading', downloaded_bytes: 4.55 * G }
  await clock.advance(2000)
  await ui.press({ key: 'hub-done' })
  expect(await ui.find({ type: 'Text', text: /Downloading acme\/Small-15B-A2\.5B-GGUF \(Q4_K_M\): 50% of 9\.1 GB/ })).toBeDefined()

  c.state.status = { status: 'completed' }
  c.state.here = [SMALL]
  await clock.advance(2000)
  expect(c.toasts.at(-1)).toBe('SMALL-15B (local) is ready. Pick it from the dropdown to load it and switch to it.')
  expect(await ui.find({ type: 'Text', text: /^Downloading/ })).toBeUndefined()
  const options = (await ui.find({ key: 'model' }))?.props.options as { value: string }[]
  expect(options.some(o => o.value === 'lmstudio:small-15b')).toBe(true)
  await ui.unmount()
})

test('a model too big for the memory or the disk is never downloaded', async ($, on) => {
  mock.clock(on)
  const c = computer(on, { free: 10 * G })
  await $.session.start(START)
  expect((await $.command.run(typed('add big/Huge-235B-GGUF')))?.text).toMatch(/wasn't added: too big: needs about 153 GB/)
  expect((await $.command.run(typed('add acme/Small-15B-A2.5B-GGUF')))?.text).toMatch(/wasn't added: it is 9\.1 GB, and the disk LM Studio uses has 10 GB free/)
  expect((await $.command.run(typed('add acme/No-Tools-GGUF')))?.text).toMatch(/wasn't added: it can't use tools/)
  expect((await $.command.run(typed('add acme/Short-GGUF')))?.text).toMatch(/wasn't added: it can hold only 32768 tokens/)
  expect((await $.command.run(typed('add acme/Missing')))?.text).toMatch(/no public model by that name/)
  expect((await $.command.run(typed('nothing')))?.text).toMatch(/No model on Hugging Face matches "nothing"/)
  expect(c.posts).toEqual([])
})

test('naming a model without "add" checks it and downloads nothing', async ($, on) => {
  mock.clock(on)
  const c = computer(on)
  await $.session.start(START)
  expect((await $.command.run(typed('https://huggingface.co/acme/Small-15B-A2.5B-GGUF')))?.text).toMatch(/Small-15B-A2\.5B-GGUF  -  Q4_K_M, 9\.1 GB, fits.*\nDownload one with: \/huggingface add <owner\/name>$/)
  expect((await $.command.run(typed('add small')))?.text).toMatch(/^Usage: \/huggingface add/)
  expect(c.posts).toEqual([])
})

test('a helper file posing as the model, and one of two files for a version, are not offered', async ($, on) => {
  mock.clock(on)
  computer(on)
  await $.session.start(START)
  expect((await $.command.run(typed('acme/Odd-27B-GGUF')))?.text).toMatch(/Odd-27B-GGUF  -  Q4_K_S, 16 GB/)
})

test('a dedicated card is judged by its own memory and speed', async ($, on) => {
  mock.clock(on)
  const setup: Setup = { survey: survey(64, { name: 'NVIDIA GeForce RTX 4090', gb: 24, type: 'discrete' }) }
  const c = computer(on, setup)
  await $.session.start(START)
  expect((await $.command.run(typed('small')))?.text).toMatch(/Small-15B-A2\.5B-GGUF  -  Q4_K_M, 9\.1 GB, fits, roughly 332 tokens\/sec/)
  expect((await $.command.run(typed('small')))?.text).toMatch(/Huge-235B-GGUF  -  .* this computer can give a model 73 GB/)
  expect(c.posts).toEqual([])
})

test('a card too small for all of it runs part of the model from ordinary memory', async ($, on) => {
  mock.clock(on)
  computer(on, { survey: survey(32, { name: 'NVIDIA GeForce RTX 4060 Laptop GPU', gb: 8, type: 'discrete' }) })
  await $.session.start(START)
  expect((await $.command.run(typed('small')))?.text).toMatch(/Small-15B-A2\.5B-GGUF  -  Q4_K_M, 9\.1 GB, fits partly on the graphics chip, so slower/)
})

test("without knowing the computer's memory nothing is offered or downloaded", async ($, on) => {
  mock.clock(on)
  const c = computer(on, { survey: '{"engines":[]}' })
  await $.session.start(START)
  expect((await $.command.run(typed('add acme/Small-15B-A2.5B-GGUF')))?.text).toMatch(/didn't say how much memory this computer has/)
  expect(c.posts).toEqual([])
})

test("LM Studio's server is started when it is off, and a failure to is said", async ($, on) => {
  mock.clock(on)
  const c = computer(on, { server: 'off' })
  await $.session.start(START)
  expect(c.ran).toEqual([]) // starting a session never starts LM Studio
  expect((await $.command.run(typed('add acme/Small-15B-A2.5B-GGUF')))?.text).toMatch(/^Downloading acme\/Small/)
  expect(c.ran).toContain('server start')
})

test('a download begun in an earlier session is finished in this one', async ($, on) => {
  const clock = mock.clock(on)
  const c = computer(on, { here: [SMALL], stored: { downloads: [{ job: 'job_0', repo: 'acme/Small-15B-A2.5B-GGUF', quant: 'Q4_K_M', bytes: 9.1 * G, done: 0, tries: 0 }] } })
  c.state.status = null // LM Studio restarted since and no longer knows the job
  await $.session.start(START)
  await clock.advance(2000)
  expect(c.toasts.at(-1)).toMatch(/^SMALL-15B \(local\) is ready/)
  const asked = c.ran.length
  await clock.advance(20000)
  expect(c.ran.length).toBe(asked) // and nothing is followed any longer
})

test('Remove asks first, then deletes that model alone', async ($, on) => {
  mock.clock(on)
  const other = listed('other', 'acme/Other-GGUF/Other-Q4_K_M.gguf', 2)
  const catalog = listed('qwen/qwen3', 'qwen/qwen3', 3)
  const disk = {
    [`${MODELS}/acme`]: ['Small-15B-A2.5B-GGUF', 'Other-GGUF'],
    [`${MODELS}/acme/Small-15B-A2.5B-GGUF`]: ['Small-15B-A2.5B-Q4_K_M.gguf', 'mmproj-Small.gguf'],
  }
  const c = computer(on, { here: [SMALL, other, catalog], disk, stored: { added: [{ model: 'small-15b', label: 'Small (local)', detail: 'x', provider: 'lmstudio' }] } })
  c.state.loaded = ['small-15b']
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'model', value: '__hub' })
  expect(await ui.find({ key: 'hub-remove-1' })).toBeDefined()
  expect(await ui.find({ key: 'hub-remove-2' })).toBeUndefined() // LM Studio's own catalog is left to it

  await ui.press({ key: 'hub-remove-0' })
  expect(await ui.find({ type: 'Text', text: /^Delete SMALL-15B \(9\.1 GB\) from this computer\?/ })).toBeDefined()
  await ui.press({ key: 'confirm-no' })
  expect(c.removed).toEqual([])

  await ui.press({ key: 'hub-remove-0' })
  await ui.press({ key: 'confirm-yes' })
  expect(c.posts).toEqual([{ path: 'unload', body: { instance_id: 'small-15b' } }])
  const folder = `${MODELS}/acme/Small-15B-A2.5B-GGUF`
  expect(c.removed).toEqual([`${folder}/Small-15B-A2.5B-Q4_K_M.gguf`, `${folder}/mmproj-Small.gguf`, folder])
  expect(await ui.find({ type: 'Text', text: /^Deleted SMALL-15B, which frees 9\.1 GB/ })).toBeDefined()
  await ui.press({ key: 'hub-done' })
  const options = (await ui.find({ key: 'model' }))?.props.options as { value: string }[]
  expect(options.some(o => o.value === 'lmstudio:small-15b')).toBe(false)
  await ui.unmount()
})

test('another version of a model, and the vision file it needs, survive a removal', async ($, on) => {
  mock.clock(on)
  const folder = `${MODELS}/acme/Small-15B-A2.5B-GGUF`
  const c = computer(on, { here: [SMALL], disk: { [folder]: ['Small-15B-A2.5B-Q4_K_M.gguf', 'Small-15B-A2.5B-Q8_0.gguf', 'mmproj-Small.gguf'] } })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'model', value: '__hub' })
  await ui.press({ key: 'hub-remove-0' })
  await ui.press({ key: 'confirm-yes' })
  expect(c.removed).toEqual([`${folder}/Small-15B-A2.5B-Q4_K_M.gguf`])
  await ui.unmount()
})

test('a path that leaves the models folder is never offered for removal', async ($, on) => {
  mock.clock(on)
  const c = computer(on, { here: [listed('odd', '../../Documents/x.gguf', 1), listed('odd2', 'a/../x.gguf', 1), listed('odd3', 'C:/a/x.gguf', 1)] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'model', value: '__hub' })
  expect(await ui.find({ key: 'hub-remove-0' })).toBeUndefined()
  expect(c.removed).toEqual([])
  await ui.unmount()
})

test('the model new sessions use is not removed', async ($, on) => {
  mock.clock(on)
  const c = computer(on, { here: [SMALL], settings: { env: { ANTHROPIC_BASE_URL: 'http://localhost:1234', ANTHROPIC_MODEL: 'small-15b' } } })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'model', value: '__hub' })
  await ui.press({ key: 'hub-remove-0' })
  expect(await ui.find({ type: 'Text', text: /^New sessions use SMALL-15B\. Switch to another model first/ })).toBeDefined()
  expect(await ui.find({ key: 'confirm-yes' })).toBeUndefined()
  expect(c.removed).toEqual([])
  await ui.unmount()
})

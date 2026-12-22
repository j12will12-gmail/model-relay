import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Confirm, Provider, SearchHit, SearchResult, SwitchChoice } from '../types'
import { addedModels, keepLocal, labelOf, messageOf, readSettings, refresh, saveAdded, writeSettings } from './base'
import { asText, canUseTools, catalogUrl, fromProvider, parseCatalog, plan, select, summary, wordsOf } from './catalog'
import { addFromHub, askToDelete, closeHub, deleteModel, downloadText, findInHub, openHub, searchHub, watch } from './hub'
import { hubAsText, repoOf } from './huggingface'
import { fetchLocal, load, unload } from './local'
import type { LocalModel } from './lmstudio'
import { advice, assumedWindow, countsTwice, LMSTUDIO_BASE_URL, loadedModel, LOCAL_TOOLS, localAsText, localModels, NO_LOCAL_MODELS, windowOf } from './lmstudio'
import { asLastModel, BUILT_IN, isBuiltIn, LMSTUDIO_KEY, windowIn, withAnthropic, withLmStudio, withModel } from './switching'

const setting = atom({ plugin: 'model-relay', key: 'setting' } as const, null)
const note = atom({ plugin: 'model-relay', key: 'note' } as const, '')
const manage = atom({ plugin: 'model-relay', key: 'manage' } as const, null)
const searching = atom({ plugin: 'model-relay', key: 'searching' } as const, null)
const hub = atom({ plugin: 'model-relay', key: 'hub' } as const, null)
const downloads = atom({ plugin: 'model-relay', key: 'downloads' } as const, [])
const confirm = atom({ plugin: 'model-relay', key: 'confirm' } as const, null)

// Slash commands with no argument: where each one switches to.
const COMMANDS: Record<string, { to: string; description: string }> = {
  switchback: { to: 'anthropic', description: "Switch new sessions to Anthropic's Claude models (your Claude login)" },
  switchopenrouter: { to: 'last', description: 'Switch new sessions to OpenRouter with the model used last' },
  switchfree: { to: 'free', description: "Switch new sessions to OpenRouter's free router (openrouter/free)" },
  switchcoder: { to: 'coder', description: 'Switch new sessions to Nemotron 3 Ultra, a free coding model' },
  switchqwen: { to: 'qwen', description: 'Switch new sessions to Qwen3 Coder (paid, billed to your OpenRouter key)' },
  switchgpt: { to: 'gpt', description: 'Switch new sessions to GPT-6.1 Terra, an OpenAI model (paid, through OpenRouter)' },
  switchlmstudio: { to: LMSTUDIO_KEY, description: 'Switch new sessions to the model loaded in LM Studio on this computer' },
  claudemode: { to: 'status', description: 'Show which model new sessions will use' },
}

// Slash commands that take an argument: managing the list of OpenRouter models.
const MODEL_COMMANDS = [
  { name: 'addmodel', argumentHint: '<model id, type or name>', description: 'Add an OpenRouter model to the model list (no argument opens the search box)' },
  { name: 'findmodel', argumentHint: '<type or name, e.g. coding>', description: 'Search OpenRouter by type (coding, roleplay, reasoning, ...) or name for models that work with Claude Code' },
  { name: 'removemodel', argumentHint: '<model id>', description: 'Take a model you added off the model list' },
  { name: 'switchmodel', argumentHint: '<model id>', description: 'Switch new sessions to any OpenRouter model by its id' },
  { name: 'lmstudio', argumentHint: '<model id>', description: 'List the models in LM Studio on this computer, or with an id switch new sessions to that one' },
  { name: 'huggingface', argumentHint: '<words or owner/name>', description: 'Search Hugging Face for models this computer can run; "add <owner/name>" downloads one into LM Studio (no argument opens the panel)' },
]

const MANAGE = '__manage'
const HUB = '__hub'
const HUB_LABEL = 'Add or Remove Hugging Face Models'
const NEW_SESSION = 'Start a new session to use it.'
// Claude Code gives a running session the new address at once, but not the new model.
const NOT_THIS_ONE = "Don't carry on in this one: it may already be sending to LM Studio."
const NO_KEY =
  'Set your OpenRouter API key first: run /plugin configure model-relay@j12will12-gmail. Get a key at https://openrouter.ai/settings/keys.'
const SEARCH_TIMEOUT_MS = 25000
// What the panel says it is looking for while the OpenAI button's list loads.
const OPENAI_LIST = 'OpenAI models'
const LMSTUDIO_LIST = 'LM Studio models'

// Each search's number. Stop, Done or a newer search moves it on, and a search whose number is no
// longer current has its result thrown away when it arrives.
let searchRun = 0

async function fetchCatalog($: EngineInterface, category?: string) {
  const res = await $.http.fetch(catalogUrl(category), { headers: { 'User-Agent': 'model-relay' } })
  if (!res.ok) {
    throw new Error(`OpenRouter's model list answered with status ${res.status}`)
  }

  return parseCatalog(res.text)
}

// The catalog entry for a model id, matched whatever its capitals; undefined when OpenRouter has none.
async function findModel($: EngineInterface, id: string) {
  const wanted = id.trim().toLowerCase()

  return (await fetchCatalog($)).find(m => m.id.toLowerCase() === wanted)
}

// Words are a type (coding, roleplay, reasoning, ...), name words, a model id, or a mix ("free coding").
async function search($: EngineInterface, text: string, limit = 10): Promise<SearchResult> {
  const words = wordsOf(text)
  const typed = plan(words, true)
  let found = select(await fetchCatalog($, typed.category), typed, limit)
  if (found.typed && found.hits.length === 0) {
    found = select(await fetchCatalog($), plan(words, false), limit) // nothing of that type: try the words as a name
  }

  return { title: found.title, hits: found.hits }
}

// The panel's OpenAI button: OpenAI's models, without typing a search.
async function openAiModels($: EngineInterface): Promise<SearchResult> {
  return fromProvider(await fetchCatalog($), 'openai', 'OpenAI', 10)
}

// Switches new sessions to Anthropic, to an OpenRouter model or (with `provider`) to one of LM
// Studio's, and says what happened. LM Studio is asked about its model first (`local` when the
// caller already has its answer): it must be running to be of use, and it knows the model's
// context.
async function switchTo($: EngineInterface, apiKey: string, model: string | null, provider?: Provider, local?: LocalModel[]) {
  let theirs: LocalModel | undefined
  if (model !== null && provider) {
    const asked = local ?? (await fetchLocal($).catch((err: unknown) => messageOf(err)))
    theirs = typeof asked === 'string' ? undefined : asked.find(m => m.key === model)
    if (theirs === undefined) {
      const text =
        typeof asked === 'string' ? asked : `LM Studio no longer has a model with the id "${model}". Remove it from the list, or download it again in LM Studio.`
      await update($, note, () => text)

      return text
    }
    if (typeof asked !== 'string' && !isLoaded(theirs)) {
      const name = theirs.display_name ?? theirs.key
      await update($, note, () => `Loading ${name} in LM Studio. This can take a minute...`)
      try {
        await load($, theirs)
        theirs = (await fetchLocal($)).find(m => m.key === model) ?? theirs
      } catch (err) {
        const text = `LM Studio couldn't load ${name}, so nothing was switched. It said: ${messageOf(err)}`
        await update($, note, () => text)

        return text
      }
    }
  }
  const settings = await readSettings($)
  const next =
    model === null ? withAnthropic(settings) : theirs ? withLmStudio(settings, model, windowOf(theirs)) : withModel(settings, model, apiKey)
  if (typeof next !== 'string') {
    await writeSettings($, next)
    if (model !== null && !provider) {
      await $.store.set('lastModel', model) // so /switchopenrouter brings this model back
    }
  }
  const outcome = typeof next === 'string' ? next : 'switched'
  const state = await refresh($)
  const text =
    outcome === 'no-key'
      ? NO_KEY
      : outcome === 'already'
        ? `Already set to ${labelOf(state)}.`
        : [`Switched to ${labelOf(state)}. ${NEW_SESSION}`, ...(theirs ? [NOT_THIS_ONE, "Keep LM Studio's server running.", advice(theirs)] : [])].filter(Boolean).join(' ')
  await update($, note, () => text)
  if (outcome === 'switched') {
    $.ui.toast(text)
  }

  return text
}

const isLoaded = (m: LocalModel) => (m.loaded_instances?.length ?? 0) > 0

// A local model picked in the dropdown. Loading it beside another could take all the computer's
// memory, and unloading that one could cut off a session, so the user says which.
async function pickLocal($: EngineInterface, apiKey: string, model: string) {
  const models = await fetchLocal($).catch((err: unknown) => messageOf(err))
  if (typeof models === 'string') {
    await update($, note, () => models)
    return
  }
  const wanted = models.find(m => m.key === model)
  const others = models.filter(m => m.type === 'llm' && isLoaded(m)).map(m => m.display_name ?? m.key)
  if (wanted && !isLoaded(wanted) && others.length > 0) {
    await update($, note, () => '')
    await update($, confirm, () => ({
      kind: 'load' as const,
      key: model,
      text: `LM Studio has ${others.join(' and ')} loaded. Unload it to make room for ${wanted.display_name ?? model}? A session still using it would stop working.`,
    }))
    return
  }
  await switchTo($, apiKey, model, 'lmstudio', models)
}

async function loadAndSwitch($: EngineInterface, apiKey: string, model: string, isAlone: boolean) {
  await update($, confirm, () => null)
  if (isAlone) {
    await update($, note, () => 'Making room in LM Studio...')
    for (const m of (await fetchLocal($)).filter(m => m.type === 'llm' && isLoaded(m))) {
      await unload($, m)
    }
  }
  await switchTo($, apiKey, model, 'lmstudio')
}

// /switchmodel: any OpenRouter model by its id, once OpenRouter confirms the id and that the
// model can use tools, so a typo never points new sessions at a model that doesn't exist.
async function switchToId($: EngineInterface, apiKey: string, id: string) {
  const model = await findModel($, id)
  if (model === undefined) {
    return `OpenRouter has no model with the id "${id.trim()}". Search for one with /findmodel <words>.`
  }
  if (!canUseTools(model)) {
    return `${model.name ?? model.id} (${model.id}) can't use tools, which Claude Code needs, so new sessions weren't switched to it.`
  }

  return switchTo($, apiKey, model.id)
}

// The dropdown's LM Studio entry: new sessions use the model LM Studio has loaded. With none
// loaded there is nothing to switch to, so its models are listed to choose from.
async function switchToLoaded($: EngineInterface, apiKey: string) {
  const models = await fetchLocal($).catch((err: unknown) => messageOf(err))
  const loaded = typeof models === 'string' ? undefined : loadedModel(models)
  if (typeof models !== 'string' && loaded) {
    return switchTo($, apiKey, loaded.key, 'lmstudio', models)
  }
  let text = NO_LOCAL_MODELS
  if (typeof models === 'string') {
    text = models
  } else {
    const { title, hits, provider } = localModels(models)
    if (hits.length > 0) {
      text = 'LM Studio has no model loaded. Load one in LM Studio and pick LM Studio again, or add one of these and pick it.'
      await update($, manage, () => ({ query: LMSTUDIO_LIST, title, hits, provider }))
    }
  }
  await update($, note, () => text)

  return text
}

const modelOf = (choice: SwitchChoice) => (choice.key === 'anthropic' ? null : (choice.model ?? null))

async function openManage($: EngineInterface) {
  await update($, manage, () => ({ query: '', title: '', hits: [] }))
  await update($, note, () => '')
}

async function closeManage($: EngineInterface) {
  searchRun += 1 // a search still running ends with the panel
  await update($, searching, () => null)
  await update($, manage, () => null)
}

async function stopSearch($: EngineInterface) {
  searchRun += 1
  let stopped: string | null = null
  await update($, searching, query => {
    stopped = query
    return null
  })
  await update($, note, () => (stopped === null ? '' : `Stopped searching for "${stopped}".`))
}

// Adds an OpenRouter model to the dropdown; answers what happened.
async function addModel($: EngineInterface, id: string) {
  const wanted = id.trim()
  const added = await addedModels($)
  const listed = (model: string) => isBuiltIn(model) || added.some(a => !a.provider && a.model.toLowerCase() === model.toLowerCase())
  let text: string
  let ok = false
  if (listed(wanted)) {
    text = `${wanted} is already in the list.`
  } else {
    const model = await findModel($, wanted)
    if (model === undefined) {
      text = `OpenRouter has no model with the id "${wanted}". Search for one with /findmodel <words>.`
    } else if (listed(model.id)) {
      text = `${model.id} is already in the list.`
    } else if (!canUseTools(model)) {
      text = `${model.name ?? model.id} (${model.id}) can't use tools, which Claude Code needs, so it wasn't added.`
    } else {
      const hit = summary(model)
      await saveAdded($, [...added, { model: hit.id, label: hit.label, detail: hit.detail }])
      text = `Added ${hit.label} (${hit.id}), ${hit.price}. Pick it from the dropdown to switch to it.`
      ok = true
    }
  }
  await refresh($)
  if (ok) {
    await closeManage($)
    $.ui.toast(text)
  }
  await update($, note, () => text)

  return text
}

// The panel's Add button beside one of LM Studio's models.
async function addLocal($: EngineInterface, hit: SearchHit) {
  const isNew = await keepLocal($, hit)
  const text = isNew ? `Added ${hit.label} (${hit.id}). Pick it from the dropdown to switch to it.` : `${hit.label} is already in the list.`
  await refresh($)
  if (isNew) {
    await closeManage($)
    $.ui.toast(text)
  }
  await update($, note, () => text)

  return text
}

// With `from`, only a model added from there is removed (the same id can be in both lists).
async function removeModel($: EngineInterface, id: string, from?: Provider | 'openrouter') {
  const wanted = id.trim()
  const added = await addedModels($)
  const entry = added.find(a => a.model.toLowerCase() === wanted.toLowerCase() && (from === undefined || (a.provider ?? 'openrouter') === from))
  let text: string
  if (entry === undefined && isBuiltIn(wanted)) {
    text = `${wanted} is built in and can't be removed.`
  } else if (entry === undefined) {
    text = `${wanted} isn't one of the models you added.`
  } else {
    await saveAdded($, added.filter(a => a !== entry))
    text = `Removed ${entry.model} from the list.`
  }
  await refresh($)
  await update($, note, () => text)

  return text
}

type Outcome = { result: SearchResult } | { error: string } | { timedOut: true }

// Runs one look at OpenRouter's catalog, giving up after SEARCH_TIMEOUT_MS.
function searchWithLimit($: EngineInterface, look: () => Promise<SearchResult>) {
  return new Promise<Outcome>(resolve => {
    const timer = $.clock.after(SEARCH_TIMEOUT_MS, () => resolve({ timedOut: true }))
    look().then(
      result => {
        timer.cancel()
        resolve({ result })
      },
      (err: unknown) => {
        timer.cancel()
        resolve({ error: err instanceof Error ? err.message : String(err) })
      },
    )
  })
}

// The search box: a name, a model id, a type such as coding, or a mix. The OpenAI button gives
// its own `look`; `text` is then only what the panel says it is looking for. `failed` words a
// failure.
async function find(
  $: EngineInterface,
  text: string,
  look = () => search($, text),
  failed = (why: string) => `Search failed: ${why}. Try again in a moment.`,
) {
  const query = text.trim()
  if (query === '') {
    return
  }
  const run = ++searchRun
  await update($, searching, () => query)
  await update($, note, () => '')
  const outcome = await searchWithLimit($, look)
  if (run !== searchRun) {
    return // stopped, or a newer search took over
  }
  await update($, searching, () => null)
  if ('timedOut' in outcome) {
    await update($, note, () => `Search failed: it didn't finish within ${SEARCH_TIMEOUT_MS / 1000} seconds. Check your internet connection and try again.`)
    return
  }
  if ('error' in outcome) {
    await update($, note, () => failed(outcome.error))
    return
  }
  const { title, hits, provider } = outcome.result
  // A whole model id pasted in: add it straight away.
  if (!provider && hits.some(hit => hit.id === query)) {
    await addModel($, query)
    return
  }
  await update($, manage, () => ({ query, title, hits, provider }))
}

// Runs what a button, the dropdown, the search box or the timer started; anything that goes
// wrong shows under the band instead of leaving a "Searching..." that never ends.
function act($: EngineInterface, work: () => Promise<unknown>) {
  work().catch((err: unknown) => update($, note, () => `Something went wrong: ${messageOf(err)}`))
}

// A slash command's answer; an error shows as its output instead of failing the command.
const answer = (work: () => Promise<string>) =>
  work()
    .then(text => ({ text }))
    .catch((err: unknown) => ({ text: `model-relay: ${messageOf(err)}` }))

// A command hook that fails anyway, or runs past its time, still answers, saying why.
const commandFailed = (_$: unknown, _e: unknown, next: { error: { kind: 'throw' | 'timeout'; message?: string } }) => ({
  text:
    next.error.kind === 'timeout'
      ? "model-relay couldn't finish that command in time. Check your internet connection and try again."
      : `model-relay couldn't finish that command: ${next.error.message ?? 'unknown error'}`,
})

// In a session on LM Studio, asks for low effort, where Claude Code would ask for high: a local model
// thinks as slowly as it writes. A level the user set in the same variable stands. A variable, not a
// change to each request, so that summaries ask for the same: LM Studio puts the level at the start
// of the prompt, and another one could have it read the whole conversation again.
async function thinkLess($: EngineInterface) {
  if ((await $.env.get('ANTHROPIC_BASE_URL')) === LMSTUDIO_BASE_URL && !(await $.env.get('CLAUDE_CODE_EFFORT_LEVEL'))) {
    await $.env.set('CLAUDE_CODE_EFFORT_LEVEL', 'low')
  }
}

// In a session on LM Studio, has Claude Code sum up the conversation when the model's context calls
// for it. Left alone it counts most of each prompt twice and does so at half the context, and a
// local model needs many minutes for that. settings.json holds the model's real size, so a session
// without this plugin errs on the safe side. Answers whether this session is on LM Studio.
async function setWindow($: EngineInterface, isDouble: boolean) {
  if ((await $.env.get('ANTHROPIC_BASE_URL')) !== LMSTUDIO_BASE_URL) {
    return false
  }
  const size = windowIn(await readSettings($))
  if (size !== undefined) {
    await $.env.set('CLAUDE_CODE_MAX_CONTEXT_TOKENS', String(assumedWindow(size, isDouble)))
  }

  return true
}

export const register: Register = (on, options) => {
  const option = options.openrouter_api_key
  const apiKey = typeof option === 'string' ? option.trim() : ''

  on('session.start', async ($, e, next) => {
    await thinkLess($).catch(() => undefined)
    // Before the first request, which fixes the window; double unless LM Studio last counted right.
    await $.store.get('countsTwice').then(last => setWindow($, last !== false)).catch(() => undefined)
    for (const [name, { description }] of Object.entries(COMMANDS)) {
      await $.command.register({ name, description })
    }
    for (const { name, description, argumentHint } of MODEL_COMMANDS) {
      await $.command.register({ name, description, argumentHint })
    }
    // A search cut off by a reload never answers: clear what it left on screen.
    await update($, searching, () => null)
    await refresh($).catch((err: unknown) => update($, note, () => `model-relay can't read your settings: ${messageOf(err)}`))
    watch($) // a download an earlier session began
    // Picks up switches made elsewhere (another session, or settings.json edited by hand).
    $.clock.every(60000, () => act($, () => refresh($)))

    return next(e)
  })

  for (const [name, { to }] of Object.entries(COMMANDS)) {
    on('command.run', { command: name }, $ =>
      answer(async () => {
        if (to === 'status') {
          return `${(await refresh($)).summary} Use the dropdown above the prompt to change it.`
        }
        if (to === 'anthropic') {
          return switchTo($, apiKey, null)
        }
        if (to === LMSTUDIO_KEY) {
          return switchToLoaded($, apiKey)
        }

        return switchTo($, apiKey, to === 'last' ? asLastModel(await $.store.get('lastModel')) : BUILT_IN[to]![0])
      }),
    ).catch(commandFailed)
  }

  on('command.run', { command: 'addmodel' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()
      if (arg === '') {
        await openManage($)

        return 'Search by type (coding, roleplay, ...), name or model id in the box above the prompt (ctrl+x then tab to reach it).'
      }

      return arg.includes('/') ? addModel($, arg) : asText(await search($, arg, 20), arg)
    }),
  ).catch(commandFailed)

  on('command.run', { command: 'findmodel' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()

      return arg === '' ? 'Usage: /findmodel <type or name>, for example /findmodel coding' : asText(await search($, arg, 20), arg)
    }),
  ).catch(commandFailed)

  on('command.run', { command: 'removemodel' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()

      return arg === '' ? 'Usage: /removemodel <model id>' : removeModel($, arg)
    }),
  ).catch(commandFailed)

  on('command.run', { command: 'switchmodel' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()

      return arg === '' ? 'Usage: /switchmodel <OpenRouter model id>' : switchToId($, apiKey, arg)
    }),
  ).catch(commandFailed)

  on('command.run', { command: 'lmstudio' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()
      const models = await fetchLocal($)
      const local = localModels(models)
      if (arg === '') {
        return localAsText(local)
      }
      const hit = local.hits.find(h => h.id.toLowerCase() === arg.toLowerCase())
      if (hit === undefined) {
        return `LM Studio has no model with the id "${arg}". List its models with /lmstudio.`
      }
      await keepLocal($, hit) // so the dropdown shows it by name

      return switchTo($, apiKey, hit.id, 'lmstudio', models)
    }),
  ).catch(commandFailed)

  on('command.run', { command: 'huggingface' }, ($, e) =>
    answer(async () => {
      const arg = e.args.trim()
      if (arg === '') {
        await openHub($)

        return 'Search Hugging Face in the box above the prompt (ctrl+x then tab to reach it).'
      }
      const named = /^add\s+(.+)$/i.exec(arg)?.[1]
      if (named === undefined) {
        return hubAsText(arg, await searchHub($, arg))
      }
      const repo = repoOf(named)

      return repo === null ? 'Usage: /huggingface add <owner/name>, for example /huggingface add openbmb/MiniCPM5-15B-A2.5B-GGUF' : addFromHub($, repo)
    }),
  ).catch(commandFailed)

  // A session on LM Studio is offered the core tools alone (LOCAL_TOOLS says why). MCP servers and
  // their settings are left as they are, and sessions elsewhere are offered everything.
  on('tool.offer', async ($, e, next) => {
    if (!LOCAL_TOOLS.has(e.tool) && (await $.env.get('ANTHROPIC_BASE_URL')) === LMSTUDIO_BASE_URL) {
      return { isOffered: false }
    }

    return next(e)
  })

  // Each response shows whether LM Studio's count runs double (see setWindow); that is remembered for
  // the next session. Whatever goes wrong here, the response stands.
  on('turn.step', async function* ($, e, next) {
    const response = yield* next(e)
    const isDouble = response.usage && !e.agentId ? countsTwice(response.usage) : undefined
    if (isDouble !== undefined && (await setWindow($, isDouble).catch(() => false))) {
      await $.store.set('countsTwice', isDouble).catch(() => undefined)
    }

    return response
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const state = await read($, setting)
    const message = await read($, note)
    if (e.props.hasSurvey || (state === null && message === '')) {
      return next(e)
    }
    if (state === null) {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>{message}</Text>
    }
    const pick = (value: string) => {
      const choice = state.choices.find(c => c.key === value)
      if (value === MANAGE) {
        act($, () => openManage($))
      } else if (value === HUB) {
        act($, () => openHub($))
      } else if (choice && value !== state.current) {
        act($, () =>
          choice.key === LMSTUDIO_KEY
            ? switchToLoaded($, apiKey)
            : choice.provider && choice.model
              ? pickLocal($, apiKey, choice.model)
              : switchTo($, apiKey, modelOf(choice), choice.provider),
        )
      }
    }

    const answersTo = (question: Confirm) => {
      const no = { key: 'confirm-no', label: 'Cancel', run: () => update($, confirm, () => null) }
      if (question.kind === 'delete') {
        return [{ key: 'confirm-yes', label: 'Delete', run: () => deleteModel($, question.model) }, no]
      }

      return [
        { key: 'confirm-yes', label: 'Unload it and switch', run: () => loadAndSwitch($, apiKey, question.key, true) },
        { key: 'confirm-both', label: 'Keep both loaded', run: () => loadAndSwitch($, apiKey, question.key, false) },
        no,
      ]
    }

    if (e.surface === 'mobile') {
      const { Box, Button, Text } = $.ui.resolve(e)

      return (
        <Box flexDirection="column">
          <Text dimColor>Model for new sessions:</Text>
          <Box flexDirection="row">
            {state.choices.map(c => (
              <Button
                key={`model-${c.key}`}
                label={c.label}
                variant={c.key === state.current ? 'primary' : 'secondary'}
                onPress={() => pick(c.key)}
              />
            ))}
          </Box>
          {message !== '' && <Text dimColor>{message}</Text>}
        </Box>
      )
    }

    const { Box, Button, Input, Select, Text } = $.ui.resolve(e)
    const panel = await read($, manage)
    const searchingFor = await read($, searching)
    const shelf = await read($, hub)
    const question = await read($, confirm)
    const coming = (await read($, downloads)).map(d => <Text dimColor>{downloadText(d)}</Text>)
    const asked = question !== null && (
      <Box flexDirection="column">
        <Text>{question.text}</Text>
        <Box flexDirection="row" columnGap={1}>
          {answersTo(question).map(({ key, label, run }) => (
            <Button key={key} label={label} onPress={() => act($, run)} />
          ))}
        </Box>
      </Box>
    )

    if (shelf !== null) {
      return (
        <Box flexDirection="column">
          <Text bold>Add or remove Hugging Face models, run by LM Studio on this computer</Text>
          {shelf.computer !== '' && <Text dimColor>This computer: {shelf.computer}</Text>}
          <Input
            key="hub-search"
            label="Search"
            placeholder="name, owner/name, or a Hugging Face link (e.g. qwen3 coder)"
            submitLabel="search"
            autoFocus
            onSubmit={value => act($, () => findInHub($, value))}
          />
          {shelf.busy !== '' && <Text dimColor>{shelf.busy}</Text>}
          {shelf.hits.length > 0 && <Text dimColor>On Hugging Face for "{shelf.query}", most downloaded first (speeds are estimates):</Text>}
          {shelf.hits.map((hit, i) => (
            <Box flexDirection="row">
              {hit.canAdd && <Button key={`hub-add-${i}`} label="Add" onPress={() => act($, () => addFromHub($, hit.repo, hit.quant))} />}
              <Text wrap="truncate-end" dimColor={!hit.canAdd}> {hit.repo}  {hit.text}</Text>
            </Box>
          ))}
          {coming}
          {shelf.here.length > 0 && <Text dimColor>From Hugging Face on this computer:</Text>}
          {shelf.here.map((m, i) => (
            <Box flexDirection="row">
              <Button key={`hub-remove-${i}`} label="Remove" onPress={() => act($, () => askToDelete($, m))} />
              <Text wrap="truncate-end"> {m.name}  {m.quant}  {(m.bytes / 1e9).toFixed(1)} GB</Text>
            </Box>
          ))}
          {asked}
          {message !== '' && <Text>{message}</Text>}
          <Button key="hub-done" label="Done" onPress={() => act($, () => closeHub($))} />
        </Box>
      )
    }

    if (panel !== null) {
      const added = state.choices.filter(c => c.custom)

      return (
        <Box flexDirection="column">
          <Text bold>Add a model from OpenRouter (only models that can use tools are listed) or from LM Studio</Text>
          <Input
            key="search"
            label="Search"
            placeholder="name, model id, or type (e.g. deepseek, qwen/qwen3-coder, coding)"
            submitLabel="search"
            autoFocus
            onSubmit={value => act($, () => find($, value))}
          />
          <Box flexDirection="row" columnGap={1}>
            <Button key="openai" label="Show OpenAI models" onPress={() => act($, () => find($, OPENAI_LIST, () => openAiModels($)))} />
            <Button key="lmstudio" label="Show LM Studio models" onPress={() => act($, () => find($, LMSTUDIO_LIST, async () => localModels(await fetchLocal($)), why => why))} />
          </Box>
          {searchingFor !== null && (
            <Box flexDirection="row" columnGap={1}>
              <Text dimColor>{searchingFor === LMSTUDIO_LIST ? 'Asking LM Studio for its models...' : `Searching OpenRouter for "${searchingFor}"...`}</Text>
              <Button key="stop" label="Stop" onPress={() => act($, () => stopSearch($))} />
            </Box>
          )}
          {searchingFor === null && panel.query !== '' && panel.hits.length === 0 && (
            <Text dimColor>{panel.provider ? NO_LOCAL_MODELS : `No OpenRouter model that can use tools matches "${panel.query}".`}</Text>
          )}
          {panel.hits.length > 0 && <Text dimColor>{panel.title}:</Text>}
          {panel.hits.map((hit, i) => (
            <Box flexDirection="row">
              <Button key={`add-${i}`} label="Add" onPress={() => act($, () => (panel.provider ? addLocal($, hit) : addModel($, hit.id)))} />
              <Text wrap="truncate-end"> {hit.rank ? `#${hit.rank} ` : ''}{hit.label}  {hit.id}  {hit.price}</Text>
            </Box>
          ))}
          {added.length > 0 && <Text dimColor>Models you added:</Text>}
          {added.map((c, i) => (
            <Box flexDirection="row">
              <Button key={`remove-${i}`} label="Remove" onPress={() => act($, () => removeModel($, c.model ?? c.key, c.provider ?? 'openrouter'))} />
              <Text wrap="truncate-end"> {c.label}  {c.model}</Text>
            </Box>
          ))}
          <Button key="done" label="Done" onPress={() => act($, () => closeManage($))} />
          {message !== '' && <Text dimColor>{message}</Text>}
        </Box>
      )
    }

    const items = state.choices.map(c => ({ value: c.key, label: c.label }))
    if (state.current === 'other') {
      items.push({ value: 'other', label: `Other: ${state.model ?? 'unknown'}` })
    }
    items.push({ value: MANAGE, label: '+ Add or remove models...' })
    items.push({ value: HUB, label: `+ ${HUB_LABEL}` })

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Select key="model" label="Model for new sessions" options={items} value={state.current} onSelect={pick} />
          <Text> </Text>
          <Button key="manage" label="Add or remove models" onPress={() => act($, () => openManage($))} />
        </Box>
        {coming}
        {asked}
        {message !== '' && <Text dimColor>{message}</Text>}
      </Box>
    )
  })
}

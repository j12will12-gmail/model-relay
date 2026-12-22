// Talking to LM Studio on this computer: its local server for models and downloads, and its `lms`
// tool for what the server doesn't offer.
import type { EngineInterface } from 'claude-code'

import type { Installed } from '../types'
import type { Hardware } from './hardware'
import { parseSurvey } from './hardware'
import type { LocalModel } from './lmstudio'
import { LMSTUDIO_BASE_URL, LMSTUDIO_MODELS_URL, LOAD_CONTEXTS, parseLocal } from './lmstudio'

export const LMSTUDIO_DOWN = `LM Studio isn't answering at ${LMSTUDIO_BASE_URL}, and Model-Relay couldn't start it. Open LM Studio and start its server (the Developer tab, or "lms server start" in a terminal), then try again.`

async function isWindows($: EngineInterface) {
  return (await $.env.get('OS')) === 'Windows_NT'
}

// LM Studio's own folder: ~/.lmstudio, or where its pointer file says it was moved.
async function lmStudioHome($: EngineInterface) {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  if (!home) {
    throw new Error('Could not find your home folder.')
  }
  const pointer = `${home}/.lmstudio-home-pointer`
  const moved = (await $.fs.exists(pointer)) ? (await $.fs.read(pointer)).trim() : ''

  return moved || `${home}/.lmstudio`
}

// Runs LM Studio's `lms` tool, from its own folder as it isn't always on the PATH.
async function lms($: EngineInterface, args: string[], timeoutMs = 30000) {
  const own = `${await lmStudioHome($)}/bin/lms${(await isWindows($)) ? '.exe' : ''}`

  return $.process.run([(await $.fs.exists(own)) ? own : 'lms', ...args], { timeoutMs })
}

async function lmsJson($: EngineInterface, args: string[]) {
  const { exitCode, stdout, stderr } = await lms($, args).catch(() => {
    throw new Error("Couldn't run LM Studio's lms tool. Install LM Studio from https://lmstudio.ai and open it once, then try again.")
  })
  const start = stdout.search(/[[{]/)
  if (exitCode !== 0 || start < 0) {
    throw new Error(`LM Studio's lms tool failed (lms ${args[0]}): ${stderr.trim().slice(0, 200) || 'no answer'}`)
  }

  return stdout.slice(start)
}

// The models LM Studio has on this computer. Its server is started when it isn't running.
export async function fetchLocal($: EngineInterface): Promise<LocalModel[]> {
  let res = await $.http.fetch(LMSTUDIO_MODELS_URL, { timeoutMs: 5000 }).catch(() => null)
  if (res === null) {
    await lms($, ['server', 'start'], 60000).catch(() => undefined)
    res = await $.http.fetch(LMSTUDIO_MODELS_URL, { timeoutMs: 5000 }).catch(() => null)
  }
  if (res === null) {
    throw new Error(LMSTUDIO_DOWN)
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error("LM Studio's server asks for an API token, which Model-Relay can't supply yet. Turn off Require Authentication in LM Studio's server settings, then try again.")
  }
  if (!res.ok) {
    throw new Error(`LM Studio answered with status ${res.status}. Claude Code needs a recent LM Studio: update it, then try again.`)
  }

  return parseLocal(res.text)
}

// One request to LM Studio's model API; its own words are the error when it refuses.
async function post($: EngineInterface, path: string, body: object, timeoutMs: number) {
  const res = await $.http.fetch(`${LMSTUDIO_MODELS_URL}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs,
  })
  if (!res.ok) {
    throw new Error(refusal(res.text) || `LM Studio answered with status ${res.status}`)
  }

  return res.text
}

function refusal(text: string) {
  try {
    return (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? ''
  } catch {
    return ''
  }
}

// Loads a model with a context Claude Code can work in: the roomier one, or the smallest that will
// do when LM Studio refuses that.
export async function load($: EngineInterface, m: LocalModel) {
  const most = m.max_context_length ?? Infinity
  const sizes = LOAD_CONTEXTS.filter(size => size <= most)
  let why = ''
  for (const context_length of sizes.length > 0 ? sizes : [most]) {
    try {
      await post($, 'load', { model: m.key, context_length }, 600000)
      return
    } catch (err) {
      why = err instanceof Error ? err.message : String(err)
    }
  }
  throw new Error(why)
}

export async function unload($: EngineInterface, m: LocalModel) {
  for (const { id } of m.loaded_instances ?? []) {
    await post($, 'unload', { instance_id: id ?? m.key }, 60000)
  }
}

// This computer as LM Studio sees it, with its memory's speed where Windows tells it.
export async function hardware($: EngineInterface): Promise<Hardware> {
  const survey = await lmsJson($, ['runtime', 'survey', '--json'])
  const speed = (await isWindows($))
    ? await powershell($, '(Get-CimInstance Win32_PhysicalMemory | Measure-Object ConfiguredClockSpeed -Minimum).Minimum').catch(() => undefined)
    : undefined
  const found = parseSurvey(survey, speed || undefined)
  if (found === null) {
    throw new Error("LM Studio didn't say how much memory this computer has, so there is no telling which models will run.")
  }

  return found
}

async function powershell($: EngineInterface, command: string, env: Record<string, string> = {}) {
  const { stdout } = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', command], { env, timeoutMs: 20000 })

  return Number(stdout.trim())
}

// Where LM Studio keeps models: its own setting, or the default.
async function modelsFolder($: EngineInterface) {
  const home = await lmStudioHome($)
  const path = `${home}/settings.json`
  const settings = (await $.fs.exists(path)) ? (JSON.parse(await $.fs.read(path)) as { downloadsFolder?: string }) : {}

  return settings.downloadsFolder || `${home}/models`
}

// Free bytes on the disk that holds the models; undefined when the system won't say.
export async function freeDisk($: EngineInterface) {
  const folder = await modelsFolder($)
  let free: number
  if (await isWindows($)) {
    // The folder goes in a variable, never in the command, so its name can't be read as code.
    free = await powershell($, '(Get-Item -LiteralPath $env:MODEL_RELAY_FOLDER).PSDrive.Free', { MODEL_RELAY_FOLDER: folder })
  } else {
    const { stdout } = await $.process.run(['df', '-Pk', folder], { timeoutMs: 20000 })
    free = Number(stdout.trim().split('\n').at(-1)?.split(/\s+/)[3]) * 1024
  }

  return free > 0 ? free : undefined
}

type Listed = { type: string; modelKey: string; displayName?: string; path: string; sizeBytes: number; quantization?: { name?: string } }

// owner/name/file.gguf, each a plain name: the only shape of path that is ever deleted.
const HUB_FILE = /^(?!\.)[^\\/:]+\/(?!\.)[^\\/:]+\/(?!\.)[^\\/:]+\.gguf$/i

// The chat models on this computer that came from Hugging Face. Those from LM Studio's own catalog
// name no file, and are LM Studio's to remove.
export async function installed($: EngineInterface): Promise<Installed[]> {
  return (JSON.parse(await lmsJson($, ['ls', '--json'])) as Listed[])
    .filter(m => m.type === 'llm' && HUB_FILE.test(m.path))
    .map(m => ({ key: m.modelKey, name: m.displayName ?? m.modelKey, path: m.path, bytes: m.sizeBytes, quant: (m.quantization?.name ?? '').toUpperCase() }))
}

export type Started = { status: string; job_id?: string }

export async function startDownload($: EngineInterface, model: string, quantization: string) {
  return JSON.parse(await post($, 'download', { model, quantization }, 60000)) as Started
}

// How a download stands; 'unknown' when LM Studio no longer knows it, null when it isn't answering.
export async function progress($: EngineInterface, job: string): Promise<{ status: string; downloaded_bytes?: number } | null> {
  const res = await $.http.fetch(`${LMSTUDIO_MODELS_URL}/download/status/${encodeURIComponent(job)}`, { timeoutMs: 5000 }).catch(() => null)
  if (res === null) {
    return null
  }

  return res.status === 404 ? { status: 'unknown' } : res.ok ? (JSON.parse(res.text) as { status: string; downloaded_bytes?: number }) : null
}

// LM Studio's own estimate, in GB, of the memory a downloaded model takes; undefined without one.
export async function estimate($: EngineInterface, key: string) {
  const { stdout, stderr } = await lms($, ['load', key, '--estimate-only', '-c', String(LOAD_CONTEXTS.at(-1)), '-y'])
  const gib = /Estimated Total Memory:\s*([\d.,]+)\s*GiB/i.exec(`${stdout}\n${stderr}`)?.[1]

  return gib ? Number(gib.replace(/,/g, '')) * 1.073741824 : undefined
}

// Deletes a model's files, and with its last version the vision file beside it and the folders left
// empty. Everything else in LM Studio's folder is left alone.
export async function removeFiles($: EngineInterface, m: Installed) {
  if (!HUB_FILE.test(m.path)) {
    throw new Error(`${m.name} isn't a plain file from Hugging Face; remove it in LM Studio.`)
  }
  const [owner, repo, file] = m.path.split('/') as [string, string, string]
  const ownerFolder = `${await modelsFolder($)}/${owner}`
  const folder = `${ownerFolder}/${repo}`
  const names = (await $.fs.list(folder)).map(entry => entry.name)
  const part = /^(.*)-\d{5}-of-(\d{5})\.gguf$/i.exec(file)
  const isTheirs = (name: string) => (part ? name.startsWith(`${part[1]}-`) && name.endsWith(`-of-${part[2]}.gguf`) : name === file)
  const theirs = names.filter(isTheirs)
  if (theirs.length === 0) {
    throw new Error(`Couldn't find ${m.name}'s file in ${folder}, so nothing was deleted.`)
  }
  const others = names.filter(name => !isTheirs(name) && /\.gguf$/i.test(name))
  const vision = others.filter(name => /mmproj/i.test(name))
  for (const name of [...theirs, ...(vision.length === others.length ? vision : [])]) {
    await removeOnceFree($, `${folder}/${name}`)
  }
  for (const path of [folder, ownerFolder]) {
    if ((await $.fs.list(path)).length > 0) {
      return
    }
    await $.fs.remove(path)
  }
}

// Windows keeps a file it had loaded busy for a moment after the model is unloaded.
async function removeOnceFree($: EngineInterface, path: string) {
  for (let tries = 0; ; tries++) {
    try {
      await $.fs.remove(path)
      return
    } catch (err) {
      if (tries >= 5 || !/EBUSY|EPERM|EACCES/.test(String(err))) {
        throw err
      }
      await $.clock.sleep(1000)
    }
  }
}

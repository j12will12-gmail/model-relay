// Whether a model will run on this computer, and roughly how fast: plain functions over what LM
// Studio's hardware survey says. The rules are those of the author's Open-Source Model Atlas,
// adjusted to LM Studio's own memory estimates and to speeds measured with Claude Code.

// `shared`: a graphics chip that uses the computer's own memory, as laptops and Macs have.
export type Hardware = {
  name: string
  kind: 'dedicated' | 'shared' | 'none'
  gpuGB: number
  ramGB: number
  bandwidth: number // GB/s where the model is read from
  ramBandwidth: number
}
export type Fit = { state: 'fits' | 'partly' | 'no'; needGB: number; perSecond: number | null }

type Gpu = { name?: string; totalMemoryCapacityBytes?: number; dedicatedMemoryCapacityBytes?: number; integrationType?: string }
type Survey = {
  engines?: {
    supportedModelFormatNames?: string[]
    hardwareSurvey?: { gpuSurveyResult?: { gpuInfo?: Gpu[] }; cpuSurveyResult?: { cpuInfo?: { name?: string } } }
    memoryInfo?: { ramCapacity?: number }
  }[]
}

const GB = 1e9
// Memory a card or chip gives a model, of what it has; the rest is the system's.
const OF_CARD = 0.92
const OF_SHARED = 0.75
const OF_RAM_BESIDE_CARD = 0.8
// Typical desktop and laptop memory, where its speed isn't known.
const RAM_BANDWIDTH = 80

// Memory bandwidth in GB/s of dedicated cards, desktop and (third) laptop version; first match wins.
const CARDS: [RegExp, number, number?][] = [
  [/rtx\s*pro\s*6000/, 1792], [/rtx\s*6000\s*ada/, 960], [/\ba6000\b/, 768], [/rtx\s*4000\s*ada/, 360],
  [/\bh200\b/, 4800], [/\bh100\b/, 3350], [/\ba100\b/, 2039], [/\bl40s?\b/, 864],
  [/rtx\s*5090/, 1792, 896], [/rtx\s*5080/, 960, 896], [/rtx\s*5070\s*ti/, 896, 672], [/rtx\s*5070/, 672, 384],
  [/rtx\s*5060\s*ti/, 448], [/rtx\s*5060/, 448, 384], [/rtx\s*5050/, 320, 256],
  [/rtx\s*4090/, 1008, 576], [/rtx\s*4080/, 717, 432], [/rtx\s*4070\s*ti\s*super/, 672], [/rtx\s*4070/, 504, 256],
  [/rtx\s*4060/, 272, 256], [/rtx\s*4050/, 192],
  [/rtx\s*3090/, 936], [/rtx\s*3080\s*ti/, 912, 512], [/rtx\s*3080/, 760, 448], [/rtx\s*3070/, 448], [/rtx\s*3060\s*ti/, 448],
  [/rtx\s*3060/, 360, 336], [/rtx\s*3050/, 224, 192], [/rtx\s*2080\s*ti/, 616], [/rtx\s*20[678]0/, 448, 384],
  [/gtx\s*1080\s*ti/, 484], [/gtx\s*16[56]0/, 192, 128],
  [/rx\s*7900\s*xtx/, 960], [/rx\s*7900\s*xt/, 800], [/rx\s*7900\s*gre/, 576], [/rx\s*7800/, 624], [/rx\s*7700/, 432], [/rx\s*7600/, 288],
  [/rx\s*9070/, 640], [/rx\s*9060/, 322], [/rx\s*(69[05]0|6800)/, 512], [/rx\s*6700/, 384], [/rx\s*66[05]0/, 224],
  [/arc.*a770/, 560], [/arc.*a750/, 512], [/arc.*b580/, 456], [/arc.*b570/, 380], [/arc.*a380/, 186],
]
const UNKNOWN_CARD = 300
const APPLE: Record<string, number> = {
  m1: 68, 'm1 pro': 200, 'm1 max': 400, 'm1 ultra': 800, m2: 100, 'm2 pro': 200, 'm2 max': 400, 'm2 ultra': 800,
  m3: 100, 'm3 pro': 150, 'm3 max': 400, 'm3 ultra': 819, m4: 120, 'm4 pro': 273, 'm4 max': 546, m5: 153, 'm5 pro': 307, 'm5 max': 614,
}

function sharedBandwidth(name: string, ramBandwidth: number) {
  const apple = /apple\s+(m\d(?:\s+(?:pro|max|ultra))?)/.exec(name)
  if (apple) {
    return APPLE[apple[1]!.replace(/\s+/, ' ')] ?? 120
  }

  return /radeon\s*80[4-6]0s/.test(name) ? 256 : /snapdragon|adreno/.test(name) ? 135 : /arc.*140v/.test(name) ? 136 : ramBandwidth
}

// The computer as `lms runtime survey --json` describes it; null when it says too little to judge
// by. `ramMTs` is the memory's speed where the system told it.
export function parseSurvey(text: string, ramMTs?: number): Hardware | null {
  const engines = (JSON.parse(text) as Survey).engines ?? []
  const engine = engines.find(e => e.supportedModelFormatNames?.includes('GGUF')) ?? engines[0]
  const ram = engine?.memoryInfo?.ramCapacity
  if (!ram) {
    return null
  }
  const ramGB = ram / GB
  const ramBandwidth = ramMTs ? ramMTs * 0.016 : RAM_BANDWIDTH // two channels, 16 bytes a transfer
  const gpus = engine.hardwareSurvey?.gpuSurveyResult?.gpuInfo ?? []
  const sizeOf = (g: Gpu) => (g.dedicatedMemoryCapacityBytes ?? g.totalMemoryCapacityBytes ?? 0) / GB
  const isShared = (g: Gpu) => g.integrationType === 'integrated' || /apple/i.test(g.name ?? '')
  const cards = gpus.filter(g => !isShared(g) && sizeOf(g) > 0)
  if (cards.length > 0) {
    const name = cards[0]!.name ?? 'graphics card'
    const low = name.toLowerCase()
    const known = CARDS.find(([pattern]) => pattern.test(low))
    const bandwidth = known ? ((/laptop|mobile|max-q/.test(low) ? known[2] : undefined) ?? known[1]) : UNKNOWN_CARD

    return { name, kind: 'dedicated', gpuGB: cards.reduce((sum, g) => sum + sizeOf(g), 0), ramGB, bandwidth, ramBandwidth }
  }
  const cpu = engine.hardwareSurvey?.cpuSurveyResult?.cpuInfo?.name
  const chip = gpus.find(g => isShared(g) && sizeOf(g) > 0)
  if (chip) {
    const name = chip.name ?? 'integrated graphics'

    return { name, kind: 'shared', gpuGB: sizeOf(chip), ramGB, bandwidth: sharedBandwidth(`${name} ${cpu ?? ''}`.toLowerCase(), ramBandwidth), ramBandwidth }
  }

  return { name: cpu ?? 'processor only', kind: 'none', gpuGB: 0, ramGB, bandwidth: ramBandwidth, ramBandwidth }
}

// The most memory a model can have where it runs at full speed, and at all.
function limits(h: Hardware) {
  const all = h.ramGB * OF_SHARED
  if (h.kind === 'dedicated') {
    return { full: h.gpuGB * OF_CARD, most: h.gpuGB * OF_CARD + h.ramGB * OF_RAM_BESIDE_CARD }
  }

  // A chip that shares the memory gains nothing from leaving part of a model outside its share.
  const full = h.kind === 'shared' ? Math.min(h.gpuGB, all) : all

  return { full, most: full }
}

export const mostGB = (h: Hardware) => limits(h).most

// Whether a model whose files are `bytes` long runs with the context Claude Code needs. A word is
// written by reading every weight in use once, so speed follows from the memory's bandwidth and
// `activeBytes`, how much of the model is in use at a time (undefined when that isn't known).
export function judge(h: Hardware, bytes: number, activeBytes: number | undefined): Fit {
  const size = bytes / GB
  const needGB = size * 1.08 + 2
  const { full, most } = limits(h)
  const state = needGB <= full ? 'fits' : needGB <= most ? 'partly' : 'no'
  if (state === 'no' || activeBytes === undefined) {
    return { state, needGB, perSecond: null }
  }
  const active = activeBytes / GB
  const inFull = state === 'fits' ? 1 : full / needGB
  const seconds = (active * inFull) / h.bandwidth + (active * (1 - inFull)) / h.ramBandwidth

  return { state, needGB, perSecond: (h.kind === 'dedicated' ? 0.5 : 0.3) / seconds }
}

export const gb = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} GB`

export function describe(h: Hardware) {
  const { full } = limits(h)

  return h.kind === 'none'
    ? `${h.name}, no graphics chip LM Studio can use, ${gb(h.ramGB)} of memory`
    : `${h.name}, ${gb(h.ramGB)} of memory, up to ${gb(full)} for a model at full speed`
}

export function verdict(h: Hardware, fit: Fit) {
  if (fit.state === 'no') {
    return `too big: needs about ${gb(fit.needGB)} of memory, and this computer can give a model ${gb(mostGB(h))}`
  }
  const speed = fit.perSecond === null ? '' : `, roughly ${fit.perSecond < 10 ? fit.perSecond.toFixed(1) : Math.round(fit.perSecond)} tokens/sec`

  return `${fit.state === 'fits' ? 'fits' : 'fits partly on the graphics chip, so slower'}${speed}`
}

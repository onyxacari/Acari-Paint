import { speaker, senses } from './feel.ts'
import { store } from './dom.ts'

/** Quiet background music, played live from a few lines of notes, so there's no file to download. */
interface Track {
  name: string
  bpm: number
  /** Eight bars of eight: the bass note and the chord above it, as semitones from middle C. */
  bars: number[][]
  /** The melody: which of the 64 steps, and what note. */
  tune: Record<number, number>
  /** Kick, snare and hat, one letter a step. */
  drums?: string
  /** How late every second step falls, as a share of a step. */
  swing?: number
}
const STEPS = 64
export const TRACKS: Track[] = [
  { name: 'First Coat', bpm: 92, bars: [[-24, 0, 4, 7, 11], [-27, -3, 0, 4, 7], [-19, -7, -3, 0, 4], [-17, -5, -1, 2, 5], [-20, -4, 0, 3, 7], [-27, -3, 0, 4, 7], [-22, -10, -3, 2, 5], [-17, -5, 0, 2, 5]],
    tune: { 0: 16, 3: 14, 4: 12, 6: 11, 8: 12, 14: 7, 16: 9, 19: 12, 20: 16, 22: 14, 24: 14, 30: 11, 32: 15, 35: 14, 36: 12, 38: 10, 40: 12, 46: 16, 48: 17, 51: 16, 52: 14, 54: 12, 56: 14, 60: 11 } },
  { name: 'Slow Drip', bpm: 72, swing: 0.22, drums: 'k-h-s-hkk-h-s-h-', bars: [[-22, -7, -3, 0, 4], [-29, -7, -1, 2, 4], [-24, -8, -5, -1, 2], [-27, -5, -1, 0, 4], [-19, -3, 0, 4, 7], [-20, -5, -1, 2, 7], [-22, -7, -3, 0, 4], [-29, -7, -3, -1, 4]],
    tune: { 1: 9, 3: 12, 4: 14, 11: 12, 13: 9, 16: 7, 20: 11, 22: 14, 28: 12, 33: 16, 35: 14, 36: 12, 41: 11, 43: 7, 48: 9, 51: 12, 53: 17, 56: 16, 59: 14, 62: 11 } },
  { name: 'Linoleum', bpm: 84, swing: 0.16, drums: 'k-hhs-h-k-hks-hh', bars: [[-27, -3, 0, 4, 7], [-22, -6, -3, 0, 4], [-29, -5, -1, 2, 6], [-24, -8, -5, -1, 4], [-30, -6, -3, 0, 4], [-25, -9, -6, -3, 3], [-20, -5, -1, 2, 4], [-20, -4, -1, 2, 4]],
    tune: { 0: 12, 2: 16, 5: 19, 10: 18, 12: 16, 16: 14, 19: 11, 21: 7, 26: 11, 28: 12, 32: 16, 35: 12, 37: 9, 41: 15, 43: 12, 48: 11, 52: 14, 54: 16, 56: 14, 58: 11, 60: 8 } },
  { name: 'Screen Saver', bpm: 104, drums: 'k--hs--hk-k-s--h', bars: [[-27, -7, -3, 0, 4], [-19, -7, -3, 0, 5], [-24, -8, -5, 0, 4], [-17, -5, -1, 2, 7], [-27, -8, -3, 0, 4], [-19, -7, -3, 0, 9], [-22, -10, -7, -3, 2], [-17, -10, -5, -1, 2]],
    tune: { 0: 16, 1: 12, 3: 9, 6: 12, 8: 17, 9: 12, 11: 9, 16: 16, 17: 12, 19: 7, 22: 12, 24: 14, 27: 11, 30: 14, 32: 21, 35: 19, 38: 16, 40: 17, 43: 16, 46: 12, 48: 14, 50: 17, 52: 21, 56: 19, 60: 14 } },
]
const hz = (n: number) => 261.63 * 2 ** (n / 12)
let step = 0, next = 0, timer = 0, bus: GainNode | null = null, soft: BiquadFilterNode | null = null, scope: AnalyserNode | null = null, hush: AudioBuffer | null = null, dust: AudioBufferSourceNode | null = null
const num = (k: string, d: number, most: number) => { const v = Number(store.get(k) ?? d); return v >= 0 && v <= most ? v : d }

function note(ctx: AudioContext, wave: OscillatorType, n: number, at: number, len: number, loud: number) {
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.type = wave
  o.frequency.value = hz(n)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(loud, at + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  o.connect(g).connect(bus!)
  o.start(at)
  o.stop(at + len + 0.02)
}
const snow = (ctx: AudioContext) => { if (!hush) { hush = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate); const d = hush.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 } return hush }
function drum(ctx: AudioContext, kind: string, at: number) {
  const g = ctx.createGain()
  g.connect(bus!)
  if (kind === 'k') {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.12)
    g.gain.setValueAtTime(0.13, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22)
    o.connect(g); o.start(at); o.stop(at + 0.24)
    return
  }
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), len = kind === 's' ? 0.13 : 0.035
  n.buffer = snow(ctx)
  f.type = kind === 's' ? 'bandpass' : 'highpass'
  f.frequency.value = kind === 's' ? 1900 : 7000
  g.gain.setValueAtTime(kind === 's' ? 0.05 : 0.014, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  n.connect(f).connect(g); n.start(at, Math.random() * 0.3); n.stop(at + len + 0.02)
}
const now = () => TRACKS[music.track], beat = () => 60 / now().bpm / 2
function ahead() {
  const { audio } = speaker(), t = now(), b = beat()
  if (next < audio.currentTime) next = audio.currentTime + 0.06
  while (next < audio.currentTime + 0.5) {
    const bar = t.bars[Math.floor(step / 8)], i = step % 8, at = next + (step % 2 ? (t.swing ?? 0) * b : 0)
    if (i === 0 || i === 5) note(audio, 'triangle', bar[0], at, b * (i ? 2.6 : 4), 0.05)
    note(audio, 'square', bar[1 + [0, 1, 2, 3, 2, 1, 3, 2][i]], at, b * 1.7, t.drums ? 0.006 : 0.008)
    const n = t.tune[step], d = t.drums?.[step % 16]
    if (n !== undefined) note(audio, 'triangle', n, at, b * 3.2, 0.028)
    if (d && d !== '-') drum(audio, d, at)
    step++
    next += b
    // Each tune goes round four times, then the next one starts.
    if (step % STEPS === 0 && ++rounds >= 4) { music.pick((music.track + 1) % TRACKS.length); return }
    step %= STEPS
  }
}
let rounds = 0
const tell = () => dispatchEvent(new Event('wp-music'))
/** Vinyl dust: a quiet floor of noise with a pop here and there. */
function crackle() {
  dust?.stop(); dust = null
  if (!timer || !music.crackle || !bus) return
  const { audio } = speaker(), len = audio.sampleRate * 4, b = audio.createBuffer(1, len, audio.sampleRate), d = b.getChannelData(0), g = audio.createGain()
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.03
  for (let k = 0; k < 46; k++) { const at = Math.floor(Math.random() * (len - 60)), loud = Math.random() ** 3; for (let j = 0; j < 40; j++) d[at + j] += (Math.random() * 2 - 1) * loud * (1 - j / 40) }
  g.gain.value = 0.05
  dust = audio.createBufferSource()
  dust.buffer = b; dust.loop = true
  dust.connect(g).connect(bus)
  dust.start()
}
export const music = {
  get on() { return store.get('music') === 'on' },
  set on(v: boolean) { store.set('music', v ? 'on' : 'off'); music.check(); tell() },
  get track() { return num('track', 0, TRACKS.length - 1) },
  /** 0 to 100, from muffled to bright. */
  get tone() { return num('tone', 50, 100) },
  set tone(v: number) { store.set('tone', String(v)); if (soft) soft.frequency.value = 300 * 2 ** (v / 16.7) },
  get crackle() { return store.get('crackle') === 'on' },
  set crackle(v: boolean) { store.set('crackle', v ? 'on' : 'off'); crackle() },
  pick(i: number) { store.set('track', String((i + TRACKS.length) % TRACKS.length)); step = rounds = 0; tell() },
  stop() { step = rounds = 0; this.on = false },
  /** Seconds into this tune. */
  get time() { return (rounds * STEPS + step) * beat() },
  /** Loudness across the range, low to high, while it plays. */
  levels(into: Uint8Array<ArrayBuffer>) { if (scope && timer) scope.getByteFrequencyData(into); else into.fill(0) },
  /** Starts or stops to match the settings. It's silent while the page is in the background. */
  check() {
    const go = this.on && senses.sound && !document.hidden && navigator.userActivation?.hasBeenActive !== false
    if (go === !!timer) return
    if (go) {
      try {
        const { audio, out } = speaker()
        soft = audio.createBiquadFilter(); scope = audio.createAnalyser()
        scope.fftSize = 128
        bus = audio.createGain()
        this.tone = this.tone
        bus.connect(soft).connect(scope).connect(out)
        next = 0
        timer = window.setInterval(ahead, 180)
        ahead()
        crackle()
      } catch { /* no sound on this device */ }
    } else { clearInterval(timer); timer = 0; crackle(); const b = bus; bus = null; if (b) { b.gain.setTargetAtTime(0, b.context.currentTime, 0.05); setTimeout(() => b.disconnect(), 400) } }
  },
}
document.addEventListener('visibilitychange', () => music.check())
// Browsers stay silent until the first press.
addEventListener('pointerup', () => music.check())

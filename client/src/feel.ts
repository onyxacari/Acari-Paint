import { scheme } from './manner.ts'
import type { Voice } from './voice.ts'
import { store } from './dom.ts'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A damped spring. Give it a velocity and it carries on from there, which is what makes a flick feel like a flick. */
export class Spring {
  x: number
  v = 0
  to: number
  private k: number
  private c: number
  /** `bounce` 0 settles without overshooting; towards 1 it wobbles more. `ms` is roughly how long it takes. */
  constructor(x: number, ms = 300, bounce = 0.2) {
    this.x = this.to = x
    const w = (2 * Math.PI) / (ms / 1000)
    this.k = w * w
    this.c = 2 * (1 - bounce) * w
  }
  step(dt: number) {
    // Short fixed steps keep a stiff spring stable when a frame is late.
    for (let left = Math.min(dt, 0.064); left > 0; left -= 0.004) {
      const h = Math.min(left, 0.004)
      this.v += (this.k * (this.to - this.x) - this.c * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
  resting(near = 0.001) { return Math.abs(this.v) < near * 10 && Math.abs(this.to - this.x) < near }
}

/** Runs a spring to rest, calling `paint` each frame. */
export function run(s: Spring, paint: (x: number) => void, near = 0.001, done?: () => void) {
  if (calm()) { s.x = s.to; s.v = 0; paint(s.to); done?.(); return () => {} }
  let raf = 0, last = performance.now()
  const tick = (now: number) => {
    s.step((now - last) / 1000)
    last = now
    if (s.resting(near)) { s.x = s.to; s.v = 0; paint(s.to); done?.() }
    else { paint(s.x); raf = requestAnimationFrame(tick) }
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

// ---- Sound and touch, always together, so a cue feels like one event
export type Cue = 'tap' | 'tool' | 'place' | 'undo' | 'redo' | 'join' | 'turn' | 'correct' | 'close' | 'win' | 'lock' | 'no' | 'open' | 'shut' | 'grow' | 'shrink' | 'oops' | 'tick'
/** Notes are [frequency, glides to, starts at, lasts], in Hz and seconds. The buzz pattern is on, off, on, in ms. */
const CUES: Record<Cue, { notes: [number, number, number, number][]; wave?: OscillatorType; gain: number; thud?: number; buzz: number[] }> = {
  tap: { notes: [[1500, 900, 0, 0.022]], gain: 0.025, buzz: [6] },
  tool: { notes: [[1150, 620, 0, 0.016], [340, 230, 0.004, 0.03]], gain: 0.032, thud: 0.022, buzz: [5] },
  place: { notes: [[260, 620, 0, 0.07]], gain: 0.09, thud: 0.05, buzz: [12] },
  undo: { notes: [[520, 300, 0, 0.09]], gain: 0.05, buzz: [6, 24, 6] },
  redo: { notes: [[300, 520, 0, 0.09]], gain: 0.05, buzz: [6, 24, 6] },
  // Our own four notes, in the spirit of a desktop starting up.
  join: { notes: [[784, 784, 0, 0.5], [587, 587, 0.13, 0.5], [880, 880, 0.26, 0.55], [1175, 1175, 0.42, 1.1], [294, 294, 0, 1.2], [440, 440, 0.26, 1.1]], wave: 'triangle', gain: 0.042, buzz: [10] },
  turn: { notes: [[523, 523, 0, 0.12], [784, 784, 0.12, 0.26]], wave: 'triangle', gain: 0.11, buzz: [30, 60, 50] },
  correct: { notes: [[523, 523, 0, 0.1], [659, 659, 0.07, 0.1], [784, 784, 0.14, 0.24]], wave: 'triangle', gain: 0.1, buzz: [12, 40, 12, 40, 30] },
  close: { notes: [[440, 466, 0, 0.16]], wave: 'triangle', gain: 0.07, buzz: [20, 30, 20] },
  win: { notes: [[392, 392, 0, 0.14], [523, 523, 0.12, 0.14], [659, 659, 0.24, 0.14], [1047, 1047, 0.36, 0.5]], wave: 'triangle', gain: 0.1, buzz: [20, 50, 20, 50, 20, 50, 80] },
  lock: { notes: [[900, 500, 0, 0.03], [420, 260, 0.05, 0.06]], gain: 0.07, thud: 0.06, buzz: [14, 30, 22] },
  no: { notes: [[190, 150, 0, 0.12]], gain: 0.08, buzz: [30, 40, 30] },
  // The desktop's own noises: a window's paper sliding, a chord for trouble, and the last seconds of a clock.
  open: { notes: [[330, 660, 0, 0.07], [990, 990, 0.05, 0.06]], wave: 'triangle', gain: 0.04, thud: 0.03, buzz: [6] },
  shut: { notes: [[660, 330, 0, 0.08]], wave: 'triangle', gain: 0.04, thud: 0.045, buzz: [6] },
  grow: { notes: [[260, 780, 0, 0.1]], wave: 'triangle', gain: 0.035, thud: 0.02, buzz: [6] },
  shrink: { notes: [[780, 260, 0, 0.1]], wave: 'triangle', gain: 0.035, thud: 0.02, buzz: [6] },
  oops: { notes: [[523, 523, 0, 0.55], [622, 622, 0, 0.55], [880, 880, 0, 0.5], [131, 131, 0, 0.3]], wave: 'triangle', gain: 0.05, thud: 0.03, buzz: [30, 40, 30] },
  tick: { notes: [[1320, 1180, 0, 0.03]], gain: 0.06, thud: 0.03, buzz: [8] },
}
export const senses = {
  get sound() { return store.get('sound') !== 'off' },
  set sound(on: boolean) { store.set('sound', on ? 'on' : 'off') },
  /** 0 to 100, for every sound the app makes. */
  get volume() { const v = Number(store.get('volume') ?? 70); return v >= 0 && v <= 100 ? v : 70 },
  set volume(v: number) { store.set('volume', String(Math.round(v))); level() },
  get buzz() { return store.get('buzz') !== 'off' },
  set buzz(on: boolean) { store.set('buzz', on ? 'on' : 'off') },
  /** iPhones don't let websites use their haptics. */
  canBuzz: 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches,
}
let master: GainNode | null = null
const level = () => { if (master) master.gain.value = (senses.volume / 70) ** 1.5 }
/** The one place sound leaves from, so the volume slider reaches all of it. */
export function speaker() {
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
  if (!master) { master = audio.createGain(); master.connect(audio.destination); level() }
  return { audio, out: master }
}
let audio: AudioContext | null = null, noise: AudioBuffer | null = null
/** Each family of color schemes plays the same cues on its own instrument: another wave, higher or lower, louder or softer. */
const TONES: Partial<Record<Voice, [OscillatorType | null, number, number]>> = {
  mac: ['sine', 1.12, 1.1], web: ['square', 1.26, 0.35], clean: ['sine', 0.89, 0.9], goth: ['triangle', 0.5, 1.3], punk: ['sawtooth', 0.67, 0.4], emo: ['triangle', 0.75, 1], kawaii: ['sine', 1.5, 1], y2k: ['square', 1.12, 0.35], street: ['triangle', 0.6, 1.2], heritage: ['sine', 0.75, 1.1],
  boho: ['sine', 0.67, 1.2], nature: ['sine', 1.33, 0.9], royal: ['triangle', 1.12, 1], ballet: ['sine', 1.26, 0.9], glam: ['square', 0.89, 0.35], academy: ['triangle', 0.56, 1.1], aero: ['sine', 1.19, 1.1], cyber: ['sawtooth', 0.84, 0.4], western: ['square', 0.7, 0.35], avant: ['sawtooth', 0.45, 0.45],
}
export function cue(name: Cue) {
  const c = CUES[name]
  if (senses.buzz && senses.canBuzz && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(c.buzz)
  // Browsers only allow sound after the first tap, and a page in the background should be quiet, except when it's your turn.
  if (!senses.sound || navigator.userActivation?.hasBeenActive === false || (document.hidden && name !== 'turn')) return
  try {
    const { audio, out } = speaker()
    const t0 = audio.currentTime + 0.005, [wave, by, loud] = TONES[scheme().voice] ?? [null, 1, 1]
    for (const [f, g, at, len] of c.notes) {
      const o = audio.createOscillator(), v = audio.createGain()
      o.type = wave ?? c.wave ?? 'sine'
      o.frequency.setValueAtTime(f * by, t0 + at)
      o.frequency.exponentialRampToValueAtTime(g * by, t0 + at + len)
      v.gain.setValueAtTime(0, t0 + at)
      v.gain.linearRampToValueAtTime(c.gain * loud, t0 + at + 0.004)
      v.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)
      o.connect(v).connect(out)
      o.start(t0 + at)
      o.stop(t0 + at + len + 0.02)
    }
    if (c.thud) {
      if (!noise) { noise = audio.createBuffer(1, 2400, 48000); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3 }
      const n = audio.createBufferSource(), lp = audio.createBiquadFilter(), v = audio.createGain()
      n.buffer = noise
      lp.frequency.value = 900
      v.gain.value = c.thud
      n.connect(lp).connect(v).connect(out)
      n.start(t0)
    }
  } catch { /* no sound on this device */ }
}

// ---- Optional noises: typing, and spray cans
const option = (key: string, start: boolean) => ({ get: () => (store.get(key) ?? (start ? 'on' : 'off')) === 'on', set: (on: boolean) => store.set(key, on ? 'on' : 'off') })
export const typing = option('keyclicks', false), hissing = option('hiss', true), desktopSounds = option('windowsounds', true)
let chimed = 0
/** A desktop noise, if they're on. Several windows moving at once make one. */
export function chime(name: Cue) {
  const now = performance.now()
  if (!desktopSounds.get() || now - chimed < 60) return
  chimed = now
  cue(name)
}
let air: AudioBuffer | null = null
function blow(ctx: AudioContext) {
  if (!air) { air = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = air.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const n = ctx.createBufferSource()
  n.buffer = air
  return n
}
const quiet = () => !senses.sound || document.hidden || navigator.userActivation?.hasBeenActive === false
/** One key going down and up: a click, and the thock of it landing. Big keys are deeper. */
export function clack(big = false) {
  if (quiet()) return
  try {
    const { audio, out } = speaker(), t = audio.currentTime + 0.002, off = 0.05 + Math.random() * 0.025
    for (const [at, hz, q, loud, len] of [[0, 3600 + Math.random() * 900, 3, 0.09, 0.014], [0.006, (big ? 420 : 780) + Math.random() * 120, 2.4, big ? 0.24 : 0.16, big ? 0.06 : 0.035], [off, 4300 + Math.random() * 700, 4, 0.035, 0.01]] as const) {
      const n = blow(audio), f = audio.createBiquadFilter(), g = audio.createGain()
      f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q
      g.gain.setValueAtTime(loud, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len)
      n.connect(f).connect(g).connect(out)
      n.start(t + at, Math.random() * 0.8); n.stop(t + at + len + 0.01)
    }
  } catch { /* no sound on this device */ }
}
let can: (() => void) | null = null
/** Sprays until the pen lifts. */
export function hiss() {
  if (quiet() || !hissing.get()) return
  can?.()
  try {
    const { audio, out } = speaker(), n = blow(audio), f = audio.createBiquadFilter(), g = audio.createGain(), t = audio.currentTime
    n.loop = true
    f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 0.6
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.03); g.gain.setTargetAtTime(0.032, t + 0.03, 0.12)
    n.connect(f).connect(g).connect(out)
    n.start(t, Math.random() * 0.8)
    const stop = can = () => { can = null; for (const e of ['pointerup', 'pointercancel', 'blur']) removeEventListener(e, stop, true); const now = audio.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.025); n.stop(now + 0.2) }
    for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, stop, true)
  } catch { /* no sound on this device */ }
}

/** A small click for every button. */
export function clicks() {
  document.addEventListener('click', e => {
    if (e.isTrusted && (e.target as Element).closest?.('.btn, .ib, .swatch, .choices button, .theme, .switch, .ctl, .menubar button, .drop button')) cue('tap')
  }, true)
  document.addEventListener('keydown', e => { if (e.isTrusted && !e.repeat && typing.get() && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) clack([' ', 'Enter', 'Backspace', 'Tab'].includes(e.key)) }, true)
}

/** Lets a phone user flick a dialog away by its header. A quick flick counts even if it's short. */
export function flickable(d: HTMLDialogElement) {
  const s = new Spring(0, 320, 0.25)
  let from: { y: number; id: number } | null = null, stop = () => {}, past: [number, number][] = []
  const paint = (y: number) => { d.style.translate = y ? `0 ${y}px` : '' }
  d.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !(e.target as Element).closest('header') || (e.target as Element).closest('button, input')) return
    from = { y: e.clientY - s.x, id: e.pointerId }
    past = [[e.timeStamp, e.clientY]]
    stop()
  })
  d.addEventListener('pointermove', e => {
    if (from?.id !== e.pointerId) return
    const y = e.clientY - from.y
    // Pulling up is allowed, but stiffly.
    paint(s.x = y > 0 ? y : y * 0.2)
    past = [...past.filter(p => e.timeStamp - p[0] < 80), [e.timeStamp, e.clientY]]
  })
  const end = (e: PointerEvent) => {
    if (from?.id !== e.pointerId) return
    from = null
    const [t, y] = past[0]
    s.v = ((e.clientY - y) / Math.max(1, e.timeStamp - t)) * 1000
    const away = e.type === 'pointerup' && s.x + s.v * 0.15 > 140
    s.to = away ? innerHeight : 0
    stop = run(s, paint, 0.5, () => { if (away) d.close() })
    if (away && !calm()) setTimeout(() => d.close(), 260)
  }
  d.addEventListener('pointerup', end)
  d.addEventListener('pointercancel', end)
}

/** Stops the screen going dark during a game or a time-lapse. The browser drops it when the tab is hidden, so ask again. */
let awake = false, lock: WakeLockSentinel | null = null
async function grab() {
  if (!awake || lock || document.hidden) return
  try {
    const l = await navigator.wakeLock?.request('screen')
    if (!l) return
    lock = l
    l.addEventListener('release', () => { lock = null })
    if (!awake) void l.release()
  } catch { /* low battery, or not allowed */ }
}
document.addEventListener('visibilitychange', () => void grab())
export function keepAwake(on: boolean) {
  if (on === awake) return
  awake = on
  if (on) void grab()
  else void lock?.release()
}

/**
 * One "retro pixel" is always a whole number of real screen pixels, so text, icons and bevels stay hard-edged
 * at any display scale or browser zoom. The stylesheet's px are turned into these (see vite.config.ts).
 */
export let u = 1
/** The window in retro pixels, sorted by how much desktop fits. */
export type Room = 'wide' | 'mid' | 'slim'
export const room = () => document.documentElement.dataset.w as Room

function measure() {
  const d = devicePixelRatio || 1, sizes = Array.from({ length: 8 }, (_, i) => (i + 1) / d).filter(v => v >= 0.95 && v <= 1.7)
  const fits = sizes.filter(v => innerWidth / v >= 262 && innerHeight / v >= 330)
  const near = (l: number[]) => l.reduce((a, b) => Math.abs(b - 1.3) < Math.abs(a - 1.3) - 0.001 ? b : a)
  // Some browser zooms, 110% for one, have no size in that range. The nearest whole one still beats a blurry one.
  const whole = [Math.max(1, Math.floor(1.3 * d)), Math.ceil(1.3 * d)].map(n => n / d)
  u = fits.length ? near(fits) : sizes.length ? Math.min(...sizes) : near(whole)
  const root = document.documentElement, w = innerWidth / u
  // Lengths are rounded down to a 64th of a pixel. At display scales like 125% the extra hair keeps whole ones whole, so they don't add up to a blur.
  root.style.fontSize = `${100 * u + (Number.isInteger(d) ? 0 : 0.002)}px`
  root.dataset.w = w >= 800 ? 'wide' : w >= 460 ? 'mid' : 'slim'
}
measure()
addEventListener('resize', measure)
/** Moving to another screen or changing its scale doesn't always count as a resize, and would leave everything on fractions of a pixel. */
function watch() { matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { dispatchEvent(new Event('resize')); watch() }, { once: true }) }
watch()

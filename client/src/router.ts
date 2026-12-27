import type { Command } from './menu.ts'

export interface View {
  el: HTMLElement
  title: string
  destroy(): void
  /** What the menu and search offer on this screen. */
  commands?(): Command[]
  /** The canvas as it looks now, for problem reports. */
  picture?(): HTMLCanvasElement | null
}
/** True in the downloadable single-file copy. It opens from disk, so its addresses live after the #. */
export const FILE = import.meta.env.MODE === 'file'
/** The current address, such as /plaza. */
export const here = () => FILE ? location.hash.slice(1) || '/' : location.pathname
export function go(path: string, replace = false) {
  if (FILE) path = `#${path}`
  if (replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

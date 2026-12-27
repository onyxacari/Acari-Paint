/** What's open in this tab. Only one of these is on screen at a time, but each keeps its place on the taskbar until it's closed. */
export interface App { path: string; title: string; pic: string; min?: boolean }
const KEY = 'wp.apps'
let list: App[] = []
try { list = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as App[] } catch { /* private mode */ }
const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify(list)) } catch { /* private mode */ } dispatchEvent(new Event('wp-apps')) }
let wanted = ''
export const apps = {
  all: () => list,
  get: (path: string) => list.find(a => a.path === path),
  open(a: App) {
    const old = this.get(a.path)
    if (old && old.title === a.title && !!old.min === !!a.min) return
    list = old ? list.map(x => x === old ? a : x) : [...list, a]
    keep()
  },
  drop(path: string) { if (this.get(path)) { list = list.filter(a => a.path !== path); keep() } },
  /** Asks for one of the desktop's own windows to be in front the next time the desktop shows. */
  want(path: string) { wanted = path },
  wanted() { const w = wanted; wanted = ''; return w },
}
/** Whether the desktop has been shown in this tab before, so windows closed on it stay closed. */
export function seenHome() { try { const was = sessionStorage.getItem('wp.home'); sessionStorage.setItem('wp.home', 'yes'); return !!was } catch { return false } }

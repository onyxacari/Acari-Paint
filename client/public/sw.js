// Keeps the app itself on the device, so it opens in a tunnel. Drawings are handled by the page, not here.
const SHELL = 'shell-1', FILES = 'files-1'

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const page = await fetch('/', { cache: 'no-cache' })
    const html = await page.clone().text()
    await (await caches.open(SHELL)).put('/', page)
    // The page names its own script and styles.
    const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(m => m[1])
    await (await caches.open(FILES)).addAll(files)
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== FILES) await caches.delete(k)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (e.request.mode === 'navigate') {
    // Newest page when there's a signal, the saved one when there isn't.
    e.respondWith((async () => {
      const shell = await caches.open(SHELL)
      try {
        const res = await fetch(e.request, { signal: AbortSignal.timeout(4000) })
        if (res.ok) e.waitUntil(shell.put('/', res.clone()))
        return res
      } catch { return (await shell.match('/')) ?? Response.error() }
    })())
    return
  }
  if (!url.pathname.startsWith('/assets/') && !/\.(svg|png|webmanifest)$/.test(url.pathname)) return
  // Built files have their contents in their name, so a saved copy is never stale.
  e.respondWith((async () => {
    const files = await caches.open(FILES), hit = await files.match(e.request)
    if (hit) return hit
    const res = await fetch(e.request)
    if (res.ok) e.waitUntil(files.put(e.request, res.clone()).then(() => trim(files)))
    return res
  })())
})
// A notification about your group's area: bring the app forward and go there.
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' })
    if (!open) return self.clients.openWindow(`/plaza#${e.notification.data.x},${e.notification.data.y}`)
    await open.focus()
    open.postMessage({ look: e.notification.data })
  })())
})
/** Old builds' files pile up otherwise. */
async function trim(files) {
  const keys = await files.keys()
  for (const k of keys.slice(0, Math.max(0, keys.length - 150))) await files.delete(k)
}

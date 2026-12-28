/** Every iPhone and iPad browser is Safari underneath, and an iPad says it's a Mac. */
const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const HOLD = 500, SLIP = 10

/** Holding a finger down is a right-click on Android, but not on an iPhone. This makes it one there too. */
export function pressAndHold(always = apple) {
  if (!always) return
  let timer = 0, from: { id: number; x: number; y: number } | null = null, used = false
  const stop = () => { clearTimeout(timer); from = null }
  addEventListener('pointerdown', e => {
    stop()
    used = false
    if (e.pointerType !== 'touch' || !e.isPrimary) return
    const on = e.target as Element
    // Text keeps the phone's own menu, and a canvas has its own use for a finger that stays put.
    if (on.closest('input, textarea, canvas, .lines, .essay, .easelview')) return
    from = { id: e.pointerId, x: e.clientX, y: e.clientY }
    timer = window.setTimeout(() => {
      if (!from || !on.isConnected) return
      const at = { clientX: from.x, clientY: from.y }
      stop()
      // Whoever has a menu to show stops the event. If nobody does, lifting the finger is an ordinary tap.
      used = !on.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, pointerType: 'touch', ...at }))
    }, HOLD)
  }, true)
  addEventListener('pointermove', e => { if (from?.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP) stop() }, true)
  for (const t of ['pointerup', 'pointercancel', 'contextmenu'] as const) addEventListener(t, stop, true)
  addEventListener('click', e => { if (used) { used = false; e.preventDefault(); e.stopImmediatePropagation() } }, true)
}

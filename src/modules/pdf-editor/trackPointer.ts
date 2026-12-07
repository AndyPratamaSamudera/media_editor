/**
 * Follows one pointer from pointerdown until release. Listens on window so the
 * drag survives re-renders and leaving the element. Escape cancels.
 */
export function trackPointer(
  down: { pointerId: number },
  onMove: (ev: PointerEvent) => void,
  onEnd: (cancelled: boolean) => void,
) {
  const id = down.pointerId
  const move = (ev: PointerEvent) => {
    if (ev.pointerId === id) onMove(ev)
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    cleanup()
    onEnd(ev.type === 'pointercancel')
  }
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      cleanup()
      onEnd(true)
    }
  }
  function cleanup() {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    window.removeEventListener('keydown', key, true)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  window.addEventListener('keydown', key, true)
}

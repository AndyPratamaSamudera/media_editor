import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PageView } from './PageView'
import { useDocumentStore } from '../../stores/documentStore'
import { useDisplayPages } from '../../stores/pages'
import { editorActions } from '../../stores/editorStore'
import { useViewStore, viewActions } from '../../stores/viewStore'
import { zoomToScale } from '../../modules/pdf-renderer/coordinates'
import { fitZoom, type Size } from '../../modules/pdf-renderer/fit'
import {
  anchorAt,
  computeLayout,
  contentPointOf,
  currentPageAt,
  pagesInRange,
  VIEW_PADDING,
  type DocumentAnchor,
  type DocumentLayout,
} from '../../modules/pdf-renderer/layout'
import { cn } from '../../utils/cn'

type Panning = 'off' | 'ready' | 'dragging'
function setPanning(next: Panning | ((p: Panning) => Panning)) {
  const p = useViewStore.getState().panning
  const value = typeof next === 'function' ? next(p) : next
  if (value !== p) useViewStore.setState({ panning: value })
}

export function DocumentViewport() {
  const pages = useDisplayPages()
  const sessionId = useDocumentStore((s) => s.sessionId)
  const zoom = useViewStore((s) => s.zoom)
  const fitMode = useViewStore((s) => s.fitMode)
  const scrollRequest = useViewStore((s) => s.scrollRequest)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 })
  const [range, setRange] = useState<{ near: number[]; visible: Set<number> }>({ near: [], visible: new Set() })
  const panning = useViewStore((s) => s.panning)

  const scale = zoomToScale(zoom)
  const layout = useMemo(() => computeLayout(pages, scale, viewport.width), [pages, scale, viewport.width])

  /** Last scroll position seen; the DOM value may already be clamped when a zoom effect runs. */
  const lastScroll = useRef({ left: 0, top: 0 })
  /** Viewport-relative point to keep fixed during the next zoom change (cursor for wheel zoom). */
  const zoomOrigin = useRef<{ x: number; y: number } | null>(null)
  /**
   * Document point held fixed for a continuous zoom gesture. Re-deriving it on
   * every wheel tick from (integer-rounded) scroll offsets would let the point
   * under the cursor drift by up to a pixel per tick.
   */
  const zoomGesture = useRef<{ anchor: DocumentAnchor; x: number; y: number; time: number } | null>(null)
  const prev = useRef<{ layout: DocumentLayout; scale: number } | null>(null)

  // Track viewport size.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => setViewport({ width: el.clientWidth, height: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Apply fit modes when chosen or when the viewport resizes. The current page is
  // read, not subscribed to: re-fitting on every page change would make zoom
  // oscillate on documents that mix portrait and landscape pages.
  useEffect(() => {
    if (!fitMode || !viewport.width || !pages.length) return
    const page = pages[Math.min(useViewStore.getState().currentPage, pages.length - 1)]
    const widest = pages.reduce((m, p) => Math.max(m, p.width), 0)
    const z = fitZoom(fitMode, page, viewport, widest)
    if (Math.abs(z - useViewStore.getState().zoom) > 1e-4) useViewStore.setState({ zoom: z })
  }, [fitMode, viewport, pages])

  // New document: start at the top.
  useLayoutEffect(() => {
    prev.current = null
    lastScroll.current = { left: 0, top: 0 }
    scrollRef.current?.scrollTo(0, 0)
  }, [sessionId])

  const updateRange = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollTop
    const bottom = top + el.clientHeight
    const near = pagesInRange(layout, top, bottom, el.clientHeight)
    const visible = new Set(pagesInRange(layout, top, bottom, 0))
    setRange((r) =>
      r.near.length === near.length && r.near.every((v, i) => v === near[i]) && r.visible.size === visible.size && [...visible].every((v) => r.visible.has(v))
        ? r
        : { near, visible },
    )
    viewActions.setCurrentPage(currentPageAt(layout, top, el.clientHeight))
  }, [layout])

  // Keep the same document point under the cursor / viewport centre when zoom changes.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const before = prev.current
    prev.current = { layout, scale }
    if (!el || !before || before.scale === scale) {
      updateRange()
      return
    }
    const origin = zoomOrigin.current ?? { x: el.clientWidth / 2, y: el.clientHeight / 3 }
    zoomOrigin.current = null
    const now = performance.now()
    const g = zoomGesture.current
    const anchor =
      g && now - g.time < 400 && Math.abs(g.x - origin.x) < 1 && Math.abs(g.y - origin.y) < 1
        ? g.anchor
        : anchorAt(before.layout, before.scale, lastScroll.current.left + origin.x, lastScroll.current.top + origin.y)
    zoomGesture.current = { anchor, x: origin.x, y: origin.y, time: now }
    const target = contentPointOf(layout, scale, anchor)
    el.scrollLeft = target.x - origin.x
    el.scrollTop = target.y - origin.y
    lastScroll.current = { left: el.scrollLeft, top: el.scrollTop }
    updateRange()
  }, [layout, scale, updateRange])

  // Scroll requests from page navigation / thumbnails.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !scrollRequest) return
    const box = layout.pages[scrollRequest.pageIndex]
    if (!box) return
    el.scrollTo({ top: box.top - VIEW_PADDING / 2, behavior: 'instant' as ScrollBehavior })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest])

  // Scroll handling, throttled to animation frames.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    const onScroll = () => {
      lastScroll.current = { left: el.scrollLeft, top: el.scrollTop }
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          updateRange()
        })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [updateRange])

  // Ctrl/⌘ + wheel (and trackpad pinch, which browsers report as ctrl+wheel) zooms around the cursor.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomOrigin.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const factor = Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.005)
      viewActions.setZoom(useViewStore.getState().zoom * factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Touch pinch-zoom (two fingers) around the pinch centre.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let start: { dist: number; zoom: number } | null = null
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) start = { dist: dist(e.touches), zoom: useViewStore.getState().zoom }
    }
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomOrigin.current = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
      }
      viewActions.setZoom(start.zoom * (dist(e.touches) / start.dist))
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) start = null
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  // Hold Space (or use the middle mouse button) and drag to pan.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping(e.target) && !e.repeat) {
        e.preventDefault()
        setPanning((p) => (p === 'off' ? 'ready' : p))
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPanning('off')
    }
    const blur = () => setPanning('off')
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el) return
    // A press on the empty workspace (not on a page) clears the selection.
    if (e.button === 0 && panning === 'off' && (e.target === el || e.target === el.firstElementChild)) {
      editorActions.stopEditing()
      editorActions.select(null)
    }
    if (!(panning === 'ready' || e.button === 1)) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const { scrollLeft, scrollTop } = el
    const byMiddle = e.button === 1
    setPanning('dragging')
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      el.scrollLeft = scrollLeft - (ev.clientX - startX)
      el.scrollTop = scrollTop - (ev.clientY - startY)
    }
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      setPanning((p) => (byMiddle || p !== 'dragging' ? 'off' : 'ready'))
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  return (
    <div
      ref={scrollRef}
      data-testid="document-viewport"
      tabIndex={0}
      aria-label="Document"
      onPointerDown={onPointerDown}
      className={cn(
        'scroll-thin relative h-full w-full overflow-auto bg-workspace outline-none',
        panning === 'ready' && 'cursor-grab',
        panning === 'dragging' && 'cursor-grabbing select-none',
      )}
    >
      <div className="relative" style={{ width: layout.contentWidth, height: layout.contentHeight }}>
        {range.near.map((i) =>
          pages[i] && layout.pages[i] ? (
            <PageView
              key={`${sessionId}:${pages[i].ref.id}`}
              page={pages[i]}
              index={i}
              box={layout.pages[i]}
              scale={scale}
              visible={range.visible.has(i)}
            />
          ) : null,
        )}
      </div>
    </div>
  )
}

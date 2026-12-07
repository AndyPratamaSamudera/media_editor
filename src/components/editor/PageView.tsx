import { memo, useEffect, useRef, useState } from 'react'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { releaseCanvas, renderKey, renderRefToCanvas, RenderCancelled } from '../../modules/pdf-renderer/renderPage'
import { Priority, scheduleRender } from '../../modules/pdf-renderer/renderScheduler'
import { getSourceDocument } from '../../modules/pdf-renderer/documentRegistry'
import type { PageBox } from '../../modules/pdf-renderer/layout'
import type { DisplayPage } from '../../types/pages'
import { EditLayer } from './EditLayer'
import { layerTransform } from '../../modules/pdf-renderer/pageRotation'
import { useEditorStore } from '../../stores/editorStore'

interface PageViewProps {
  page: DisplayPage
  /** Position in the document (0-based). */
  index: number
  box: PageBox
  scale: number
  /** On screen now (vs. prefetched just outside the viewport). */
  visible: boolean
}

/** Delay before re-rendering after a zoom change: the old bitmap is stretched meanwhile. */
const RERENDER_DELAY_MS = 140

/**
 * One page of the document. The page box is sized from page-space dimensions
 * times `scale`; the bitmap inside is purely a picture of it. The bitmap (of
 * the unrotated source page) and the editing layer share one frame, which a
 * page turned by the user rotates as a whole — so blending (highlighter) and
 * hit-testing behave the same on turned pages, and turning needs no re-render.
 */
export const PageView = memo(function PageView({ page, index, box, scale, visible }: PageViewProps) {
  const { docId, sourceIndex, rotation, id: pageId } = page.ref
  // The page holding the selection sits above its neighbours so handles near an edge stay usable.
  const holdsSelection = useEditorStore((s) => s.selectedId !== null && s.elements.some((e) => e.id === s.selectedId && e.pageId === pageId))
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const renderedScaleRef = useRef<number | null>(null)
  /** What the bitmap shows (source page + images taken out); a change re-renders. */
  const what = renderKey(page.ref)
  const renderedWhatRef = useRef<string | null>(null)
  const [state, setState] = useState<'pending' | 'done' | 'error'>('pending')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (renderedScaleRef.current === scale && renderedWhatRef.current === what && state !== 'error') return
    if (!getSourceDocument(docId)) return
    let job: { cancel: () => void } | null = null
    const delay = renderedScaleRef.current === null ? (visible ? 0 : 60) : RERENDER_DELAY_MS
    const timer = window.setTimeout(() => {
      const scheduled = scheduleRender(visible ? Priority.visible : Priority.prefetch, () => renderRefToCanvas(page.ref, scale))
      job = scheduled
      scheduled.promise.then(
        (canvas) => {
          const host = frameRef.current
          if (!host) return releaseCanvas(canvas)
          canvas.className = 'pointer-events-none absolute inset-0 h-full w-full'
          canvas.setAttribute('aria-hidden', 'true')
          canvas.dataset.pageCanvas = ''
          host.prepend(canvas)
          releaseCanvas(canvasRef.current)
          canvasRef.current = canvas
          renderedScaleRef.current = scale
          renderedWhatRef.current = what
          setState('done')
        },
        (error) => {
          if (error instanceof RenderCancelled) return
          console.warn(`Rendering page ${index + 1} failed`, (error as Error)?.name)
          setState('error')
        },
      )
    }, delay)
    return () => {
      window.clearTimeout(timer)
      job?.cancel()
    }
    // `state` intentionally omitted: it only gates retries, which bump `attempt`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, sourceIndex, scale, visible, attempt, what])

  // Unmounting (scrolled far away / document closed): free bitmap and page caches.
  useEffect(
    () => () => {
      releaseCanvas(canvasRef.current)
      canvasRef.current = null
      getSourceDocument(docId)
        ?.proxy.getPage(sourceIndex + 1)
        .then((p) => p.cleanup())
        .catch(() => {})
    },
    [docId, sourceIndex],
  )

  return (
    <div
      role="img"
      aria-label={`Page ${index + 1}`}
      data-page-index={index}
      data-page-id={pageId}
      data-page-width={page.width}
      data-page-rotation={rotation}
      data-render-state={state}
      className="absolute bg-white shadow-page"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height, zIndex: holdsSelection ? 1 : undefined }}
    >
      {state === 'pending' && !canvasRef.current && (
        <div className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-b from-white to-slate-50" />
      )}
      <div
        ref={frameRef}
        data-page-frame
        className="absolute top-0 left-0 origin-center"
        style={layerTransform(page.baseWidth, page.baseHeight, rotation, scale)}
      >
        {state !== 'error' && <EditLayer page={page} index={index} scale={scale} />}
      </div>
      {state === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white p-6 text-center text-sm text-muted">
          <AlertTriangle className="h-6 w-6 text-amber-500" />
          <p>Page {index + 1} could not be displayed.</p>
          <button
            type="button"
            onClick={() => {
              setState('pending')
              setAttempt((n) => n + 1)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 font-medium text-ink hover:bg-slate-50"
          >
            <RotateCw className="h-3.5 w-3.5" /> Try again
          </button>
        </div>
      )}
    </div>
  )
})

import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react'
import { Eraser, Undo2 } from 'lucide-react'
import { drawStrokes, nextWidth, type PenState, type Stroke } from '../../modules/signature/strokes'
import { opaqueBounds, padBounds } from '../../modules/image/imageProcessing'
import { cn } from '../../utils/cn'

export interface SignaturePadHandle {
  /** Renders the drawing as a transparent PNG cropped to the ink, or null if empty. */
  exportPng(): Promise<{ blob: Blob; width: number; height: number } | null>
}

const INKS = [
  { color: '#111827', label: 'Black' },
  { color: '#1e3a8a', label: 'Blue' },
]
const WIDTHS = [
  { w: 1.6, label: 'Fine' },
  { w: 2.6, label: 'Medium' },
  { w: 4, label: 'Bold' },
]
/** Export resolution relative to the pad, for crisp printing. */
const EXPORT_SCALE = 4

export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (empty: boolean) => void }>(function SignaturePad(
  { onChange },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [ink, setInk] = useState(INKS[0].color)
  const [width, setWidth] = useState(WIDTHS[1].w)
  const live = useRef<Stroke | null>(null)
  const pen = useRef<PenState>({ last: null })
  const size = useRef({ w: 0, h: 0 })

  const redraw = (extra?: Stroke | null) => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')!
    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.current.w, size.current.h)
    drawStrokes(ctx, extra ? [...strokes, extra] : strokes)
  }

  // Size the canvas to its box at device resolution.
  useEffect(() => {
    const c = canvasRef.current!
    const fit = () => {
      const r = c.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      size.current = { w: r.width, h: r.height }
      c.width = Math.round(r.width * dpr)
      c.height = Math.round(r.height * dpr)
      redraw()
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    redraw()
    onChange?.(strokes.length === 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes])

  const point = (e: Pick<PointerEvent, 'clientX' | 'clientY' | 'timeStamp' | 'pressure' | 'pointerType'>) => {
    const r = canvasRef.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const w = nextWidth(pen.current, x, y, e.timeStamp, width, e.pressure, e.pointerType === 'pen')
    pen.current.last = { x, y, t: e.timeStamp, w }
    return { x, y, w }
  }

  useImperativeHandle(ref, () => ({
    async exportPng() {
      if (!strokes.length) return null
      const { w, h } = size.current
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * EXPORT_SCALE)
      canvas.height = Math.round(h * EXPORT_SCALE)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.scale(EXPORT_SCALE, EXPORT_SCALE)
      drawStrokes(ctx, strokes)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const b = opaqueBounds(data, canvas.width, canvas.height, 4)
      if (!b) return null
      const p = padBounds(b, 6 * EXPORT_SCALE, canvas.width, canvas.height)
      const out = document.createElement('canvas')
      out.width = p.width
      out.height = p.height
      out.getContext('2d')!.drawImage(canvas, -p.x, -p.y)
      canvas.width = canvas.height = 0
      const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'))
      out.width = out.height = 0
      return blob ? { blob, width: p.width, height: p.height } : null
    },
  }))

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border border-line bg-white">
        <canvas
          ref={canvasRef}
          data-testid="signature-pad"
          aria-label="Draw your signature here with a mouse, finger or pen"
          className="block h-44 w-full cursor-crosshair touch-none sm:h-52"
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            pen.current = { last: null }
            live.current = { color: ink, points: [point(e.nativeEvent)] }
            redraw(live.current)
          }}
          onPointerMove={(e) => {
            if (!live.current) return
            // Coalesced events give smooth curves on fast strokes.
            const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? []
            for (const ev of coalesced.length ? coalesced : [e.nativeEvent]) live.current.points.push(point(ev))
            redraw(live.current)
          }}
          onPointerUp={() => {
            if (live.current) setStrokes((s) => [...s, live.current!])
            live.current = null
          }}
          onPointerCancel={() => {
            live.current = null
            redraw()
          }}
        />
        {/* Signing guide: not part of the exported image. */}
        <div className="pointer-events-none absolute inset-x-8 bottom-10 flex items-end gap-2 text-slate-300">
          <span className="text-lg leading-none">×</span>
          <span className="mb-0.5 h-px flex-1 bg-slate-200" />
        </div>
        {strokes.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-slate-400">Sign here with your mouse, finger or pen</p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5" role="group" aria-label="Ink colour">
          {INKS.map((i) => (
            <button
              key={i.color}
              type="button"
              aria-label={`${i.label} ink`}
              aria-pressed={ink === i.color}
              onClick={() => setInk(i.color)}
              className={cn('h-6 w-6 rounded-full ring-offset-2', ink === i.color && 'ring-2 ring-accent')}
              style={{ background: i.color }}
            />
          ))}
        </div>
        <div className="flex rounded-md border border-line bg-slate-50 p-0.5" role="group" aria-label="Pen width">
          {WIDTHS.map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={width === o.w}
              onClick={() => setWidth(o.w)}
              className={cn('rounded px-2.5 py-1 text-xs text-slate-600', width === o.w && 'bg-surface text-ink shadow-sm')}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1">
          <button
            type="button"
            disabled={!strokes.length}
            onClick={() => setStrokes((s) => s.slice(0, -1))}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo stroke
          </button>
          <button
            type="button"
            disabled={!strokes.length}
            onClick={() => setStrokes([])}
            data-testid="pad-clear"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <Eraser className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      </div>
    </div>
  )
})

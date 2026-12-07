import { memo } from 'react'
import { StickyNote } from 'lucide-react'
import type { EditorElement, ImageElement, InkElement, LineElement, MarkupElement, ShapeElement } from '../../../types/elements'
import { elementBox } from '../../../modules/pdf-editor/elementBox'
import { getAsset } from '../../../modules/image/assetStore'
import { cropOf, isCropped } from '../../../modules/image/crop'
import { arrowHead, inkPath, lineShaft, markupLine } from '../../../modules/pdf-editor/shapes'
import { TextContent } from './TextView'

interface ElementViewProps {
  el: EditorElement
  scale: number
  editing: boolean
  interactive: boolean
  fontVersion: number
  onPointerDown?: (e: React.PointerEvent, el: EditorElement) => void
  onDoubleClick?: (el: EditorElement) => void
  /** A picture only (thumbnails): no identity attributes, no interaction. */
  decorative?: boolean
}

/** Width of the invisible band around thin strokes that still counts as a hit, in CSS px. */
const HIT_PX = 10

export const ElementView = memo(function ElementView({
  el,
  scale,
  editing,
  interactive,
  fontVersion,
  onPointerDown,
  onDoubleClick,
  decorative = false,
}: ElementViewProps) {
  const box = elementBox(el)
  // Strokes are hit along the stroke, not anywhere in their (possibly large) bounding box.
  const strokeHit = el.type === 'line' || el.type === 'ink' || el.type === 'markup' || (el.type === 'shape' && !el.fillColor)
  return (
    <div
      data-element-id={decorative ? undefined : el.id}
      data-element-type={decorative ? undefined : el.type}
      data-element-role={!decorative && (el.type === 'image' || el.type === 'shape') ? el.role : undefined}
      className="absolute select-none"
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: box.width * scale,
        height: box.height * scale,
        transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
        opacity: el.opacity,
        background: el.type === 'text' && el.backgroundColor ? el.backgroundColor : undefined,
        mixBlendMode: (el.type === 'ink' && el.highlighter) || (el.type === 'markup' && el.kind === 'highlight') ? 'multiply' : undefined,
        pointerEvents: interactive && !strokeHit ? 'auto' : 'none',
        cursor: interactive ? 'move' : undefined,
        touchAction: 'none',
        visibility: editing ? 'hidden' : undefined,
      }}
      onPointerDown={onPointerDown && ((e) => onPointerDown(e, el))}
      onDoubleClick={onDoubleClick && (() => onDoubleClick(el))}
    >
      <Content el={el} scale={scale} fontVersion={fontVersion} interactive={interactive} />
    </div>
  )
})

function Content({ el, scale, fontVersion, interactive }: { el: EditorElement; scale: number; fontVersion: number; interactive: boolean }) {
  switch (el.type) {
    case 'text':
      return <TextContent el={el} scale={scale} fontVersion={fontVersion} />
    case 'image':
      return <ImageContent el={el} />
    case 'shape':
      return <ShapeContent el={el} scale={scale} interactive={interactive} />
    case 'line':
      return <LineContent el={el} scale={scale} interactive={interactive} />
    case 'ink':
      return <InkContent el={el} scale={scale} interactive={interactive} />
    case 'markup':
      return <MarkupContent el={el} scale={scale} interactive={interactive} />
    case 'note':
      return (
        <div className="flex h-full w-full items-center justify-center rounded-[3px] shadow-sm" style={{ background: el.color }} title={el.text || 'Empty note'}>
          <StickyNote className="h-[70%] w-[70%] text-black/60" strokeWidth={1.75} />
        </div>
      )
  }
}

function ImageContent({ el }: { el: ImageElement }) {
  const asset = getAsset(el.assetId)
  if (!asset) return <div className="h-full w-full bg-slate-100" />
  if (!isCropped(el)) return <img src={asset.url} alt="" draggable={false} className="pointer-events-none block h-full w-full" />
  // The full image, positioned so that the visible window fills the box (as in the export).
  const c = cropOf(el)
  const w = 1 - c.left - c.right
  const h = 1 - c.top - c.bottom
  return (
    <div className="relative h-full w-full overflow-hidden">
      <img
        src={asset.url}
        alt=""
        draggable={false}
        className="pointer-events-none absolute block max-w-none"
        style={{ left: `${(-c.left / w) * 100}%`, top: `${(-c.top / h) * 100}%`, width: `${100 / w}%`, height: `${100 / h}%` }}
      />
    </div>
  )
}

const hitStyle = (interactive: boolean): React.CSSProperties => ({ pointerEvents: interactive ? 'visibleStroke' : 'none', cursor: 'move' })

function ShapeContent({ el, scale, interactive }: { el: ShapeElement; scale: number; interactive: boolean }) {
  if (el.role === 'redaction') {
    // Marked, not yet applied: what is underneath stays visible until the download removes it.
    return (
      <div
        className="h-full w-full outline-2 -outline-offset-1 outline-red-600 outline-dashed"
        title="Marked for redaction — removed when you download"
        style={{
          background: `repeating-linear-gradient(135deg, ${el.fillColor ?? '#000'}66 0 6px, ${el.fillColor ?? '#000'}33 6px 12px)`,
        }}
      />
    )
  }
  const w = el.width * scale
  const h = el.height * scale
  const sw = el.strokeColor ? el.strokeWidth * scale : 0
  // The stroke lies inside the box, as in the exported PDF.
  const inset = sw / 2
  const common = {
    fill: el.fillColor ?? 'none',
    stroke: el.strokeColor ?? 'none',
    strokeWidth: sw,
  }
  return (
    <svg width={w} height={h} className="block overflow-visible" aria-hidden="true">
      {el.shape === 'ellipse' ? (
        <>
          <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - inset)} ry={Math.max(0, h / 2 - inset)} {...common} />
          {!el.fillColor && (
            <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - inset)} ry={Math.max(0, h / 2 - inset)} fill="none" stroke="transparent" strokeWidth={Math.max(sw, HIT_PX)} style={hitStyle(interactive)} />
          )}
        </>
      ) : (
        <>
          <rect x={inset} y={inset} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} {...common} shapeRendering={el.role === 'shape' ? undefined : 'crispEdges'} />
          {!el.fillColor && (
            <rect x={inset} y={inset} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} fill="none" stroke="transparent" strokeWidth={Math.max(sw, HIT_PX)} style={hitStyle(interactive)} />
          )}
        </>
      )}
    </svg>
  )
}

function LineContent({ el, scale, interactive }: { el: LineElement; scale: number; interactive: boolean }) {
  // Coordinates relative to the element's box origin (its top-left bound).
  // Geometry in page space (as the export computes it), then scaled: arrow heads keep their size at any zoom.
  const pa = { x: el.x1 - el.x, y: el.y1 - el.y }
  const pb = { x: el.x2 - el.x, y: el.y2 - el.y }
  const px = (p: typeof pa) => ({ x: p.x * scale, y: p.y * scale })
  const a = px(pa)
  const b = px(pb)
  const sw = el.strokeWidth * scale
  const [s0, s1] = lineShaft(pa, pb, el.strokeWidth, el.arrowStart, el.arrowEnd).map(px)
  const head = (from: typeof pa, tip: typeof pa) => arrowHead(from, tip, el.strokeWidth).map((p) => `${p.x * scale},${p.y * scale}`).join(' ')
  return (
    <svg width={1} height={1} className="absolute top-0 left-0 overflow-visible" aria-hidden="true">
      <line x1={s0.x} y1={s0.y} x2={s1.x} y2={s1.y} stroke={el.color} strokeWidth={sw} strokeLinecap={el.arrowStart || el.arrowEnd ? 'butt' : 'round'} />
      {el.arrowEnd && <polygon points={head(pa, pb)} fill={el.color} />}
      {el.arrowStart && <polygon points={head(pb, pa)} fill={el.color} />}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={Math.max(sw, HIT_PX)} strokeLinecap="round" style={hitStyle(interactive)} />
    </svg>
  )
}

function InkContent({ el, scale, interactive }: { el: InkElement; scale: number; interactive: boolean }) {
  const d = inkPath(el.points)
  const w = el.width * scale
  const h = el.height * scale
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${el.naturalWidth} ${el.naturalHeight}`}
      preserveAspectRatio="none"
      className="block overflow-visible"
      aria-hidden="true"
    >
      {/* Line width stays constant when the drawing is resized, as in the export. */}
      <path d={d} fill="none" stroke={el.color} strokeWidth={el.strokeWidth * scale} strokeLinecap={el.highlighter ? 'square' : 'round'} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(el.strokeWidth * scale, HIT_PX)} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={hitStyle(interactive)} />
    </svg>
  )
}

function MarkupContent({ el, scale, interactive }: { el: MarkupElement; scale: number; interactive: boolean }) {
  return (
    <>
      {el.rects.map((r, i) => {
        const left = (r.x - el.x) * scale
        const top = (r.y - el.y) * scale
        const width = r.width * scale
        const height = r.height * scale
        const style: React.CSSProperties = { left, width, pointerEvents: interactive ? 'auto' : 'none', cursor: 'pointer' }
        if (el.kind === 'highlight') return <div key={i} className="absolute" style={{ ...style, top, height, background: el.color }} />
        const line = markupLine(r, el.kind)
        const thickness = Math.max(1, line.thickness * scale)
        const y = (line.centre - el.y) * scale - thickness / 2
        return (
          // A taller transparent band keeps thin lines easy to click.
          <div key={i} className="absolute" style={{ ...style, top: y - 4, height: thickness + 8 }}>
            <div className="absolute right-0 left-0" style={{ top: 4, height: thickness, background: el.color }} />
          </div>
        )
      })}
    </>
  )
}

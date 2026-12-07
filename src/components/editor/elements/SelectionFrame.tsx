import { Copy, Pencil, SlidersHorizontal, Trash2 } from 'lucide-react'
import type { EditorElement, LineElement, NoteElement, TextElement } from '../../../types/elements'
import { elementBox } from '../../../modules/pdf-editor/elementBox'
import {
  bounds,
  clampCenterToPage,
  HANDLES,
  handleSign,
  isCorner,
  resizeBox,
  rotationTowards,
  type Handle,
} from '../../../modules/pdf-editor/geometry'
import { trackPointer } from '../../../modules/pdf-editor/trackPointer'
import { snapAngle } from '../../../modules/pdf-editor/shapes'
import { editorActions } from '../../../stores/editorStore'
import { useViewStore } from '../../../stores/viewStore'
import type { Point } from '../../../modules/pdf-renderer/coordinates'
import { baseToDisplay, displayToBase, type QuarterTurn } from '../../../modules/pdf-renderer/pageRotation'

interface SelectionFrameProps {
  el: EditorElement
  scale: number
  editing: boolean
  pageWidth: number
  pageHeight: number
  /** Rotation the user gave the page; the frame turns with it, the toolbar must not. */
  pageRotation: QuarterTurn
  toPage: (clientX: number, clientY: number) => Point
}

/**
 * On touch screens handles are drawn larger and get an invisible hit area of
 * about 40 px, so a fingertip can grab them without hitting the page.
 */
const TOUCH = "pointer-coarse:h-4 pointer-coarse:w-4 pointer-coarse:before:absolute pointer-coarse:before:-inset-3 pointer-coarse:before:rounded-full pointer-coarse:before:content-['']"

const HANDLE_ANGLE: Record<Handle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize']

function cursorFor(handle: Handle, rotation: number) {
  const steps = Math.round((((HANDLE_ANGLE[handle] + rotation) % 360) + 360) / 45) % 4
  return CURSORS[steps]
}

/** Text resizes its width from the side handles and scales its font from the corners. */
const TEXT_HANDLES: Handle[] = ['nw', 'ne', 'e', 'se', 'sw', 'w']
const MIN_FONT = 1
const MAX_FONT = 400

const NO_HANDLES: Handle[] = []

export function SelectionFrame({ el, scale, editing, pageWidth, pageHeight, pageRotation, toPage }: SelectionFrameProps) {
  const box = elementBox(el)
  const handles = el.type === 'text' ? TEXT_HANDLES : el.type === 'note' || el.type === 'markup' || el.type === 'line' ? NO_HANDLES : HANDLES
  const rotatable = el.type === 'text' || el.type === 'image' || el.type === 'shape' || el.type === 'ink'

  const startResize = (e: React.PointerEvent, handle: Handle) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const startEl = el
    const startBox = box
    editorActions.beginGesture()
    trackPointer(
      e,
      (ev) => {
        const p = toPage(ev.clientX, ev.clientY)
        if (startEl.type !== 'text') {
          const keep = startEl.type === 'image' ? startEl.keepAspectRatio !== ev.shiftKey : ev.shiftKey
          const b = resizeBox(startBox, handle, p, { keepAspectRatio: keep, minWidth: 2, minHeight: 2 })
          editorActions.updateTransient(startEl.id, { x: b.x, y: b.y, width: b.width, height: b.height })
          return
        }
        if (isCorner(handle)) {
          const b = resizeBox(startBox, handle, p, { keepAspectRatio: true, minWidth: 4, minHeight: 4 })
          const k = b.width / startBox.width
          const fontSize = Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(startEl.fontSize * k * 10) / 10))
          const patch: Partial<TextElement> = { fontSize, x: b.x, y: b.y }
          if (!startEl.autoWidth) patch.width = startEl.width * (fontSize / startEl.fontSize)
          editorActions.updateTransient<TextElement>(startEl.id, patch)
        } else {
          const b = resizeBox(startBox, handle, p, { minWidth: startEl.fontSize, minHeight: 1 })
          editorActions.updateTransient<TextElement>(startEl.id, { autoWidth: false, width: b.width, x: b.x, y: b.y })
        }
      },
      (cancelled) => (cancelled ? editorActions.cancelGesture() : editorActions.endGesture('Resize')),
    )
  }

  const startRotate = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const startBox = box
    editorActions.beginGesture()
    trackPointer(
      e,
      (ev) => {
        const rotation = rotationTowards(startBox, toPage(ev.clientX, ev.clientY), ev.shiftKey)
        // Keep the centre on the page (rotation alone never moves it, but be safe).
        const b = clampCenterToPage({ ...startBox, rotation }, pageWidth, pageHeight)
        editorActions.updateTransient(el.id, { rotation, x: b.x, y: b.y })
      },
      (cancelled) => (cancelled ? editorActions.cancelGesture() : editorActions.endGesture('Rotate')),
    )
  }

  // The context bar sits below the element as the user sees it (the page may be turned).
  const startEndpoint = (e: React.PointerEvent, which: 1 | 2) => {
    if (e.button !== 0 || el.type !== 'line') return
    e.stopPropagation()
    e.preventDefault()
    const line = el
    editorActions.beginGesture()
    trackPointer(
      e,
      (ev) => {
        let p = toPage(ev.clientX, ev.clientY)
        p = { x: Math.max(0, Math.min(pageWidth, p.x)), y: Math.max(0, Math.min(pageHeight, p.y)) }
        if (ev.shiftKey) {
          const other = which === 1 ? { x: line.x2, y: line.y2 } : { x: line.x1, y: line.y1 }
          p = snapAngle(other, p)
        }
        editorActions.updateTransient<LineElement>(line.id, which === 1 ? { x1: p.x, y1: p.y } : { x2: p.x, y2: p.y })
      },
      (cancelled) => (cancelled ? editorActions.cancelGesture() : editorActions.endGesture('Change line')),
    )
  }

  const outer = bounds(box)
  const corners = [
    { x: outer.x, y: outer.y },
    { x: outer.x + outer.width, y: outer.y },
    { x: outer.x, y: outer.y + outer.height },
    { x: outer.x + outer.width, y: outer.y + outer.height },
  ].map((p) => baseToDisplay(p, pageWidth, pageHeight, pageRotation))
  const barAnchor = displayToBase(
    { x: (Math.min(...corners.map((c) => c.x)) + Math.max(...corners.map((c) => c.x))) / 2, y: Math.max(...corners.map((c) => c.y)) },
    pageWidth,
    pageHeight,
    pageRotation,
  )

  if (el.type === 'line') {
    return (
      <>
        <svg data-testid="selection-frame" className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
          <line x1={el.x1 * scale} y1={el.y1 * scale} x2={el.x2 * scale} y2={el.y2 * scale} stroke="var(--color-accent)" strokeWidth={1} strokeDasharray="4 3" />
        </svg>
        {!editing &&
          ([1, 2] as const).map((w) => (
            <span
              key={w}
              data-handle={`p${w}`}
              onPointerDown={(e) => startEndpoint(e, w)}
              className={`pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-accent bg-white shadow-sm ${TOUCH}`}
              style={{ left: (w === 1 ? el.x1 : el.x2) * scale, top: (w === 1 ? el.y1 : el.y2) * scale, cursor: 'crosshair', touchAction: 'none' }}
            />
          ))}
        {!editing && <ContextBar el={el} scale={scale} anchor={barAnchor} pageRotation={pageRotation} />}
      </>
    )
  }

  return (
    <>
      <div
        data-testid="selection-frame"
        className="pointer-events-none absolute"
        style={{
          left: box.x * scale,
          top: box.y * scale,
          width: box.width * scale,
          height: box.height * scale,
          transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
          outline: `1.5px ${editing ? 'dashed' : 'solid'} var(--color-accent)`,
          outlineOffset: 1,
        }}
      >
        {!editing && (
          <>
            {handles.map((h) => {
              const [sx, sy] = handleSign(h)
              return (
                <span
                  key={h}
                  data-handle={h}
                  onPointerDown={(e) => startResize(e, h)}
                  className={`pointer-events-auto absolute h-2.5 w-2.5 rounded-[3px] border-[1.5px] border-accent bg-white shadow-sm ${TOUCH}`}
                  style={{
                    left: `${(sx + 1) * 50}%`,
                    top: `${(sy + 1) * 50}%`,
                    transform: 'translate(-50%, -50%)',
                    cursor: cursorFor(h, el.rotation + pageRotation),
                    touchAction: 'none',
                  }}
                />
              )
            })}
            {rotatable && (
              <>
                <span className="absolute left-1/2 h-5 w-px -translate-x-1/2 bg-accent" style={{ top: -22 }} />
                <span
                  data-handle="rotate"
                  aria-label="Rotate"
                  onPointerDown={startRotate}
                  className={`pointer-events-auto absolute left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-[1.5px] border-accent bg-white shadow-sm ${TOUCH}`}
                  style={{ top: -30, cursor: 'grab', touchAction: 'none' }}
                />
              </>
            )}
          </>
        )}
      </div>

      {!editing && <ContextBar el={el} scale={scale} anchor={barAnchor} pageRotation={pageRotation} />}
    </>
  )
}

function ContextBar({ el, scale, anchor, pageRotation }: { el: EditorElement; scale: number; anchor: Point; pageRotation: QuarterTurn }) {
  return (
    <div
      className="absolute z-10 h-0 w-0"
      style={{ left: anchor.x * scale, top: anchor.y * scale, transform: pageRotation ? `rotate(${-pageRotation}deg)` : undefined }}
    >
      <div
        data-testid="context-bar"
        className="absolute top-3 left-0 flex -translate-x-1/2 flex-col items-stretch gap-1 rounded-lg border border-line bg-surface p-0.5 shadow-pop"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {el.type === 'note' && <NoteText el={el} />}
        <div className="flex items-center justify-center gap-0.5">
          {el.type === 'text' && (
            <ContextButton label="Edit text" onClick={() => editorActions.startEditing(el.id)}>
              <Pencil className="h-3.5 w-3.5" />
            </ContextButton>
          )}
          {el.type !== 'markup' && (
            <ContextButton label="Duplicate" onClick={() => editorActions.duplicate(el.id)}>
              <Copy className="h-3.5 w-3.5" />
            </ContextButton>
          )}
          {el.type !== 'note' && (
            // The properties panel is hidden on small screens; this opens it as a sheet.
            <ContextButton label="Properties" onClick={() => useViewStore.setState({ propertiesSheetOpen: true })} className="lg:hidden" testId="open-properties">
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </ContextButton>
          )}
          <ContextButton label="Delete" onClick={() => editorActions.remove(el.id)} danger>
            <Trash2 className="h-3.5 w-3.5" />
          </ContextButton>
        </div>
      </div>
    </div>
  )
}

/** The comment of a sticky note, edited right below it (works without the properties panel, e.g. on phones). */
function NoteText({ el }: { el: NoteElement }) {
  return (
    <textarea
      data-testid="note-text"
      aria-label="Note text"
      placeholder="Write a note…"
      autoFocus={!el.text}
      value={el.text}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => editorActions.update<NoteElement>(el.id, { text: e.target.value }, 'Edit note', 'note-text')}
      className="h-24 w-56 resize-none rounded-md border border-line bg-amber-50/60 p-2 text-sm outline-none focus:border-accent"
    />
  )
}

function ContextButton({
  label,
  onClick,
  danger,
  className = '',
  testId,
  children,
}: {
  label: string
  onClick: () => void
  danger?: boolean
  className?: string
  testId?: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      data-testid={testId}
      className={`flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 pointer-coarse:h-9 pointer-coarse:w-9 ${danger ? 'hover:text-danger' : 'hover:text-ink'} ${className}`}
    >
      {children}
    </button>
  )
}

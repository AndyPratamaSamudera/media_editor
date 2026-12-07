import type { InkElement, LineElement, MarkupElement, NoteElement, ShapeElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'
import type { Point } from '../../modules/pdf-renderer/coordinates'
import { editorActions, newElementId } from '../../stores/editorStore'
import { useViewStore, viewActions, type ToolId } from '../../stores/viewStore'
import { trackPointer } from '../../modules/pdf-editor/trackPointer'
import { inkFromPoints, lineBounds, rectsBounds, simplifyPoints, snapAngle } from '../../modules/pdf-editor/shapes'
import { genericMeasure, positionAt, readingOrder, selectionRects } from '../../modules/pdf-text/textSelection'
import type { PageText } from '../../modules/pdf-text/pageText'
import { toast } from '../../stores/toastStore'

export interface CreationContext {
  page: DisplayPage
  scale: number
  toPage: (clientX: number, clientY: number) => Point
  /** Text of the page, for text markup; null while unknown. */
  text: PageText | null
}

/** Below this many screen pixels a drag counts as a click. */
const CLICK_PX = 4
export const NOTE_SIZE = 22

const clampTo = (p: Point, page: DisplayPage): Point => ({
  x: Math.max(0, Math.min(page.baseWidth, p.x)),
  y: Math.max(0, Math.min(page.baseHeight, p.y)),
})

const base = (page: DisplayPage) => ({ id: newElementId(), pageId: page.ref.id, rotation: 0, opacity: 1 })

/** Handles a press on the page with a creation tool. Returns true if it started something. */
export function startCreation(e: React.PointerEvent, tool: ToolId, ctx: CreationContext): boolean {
  switch (tool) {
    case 'draw':
      return startInk(e, ctx)
    case 'shapes':
    case 'whiteout': {
      const kind = tool === 'whiteout' ? 'whiteout' : useViewStore.getState().toolOptions.shapeKind
      return kind === 'line' || kind === 'arrow' ? startLine(e, ctx, kind === 'arrow') : startBox(e, ctx, kind)
    }
    case 'redact':
      return useViewStore.getState().toolOptions.redactMode === 'text' ? startMarkup(e, ctx, true) : startBox(e, ctx, 'redaction')
    case 'note':
      return placeNote(ctx.toPage(e.clientX, e.clientY), ctx)
    case 'markup':
      return startMarkup(e, ctx, false)
    case 'move-area':
      return startMoveArea(e, ctx)
    default:
      return false
  }
}

function startInk(e: React.PointerEvent, ctx: CreationContext) {
  const o = useViewStore.getState().toolOptions
  const highlighter = o.drawMode === 'highlighter'
  const strokeWidth = highlighter ? o.highlighterWidth : o.penWidth
  const abs: number[] = []
  const push = (p: Point) => {
    const q = clampTo(p, ctx.page)
    abs.push(q.x, q.y)
  }
  push(ctx.toPage(e.clientX, e.clientY))
  const make = (): InkElement => ({
    ...base(ctx.page),
    id,
    type: 'ink',
    ...inkFromPoints(abs, strokeWidth),
    color: highlighter ? o.highlighterColor : o.penColor,
    strokeWidth,
    highlighter,
  })
  const id = newElementId()
  editorActions.stopEditing()
  editorActions.beginGesture()
  editorActions.addTransient(make())
  editorActions.select(null) // no selection frame while drawing
  trackPointer(
    e,
    (ev) => {
      // Coalesced events give the full-resolution path on fast strokes.
      const events = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : []
      for (const c of events.length ? events : [ev]) push(ctx.toPage(c.clientX, c.clientY))
      editorActions.updateTransient<InkElement>(id, inkPatch(abs, strokeWidth))
    },
    (cancelled) => {
      if (cancelled) return editorActions.cancelGesture()
      const simplified = simplifyPoints(abs, 0.6 / Math.max(0.25, ctx.scale))
      editorActions.updateTransient<InkElement>(id, inkPatch(simplified, strokeWidth))
      editorActions.endGesture(highlighter ? 'Highlighter' : 'Draw')
    },
  )
  return true
}

const inkPatch = (abs: number[], strokeWidth: number): Partial<InkElement> => inkFromPoints(abs, strokeWidth)

const DEFAULT_BOX = { rect: { w: 120, h: 80 }, ellipse: { w: 100, h: 100 }, whiteout: { w: 120, h: 24 }, redaction: { w: 120, h: 24 } }

function startBox(e: React.PointerEvent, ctx: CreationContext, kind: 'rect' | 'ellipse' | 'whiteout' | 'redaction') {
  const o = useViewStore.getState().toolOptions
  const start = clampTo(ctx.toPage(e.clientX, e.clientY), ctx.page)
  const id = newElementId()
  const whiteout = kind === 'whiteout'
  const cover = whiteout || kind === 'redaction'
  const el: ShapeElement = {
    ...base(ctx.page),
    id,
    type: 'shape',
    shape: kind === 'ellipse' ? 'ellipse' : 'rect',
    role: kind === 'redaction' ? 'redaction' : whiteout ? 'whiteout' : 'shape',
    x: start.x,
    y: start.y,
    width: 0,
    height: 0,
    strokeColor: cover ? null : o.shapeStroke,
    strokeWidth: cover ? 0 : o.shapeWidth,
    fillColor: kind === 'redaction' ? '#000000' : whiteout ? '#ffffff' : o.shapeFill,
  }
  let moved = false
  editorActions.stopEditing()
  editorActions.beginGesture()
  editorActions.addTransient(el)
  trackPointer(
    e,
    (ev) => {
      let p = clampTo(ctx.toPage(ev.clientX, ev.clientY), ctx.page)
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * ctx.scale < CLICK_PX) return
      moved = true
      if (ev.shiftKey) {
        // Square / circle.
        const side = Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y))
        p = { x: start.x + Math.sign(p.x - start.x || 1) * side, y: start.y + Math.sign(p.y - start.y || 1) * side }
      }
      editorActions.updateTransient<ShapeElement>(id, {
        x: Math.min(start.x, p.x),
        y: Math.min(start.y, p.y),
        width: Math.abs(p.x - start.x),
        height: Math.abs(p.y - start.y),
      })
    },
    (cancelled) => {
      if (cancelled) return editorActions.cancelGesture()
      if (!moved) {
        // A click places a default-size shape centred on the point.
        const d = DEFAULT_BOX[kind]
        const w = Math.min(d.w, ctx.page.baseWidth)
        const h = Math.min(d.h, ctx.page.baseHeight)
        editorActions.updateTransient<ShapeElement>(id, {
          width: w,
          height: h,
          x: Math.max(0, Math.min(ctx.page.baseWidth - w, start.x - w / 2)),
          y: Math.max(0, Math.min(ctx.page.baseHeight - h, start.y - h / 2)),
        })
      }
      editorActions.endGesture(
        kind === 'redaction' ? 'Mark for redaction' : whiteout ? 'Add whiteout' : kind === 'ellipse' ? 'Add ellipse' : 'Add rectangle',
      )
      editorActions.select(id)
      viewActions.setTool('select')
    },
  )
  return true
}

/** Smallest area (points) worth moving. */
const MIN_AREA_SIDE = 4

/** Drags out the area to move; the picture and its cover are made on release. */
function startMoveArea(e: React.PointerEvent, ctx: CreationContext) {
  const start = clampTo(ctx.toPage(e.clientX, e.clientY), ctx.page)
  const id = newElementId()
  // Preview frame only; it is never committed.
  const frame: ShapeElement = {
    ...base(ctx.page),
    id,
    type: 'shape',
    shape: 'rect',
    role: 'shape',
    x: start.x,
    y: start.y,
    width: 0,
    height: 0,
    strokeColor: '#f08c00',
    strokeWidth: 1,
    fillColor: null,
  }
  editorActions.stopEditing()
  editorActions.beginGesture()
  editorActions.addTransient(frame)
  editorActions.select(null)
  let rect = { x: start.x, y: start.y, width: 0, height: 0 }
  trackPointer(
    e,
    (ev) => {
      const p = clampTo(ctx.toPage(ev.clientX, ev.clientY), ctx.page)
      rect = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) }
      editorActions.updateTransient<ShapeElement>(id, rect)
    },
    (cancelled) => {
      editorActions.cancelGesture()
      if (cancelled) return
      if (rect.width < MIN_AREA_SIDE || rect.height < MIN_AREA_SIDE) {
        toast('Drag a box around what you want to move, e.g. a table.')
        return
      }
      void import('../../modules/pdf-editor/moveArea').then((m) => m.moveArea(ctx.page, rect))
    },
  )
  return true
}

function startLine(e: React.PointerEvent, ctx: CreationContext, arrow: boolean) {
  const o = useViewStore.getState().toolOptions
  const start = clampTo(ctx.toPage(e.clientX, e.clientY), ctx.page)
  const id = newElementId()
  const el: LineElement = {
    ...base(ctx.page),
    id,
    type: 'line',
    x1: start.x,
    y1: start.y,
    x2: start.x,
    y2: start.y,
    ...lineBounds(start.x, start.y, start.x, start.y),
    color: o.shapeStroke,
    strokeWidth: o.shapeWidth,
    arrowStart: false,
    arrowEnd: arrow,
  }
  let moved = false
  editorActions.stopEditing()
  editorActions.beginGesture()
  editorActions.addTransient(el)
  trackPointer(
    e,
    (ev) => {
      let p = clampTo(ctx.toPage(ev.clientX, ev.clientY), ctx.page)
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * ctx.scale < CLICK_PX) return
      moved = true
      if (ev.shiftKey) p = clampTo(snapAngle(start, p), ctx.page)
      editorActions.updateTransient<LineElement>(id, { x2: p.x, y2: p.y })
    },
    (cancelled) => {
      if (cancelled) return editorActions.cancelGesture()
      if (!moved) {
        const x2 = Math.min(ctx.page.baseWidth, start.x + 120)
        editorActions.updateTransient<LineElement>(id, { x2, y2: start.y })
      }
      editorActions.endGesture(arrow ? 'Add arrow' : 'Add line')
      editorActions.select(id)
      viewActions.setTool('select')
    },
  )
  return true
}

function placeNote(at: Point, ctx: CreationContext) {
  const o = useViewStore.getState().toolOptions
  const p = clampTo(at, ctx.page)
  const note: NoteElement = {
    ...base(ctx.page),
    type: 'note',
    x: Math.max(0, Math.min(ctx.page.baseWidth - NOTE_SIZE, p.x - NOTE_SIZE / 2)),
    y: Math.max(0, Math.min(ctx.page.baseHeight - NOTE_SIZE, p.y - NOTE_SIZE / 2)),
    width: NOTE_SIZE,
    height: NOTE_SIZE,
    text: '',
    color: o.noteColor,
  }
  editorActions.stopEditing()
  editorActions.add(note)
  viewActions.setTool('select')
  return true
}

let warnedNoText = false

/** Pad around text marked for redaction, so glyph edges are covered too. */
const REDACT_PAD = 1

function startMarkup(e: React.PointerEvent, ctx: CreationContext, redact: boolean) {
  if (!ctx.text) {
    // Text is read in the background when the tool is chosen; a press can come first.
    toast('Still reading the text of this page — try again in a moment.')
    return false
  }
  const lines = readingOrder(ctx.text.blocks)
  const p0 = ctx.toPage(e.clientX, e.clientY)
  const start = positionAt(lines, p0, genericMeasure, 14)
  if (!start) {
    if (!warnedNoText || !ctx.text.hasText) {
      toast(
        ctx.text.hasText
          ? 'Press on the text you want to mark, then drag across it.'
          : redact
            ? 'This page has no selectable text. Recognise its text first (OCR), or redact by area.'
            : 'This page has no selectable text. Recognise its text first (OCR) or use the highlighter pen.',
      )
      warnedNoText = true
    }
    return false
  }
  const o = useViewStore.getState().toolOptions
  const id = newElementId()
  let added = false
  editorActions.stopEditing()
  editorActions.beginGesture()
  trackPointer(
    e,
    (ev) => {
      const end = positionAt(lines, ctx.toPage(ev.clientX, ev.clientY), genericMeasure)
      if (!end) return
      const rects = selectionRects(lines, start, end)
      if (!rects.length) return
      const patch = { rects, ...rectsBounds(rects) }
      if (!added) {
        // While dragging, a redaction shows as a translucent preview of the lines it will cover.
        const el: MarkupElement = redact
          ? { ...base(ctx.page), id, type: 'markup', kind: 'highlight', color: '#000000', opacity: 0.35, ...patch }
          : { ...base(ctx.page), id, type: 'markup', kind: o.markupKind, color: o.markupColors[o.markupKind], ...patch }
        editorActions.addTransient(el)
        editorActions.select(null)
        added = true
      } else editorActions.updateTransient<MarkupElement>(id, patch)
    },
    (cancelled) => {
      if (cancelled || !added) return editorActions.cancelGesture()
      if (redact) {
        const preview = editorActions.getElement(id)
        const rects = preview?.type === 'markup' ? preview.rects : []
        editorActions.replaceTransient(
          id,
          rects.map((r): ShapeElement => ({
            ...base(ctx.page),
            type: 'shape',
            shape: 'rect',
            role: 'redaction',
            x: Math.max(0, r.x - REDACT_PAD),
            y: Math.max(0, r.y - REDACT_PAD),
            width: r.width + REDACT_PAD * 2,
            height: r.height + REDACT_PAD * 2,
            strokeColor: null,
            strokeWidth: 0,
            fillColor: '#000000',
          })),
        )
        return editorActions.endGesture('Mark text for redaction')
      }
      editorActions.endGesture({ highlight: 'Highlight', underline: 'Underline', strikeout: 'Strikethrough' }[o.markupKind])
    },
  )
  return true
}

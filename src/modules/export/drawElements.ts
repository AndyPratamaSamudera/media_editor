import { PDFArray, PDFName, PDFRef, type PDFContext, type PDFDict, type PDFFont, type PDFImage, type PDFPageLeaf } from 'pdf-lib'
import type { EditorElement, ImageElement, InkElement, LineElement, ShapeElement, TextElement } from '../../types/elements'
import type { TextLayout } from '../text-editor/textLayout'
import type { Matrix } from '../pdf-renderer/coordinates'
import { faceMetrics } from '../fonts/fontCatalog'
import { arrowHead, lineShaft } from '../pdf-editor/shapes'
import { fullImageRect, isCropped } from '../image/crop'
import { ResourceSink, ellipsePath, fillColor, mat, n, polygonPath, rotationAbout, strokeColor } from './contentOps'

/**
 * Writes elements into a page's content stream as vector drawing commands,
 * in page space (y down) under one `cm` with the page -> PDF user space
 * matrix. Geometry comes from the same functions the editor view uses
 * (text layout, shapes.ts), so the file shows what the screen showed.
 */

export interface DrawAssets {
  font(el: Pick<TextElement, 'fontFamily' | 'bold' | 'italic'>): PDFFont
  image(assetId: string): PDFImage | undefined
  /** The page's own image object, for an image lifted from the page and still unchanged. */
  original?(el: ImageElement): PDFRef | undefined
  layout(el: TextElement): TextLayout
}

/** Elements drawn into the page content (notes and text markup become annotations; redactions are applied later). */
export function isContentElement(el: EditorElement): boolean {
  if (el.type === 'note' || el.type === 'markup') return false
  if (el.type === 'shape' && el.role === 'redaction') return false
  return true
}

function withRotation(el: EditorElement, w: number, h: number, body: string): string {
  if (!el.rotation) return body
  return `q ${mat(rotationAbout(el.rotation, el.x + w / 2, el.y + h / 2))} cm\n${body}\nQ`
}

function textOps(el: TextElement, assets: DrawAssets, sink: ResourceSink): string {
  const layout = assets.layout(el)
  const out: string[] = []
  if (el.backgroundColor) out.push(`${fillColor(el.backgroundColor)} ${n(el.x)} ${n(el.y)} ${n(layout.width)} ${n(layout.height)} re f`)
  const visible = layout.lines.filter((l) => l.text.length > 0)
  if (visible.length) {
    const font = assets.font(el)
    const name = sink.font(font.ref)
    out.push(`BT /${name} ${n(el.fontSize)} Tf ${fillColor(el.color)}`)
    for (const line of visible) {
      out.push(`1 0 0 -1 ${n(el.x + line.x)} ${n(el.y + line.baseline)} Tm ${font.encodeText(line.text).toString()} Tj`)
    }
    out.push('ET')
    if (el.underline) {
      const m = faceMetrics(el.fontFamily, el.bold, el.italic)
      const thickness = m.underlineThickness * el.fontSize
      out.push(fillColor(el.color))
      for (const line of visible) {
        if (line.width <= 0) continue
        out.push(`${n(el.x + line.x)} ${n(el.y + line.baseline - m.underlinePosition * el.fontSize)} ${n(line.width)} ${n(thickness)} re f`)
      }
    }
  }
  return withRotation(el, layout.width, layout.height, out.join('\n'))
}

function imageOps(el: ImageElement, assets: DrawAssets, sink: ResourceSink): string {
  const ref = assets.original?.(el) ?? assets.image(el.assetId)?.ref
  if (!ref) return ''
  const name = sink.xobject(ref)
  // A cropped image: the full image, clipped to the visible box (as in the editor).
  const f = fullImageRect(el)
  const clip = isCropped(el) ? `${n(el.x)} ${n(el.y)} ${n(el.width)} ${n(el.height)} re W n ` : ''
  const body = `q ${clip}${n(f.width)} 0 0 ${n(-f.height)} ${n(f.x)} ${n(f.y + f.height)} cm /${name} Do Q`
  return withRotation(el, el.width, el.height, body)
}

function shapeOps(el: ShapeElement): string {
  const sw = el.strokeColor ? el.strokeWidth : 0
  const stroke = Boolean(el.strokeColor && sw > 0)
  const fill = Boolean(el.fillColor)
  if (!stroke && !fill) return ''
  const inset = sw / 2
  const w = Math.max(0, el.width - sw)
  const h = Math.max(0, el.height - sw)
  const out: string[] = []
  if (fill) out.push(fillColor(el.fillColor!))
  if (stroke) out.push(`${strokeColor(el.strokeColor!)} ${n(sw)} w 0 J 0 j 10 M`)
  out.push(
    el.shape === 'ellipse' ? ellipsePath(el.x + inset, el.y + inset, w, h) : `${n(el.x + inset)} ${n(el.y + inset)} ${n(w)} ${n(h)} re`,
  )
  out.push(fill && stroke ? 'B' : fill ? 'f' : 'S')
  return withRotation(el, el.width, el.height, out.join('\n'))
}

function lineOps(el: LineElement): string {
  const a = { x: el.x1, y: el.y1 }
  const b = { x: el.x2, y: el.y2 }
  const [s0, s1] = lineShaft(a, b, el.strokeWidth, el.arrowStart, el.arrowEnd)
  const out = [
    `${strokeColor(el.color)} ${fillColor(el.color)} ${n(el.strokeWidth)} w ${el.arrowStart || el.arrowEnd ? 0 : 1} J`,
    `${n(s0.x)} ${n(s0.y)} m ${n(s1.x)} ${n(s1.y)} l S`,
  ]
  if (el.arrowEnd) out.push(polygonPath(arrowHead(a, b, el.strokeWidth)), 'f')
  if (el.arrowStart) out.push(polygonPath(arrowHead(b, a, el.strokeWidth)), 'f')
  return out.join('\n')
}

/** The quadratic curve of `inkPath`, written as cubic Béziers in page space. */
export function inkOps(el: InkElement): string {
  const sx = el.naturalWidth ? el.width / el.naturalWidth : 1
  const sy = el.naturalHeight ? el.height / el.naturalHeight : 1
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i + 1 < el.points.length; i += 2) pts.push({ x: el.x + el.points[i] * sx, y: el.y + el.points[i + 1] * sy })
  if (!pts.length) return ''
  const path: string[] = [`${n(pts[0].x)} ${n(pts[0].y)} m`]
  if (pts.length === 1) path.push(`${n(pts[0].x + 0.01)} ${n(pts[0].y)} l`)
  else if (pts.length === 2) path.push(`${n(pts[1].x)} ${n(pts[1].y)} l`)
  else {
    let cur = pts[0]
    for (let i = 1; i < pts.length - 1; i++) {
      const c = pts[i]
      const end = { x: (c.x + pts[i + 1].x) / 2, y: (c.y + pts[i + 1].y) / 2 }
      const c1 = { x: cur.x + (2 / 3) * (c.x - cur.x), y: cur.y + (2 / 3) * (c.y - cur.y) }
      const c2 = { x: end.x + (2 / 3) * (c.x - end.x), y: end.y + (2 / 3) * (c.y - end.y) }
      path.push(`${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(end.x)} ${n(end.y)} c`)
      cur = end
    }
    const last = pts[pts.length - 1]
    path.push(`${n(last.x)} ${n(last.y)} l`)
  }
  const body = `${strokeColor(el.color)} ${n(el.strokeWidth)} w ${el.highlighter ? 2 : 1} J 1 j\n${path.join('\n')}\nS`
  return withRotation(el, el.width, el.height, body)
}

/** Drawing commands for one element in page space (no opacity handling). */
export function elementOps(el: EditorElement, assets: DrawAssets, sink: ResourceSink): string {
  switch (el.type) {
    case 'text':
      return textOps(el, assets, sink)
    case 'image':
      return imageOps(el, assets, sink)
    case 'shape':
      return shapeOps(el)
    case 'line':
      return lineOps(el)
    case 'ink':
      return inkOps(el)
    default:
      return ''
  }
}

/** Appends a content stream to the page; the original content is wrapped in q/Q so its graphics state cannot leak into ours. */
export function appendContent(context: PDFContext, leaf: PDFPageLeaf, ops: string) {
  const contents = leaf.get(PDFName.of('Contents'))
  let list: (PDFRef | ReturnType<PDFContext['obj']>)[] = []
  const resolved = contents instanceof PDFRef ? context.lookup(contents) : contents
  if (resolved instanceof PDFArray) list = resolved.asArray() as PDFRef[]
  else if (contents) list = [contents as PDFRef]
  if (!list.length) {
    leaf.set(PDFName.of('Contents'), context.register(context.flateStream(ops)))
    return
  }
  const open = context.register(context.flateStream('q\n'))
  const close = context.register(context.flateStream(`Q\n${ops}`))
  leaf.set(PDFName.of('Contents'), context.obj([open, ...list, close]))
}

/** Writes all content elements of one page. `pageToPdf` maps the source page's space to PDF user space. */
export function writePageElements(
  context: PDFContext,
  leaf: PDFPageLeaf,
  elements: EditorElement[],
  pageToPdf: Matrix,
  pageSize: { width: number; height: number },
  assets: DrawAssets,
) {
  const drawn = elements.filter(isContentElement)
  if (!drawn.length) return
  const sink = new ResourceSink(
    context,
    () => leaf.lookup(PDFName.of('Resources')) as PDFDict | undefined,
    (d) => leaf.set(PDFName.of('Resources'), d),
  )
  const out = [`q ${mat(pageToPdf)} cm`]
  for (const el of drawn) {
    const blend = el.type === 'ink' && el.highlighter ? 'Multiply' : 'Normal'
    if (el.opacity < 1) {
      // A transparency group fades the element as a whole, like CSS opacity on screen.
      let formResources: PDFDict | undefined
      const formSink = new ResourceSink(context, () => undefined, (d) => (formResources = d))
      const body = elementOps(el, assets, formSink)
      if (!body) continue
      const form = context.flateStream(body, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, pageSize.width, pageSize.height],
        Group: { S: 'Transparency', CS: 'DeviceRGB' },
        Resources: formResources ?? {},
      })
      const name = sink.xobject(context.register(form))
      out.push(`q /${sink.gs(Math.max(0, el.opacity), blend)} gs /${name} Do Q`)
    } else {
      const body = elementOps(el, assets, sink)
      if (!body) continue
      out.push(blend === 'Normal' ? `q\n${body}\nQ` : `q /${sink.gs(1, blend)} gs\n${body}\nQ`)
    }
  }
  out.push('Q')
  appendContent(context, leaf, out.join('\n'))
}

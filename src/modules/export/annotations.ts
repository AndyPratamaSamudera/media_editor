import { PDFArray, PDFHexString, PDFName, PDFString, type PDFContext, type PDFPageLeaf, type PDFRef } from 'pdf-lib'
type Literal = Parameters<PDFContext['obj']>[0] & Record<string, unknown>
import type { MarkupElement, NoteElement, Rect } from '../../types/elements'
import { applyToPoint, type Matrix, type Point } from '../pdf-renderer/coordinates'
import { markupLine } from '../pdf-editor/shapes'
import { fillColor, hexToRgb, mat, n, roundedRectPath, strokeColor } from './contentOps'

/**
 * Sticky notes and text markup are written as real PDF annotations, so other
 * viewers list them as comments (and can edit or delete them). Each carries
 * an appearance stream drawn with the same geometry as the editor, so it
 * looks the same everywhere.
 */

/** User-space bounding box [x0, y0, x1, y1] of page-space points. */
function userBounds(m: Matrix, points: Point[], pad = 0): [number, number, number, number] {
  const u = points.map((p) => applyToPoint(m, p))
  return [
    Math.min(...u.map((p) => p.x)) - pad,
    Math.min(...u.map((p) => p.y)) - pad,
    Math.max(...u.map((p) => p.x)) + pad,
    Math.max(...u.map((p) => p.y)) + pad,
  ]
}

const corners = (r: Rect): Point[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x, y: r.y + r.height },
  { x: r.x + r.width, y: r.y + r.height },
]

export function pdfDate(d = new Date()): string {
  const p = (v: number) => String(v).padStart(2, '0')
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
}

function appearance(context: PDFContext, rect: number[], ops: string, resources: Literal = {}): PDFRef {
  return context.register(context.flateStream(ops, { Type: 'XObject', Subtype: 'Form', BBox: rect, Resources: resources }))
}

function addAnnot(context: PDFContext, leaf: PDFPageLeaf, pageRef: PDFRef, dict: Literal): PDFRef {
  const ref = context.register(context.obj({ Type: 'Annot', P: pageRef, F: 4, M: PDFString.of(pdfDate()), ...dict }))
  const existing = leaf.lookup(PDFName.of('Annots'))
  // Always a new array: the original may be shared with a duplicated page.
  const list = existing instanceof PDFArray ? existing.asArray() : []
  leaf.set(PDFName.of('Annots'), context.obj([...list, ref]))
  return ref
}

export function writeMarkup(context: PDFContext, leaf: PDFPageLeaf, pageRef: PDFRef, el: MarkupElement, toPdf: Matrix) {
  if (!el.rects.length) return
  const rect = userBounds(toPdf, el.rects.flatMap(corners), 1)
  // QuadPoints per line: upper-left, upper-right, lower-left, lower-right in text direction (Acrobat order).
  const quads = el.rects.flatMap((r) => corners(r).flatMap((p) => {
    const u = applyToPoint(toPdf, p)
    return [u.x, u.y]
  }))
  const shapes = el.rects
    .map((r) => {
      if (el.kind === 'highlight') return `${n(r.x)} ${n(r.y)} ${n(r.width)} ${n(r.height)} re`
      const line = markupLine(r, el.kind)
      return `${n(r.x)} ${n(line.centre - line.thickness / 2)} ${n(r.width)} ${n(line.thickness)} re`
    })
    .join('\n')
  const highlight = el.kind === 'highlight'
  const ops = `q /GS0 gs ${mat(toPdf)} cm ${fillColor(el.color)}\n${shapes}\nf\nQ`
  const gs = context.obj({ Type: 'ExtGState', ca: el.opacity, CA: el.opacity, BM: highlight ? 'Multiply' : 'Normal' })
  addAnnot(context, leaf, pageRef, {
    Subtype: { highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut' }[el.kind],
    Rect: rect,
    QuadPoints: quads,
    C: hexToRgb(el.color),
    CA: el.opacity,
    AP: { N: appearance(context, rect, ops, { ExtGState: { GS0: gs } }) },
  })
}

export function writeNote(context: PDFContext, leaf: PDFPageLeaf, pageRef: PDFRef, el: NoteElement, toPdf: Matrix) {
  const box = { x: el.x, y: el.y, width: el.width, height: el.height }
  const rect = userBounds(toPdf, corners(box))
  // Note icon: coloured square with three text lines, as in the editor.
  const w = el.width
  const h = el.height
  const lines = [0.32, 0.5, 0.68]
    .map((f, i) => `${n(el.x + w * 0.24)} ${n(el.y + h * f)} m ${n(el.x + w * (i === 2 ? 0.58 : 0.76))} ${n(el.y + h * f)} l`)
    .join('\n')
  const ops = [
    `q ${mat(toPdf)} cm`,
    `/GS0 gs ${fillColor(el.color)}`,
    roundedRectPath(el.x, el.y, w, h, 3),
    'f',
    `${strokeColor('#4b4b4b')} ${n(Math.max(0.8, w / 18))} w 1 J`,
    lines,
    'S',
    'Q',
  ].join('\n')
  addAnnot(context, leaf, pageRef, {
    Subtype: 'Text',
    Rect: rect,
    Contents: PDFHexString.fromText(el.text),
    Name: 'Comment',
    Open: false,
    C: hexToRgb(el.color),
    CA: el.opacity,
    AP: { N: appearance(context, rect, ops, { ExtGState: { GS0: context.obj({ Type: 'ExtGState', ca: el.opacity, CA: el.opacity }) } }) },
  })
}

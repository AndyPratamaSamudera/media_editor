import { PDFDict, PDFName, PDFRef, type PDFContext, type PDFObject } from 'pdf-lib'
import type { Matrix, Point } from '../pdf-renderer/coordinates'

/** Small helpers for writing PDF content-stream operators as text. */

export const n = (v: number) => {
  if (!Number.isFinite(v)) return '0'
  const r = Math.round(v * 10000) / 10000
  return Object.is(r, -0) ? '0' : String(r)
}

export const mat = (m: Matrix) => m.map(n).join(' ')

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [0, 0, 0]
  const v = parseInt(m[1], 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

export const fillColor = (hex: string) => `${hexToRgb(hex).map(n).join(' ')} rg`
export const strokeColor = (hex: string) => `${hexToRgb(hex).map(n).join(' ')} RG`

/** Rotation by `deg` (clockwise on screen, y down) about (cx, cy). */
export function rotationAbout(deg: number, cx: number, cy: number): Matrix {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]
}

/** Path of an ellipse inscribed in the rectangle, as four Bézier arcs. */
export function ellipsePath(x: number, y: number, w: number, h: number): string {
  const k = 0.5522847498
  const rx = w / 2
  const ry = h / 2
  const cx = x + rx
  const cy = y + ry
  const ox = rx * k
  const oy = ry * k
  return [
    `${n(cx + rx)} ${n(cy)} m`,
    `${n(cx + rx)} ${n(cy + oy)} ${n(cx + ox)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} c`,
    `${n(cx - ox)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + oy)} ${n(cx - rx)} ${n(cy)} c`,
    `${n(cx - rx)} ${n(cy - oy)} ${n(cx - ox)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} c`,
    `${n(cx + ox)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - oy)} ${n(cx + rx)} ${n(cy)} c`,
    'h',
  ].join('\n')
}

export function polygonPath(points: Point[]): string {
  return points.map((p, i) => `${n(p.x)} ${n(p.y)} ${i ? 'l' : 'm'}`).join('\n') + '\nh'
}

/** Rounded rectangle path (radius clamped to the box). */
export function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  const k = 0.5522847498 * r
  return [
    `${n(x + r)} ${n(y)} m`,
    `${n(x + w - r)} ${n(y)} l`,
    `${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c`,
    `${n(x + w)} ${n(y + h - r)} l`,
    `${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c`,
    `${n(x + r)} ${n(y + h)} l`,
    `${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c`,
    `${n(x)} ${n(y + r)} l`,
    `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c`,
    'h',
  ].join('\n')
}

type Category = 'Font' | 'XObject' | 'ExtGState'
const PREFIX: Record<Category, string> = { Font: 'OLF', XObject: 'OLX', ExtGState: 'OLG' }

/**
 * Resource names for one resource dictionary. The dictionary (and each
 * category sub-dictionary) is copied before the first addition, so resources
 * shared with other pages are never modified.
 */
export class ResourceSink {
  private own: PDFDict | null = null
  private names = new Map<string, string>()
  private readonly context: PDFContext
  private readonly getDict: () => PDFDict | undefined
  private readonly setDict: (dict: PDFDict) => void

  constructor(context: PDFContext, getDict: () => PDFDict | undefined, setDict: (dict: PDFDict) => void) {
    this.context = context
    this.getDict = getDict
    this.setDict = setDict
  }

  private dict(): PDFDict {
    if (!this.own) {
      const copy = this.context.obj({}) as PDFDict
      const original = this.getDict()
      if (original) for (const [k, v] of original.entries()) copy.set(k, v)
      this.own = copy
      this.setDict(copy)
    }
    return this.own
  }

  private add(category: Category, key: string, value: PDFObject): string {
    const cached = this.names.get(`${category}:${key}`)
    if (cached) return cached
    const dict = this.dict()
    const existing = dict.lookup(PDFName.of(category))
    const sub = this.context.obj({}) as PDFDict
    if (existing instanceof PDFDict) for (const [k, v] of existing.entries()) sub.set(k, v)
    let i = 1
    while (sub.get(PDFName.of(`${PREFIX[category]}${i}`)) !== undefined) i++
    const name = `${PREFIX[category]}${i}`
    sub.set(PDFName.of(name), value)
    dict.set(PDFName.of(category), sub)
    this.names.set(`${category}:${key}`, name)
    return name
  }

  font(ref: PDFRef) {
    return this.add('Font', ref.toString(), ref)
  }

  xobject(ref: PDFRef) {
    return this.add('XObject', ref.toString(), ref)
  }

  /** Graphics state with fill/stroke alpha and blend mode. */
  gs(opacity: number, blend: 'Normal' | 'Multiply' = 'Normal') {
    const key = `${n(opacity)}:${blend}`
    const cached = this.names.get(`ExtGState:${key}`)
    if (cached) return cached
    const ref = this.context.register(
      this.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity, BM: blend }),
    )
    return this.add('ExtGState', key, ref)
  }
}

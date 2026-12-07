import { PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFContext, type PDFPageLeaf } from 'pdf-lib'
import { findDraws, parseContent, removeDraws, type Operation, type XObjectDraw } from './contentStream'
import type { Matrix } from '../pdf-renderer/coordinates'

/**
 * pdf-lib side of reading and changing a page's own drawing commands. Used by
 * the editor (which images can be taken out of a page, and a copy of the page
 * without them for display) and by the export (cut them out of the file).
 * Only the page's own content is considered: images drawn inside form
 * XObjects or as inline images are left alone.
 */

const N = PDFName.of

export interface ImageDraw extends XObjectDraw {
  ref: PDFRef | undefined
  pixelWidth: number
  pixelHeight: number
  /** Stencil masks take their colour from the page; they cannot be moved on their own. */
  isMask: boolean
}

export interface PageContent {
  bytes: Uint8Array
  ops: Operation[]
  images: ImageDraw[]
}

function streamBytes(context: PDFContext, obj: unknown): Uint8Array {
  const s = obj instanceof PDFRef ? context.lookup(obj) : obj
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode()
  if (s instanceof PDFStream) return s.getContents()
  return new Uint8Array()
}

/** The page's content streams, decoded and joined (as a viewer reads them). */
export function readContent(context: PDFContext, leaf: PDFPageLeaf): Uint8Array {
  const contents = leaf.get(N('Contents'))
  const resolved = contents instanceof PDFRef ? context.lookup(contents) : contents
  const parts = resolved instanceof PDFArray ? resolved.asArray().map((r) => streamBytes(context, r)) : [streamBytes(context, contents)]
  const total = parts.reduce((n, p) => n + p.length + 1, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
    out[at++] = 0x0a
  }
  return out
}

function xobjects(leaf: PDFPageLeaf): PDFDict | undefined {
  const resources = leaf.Resources()
  const x = resources?.lookup(N('XObject'))
  return x instanceof PDFDict ? x : undefined
}

export function pageContent(context: PDFContext, leaf: PDFPageLeaf): PageContent {
  const bytes = readContent(context, leaf)
  const ops = parseContent(bytes)
  const dict = xobjects(leaf)
  const images: ImageDraw[] = []
  for (const d of findDraws(ops)) {
    const raw = dict?.get(N(d.name))
    const ref = raw instanceof PDFRef ? raw : undefined
    const obj = raw instanceof PDFRef ? context.lookup(raw) : raw
    if (!(obj instanceof PDFStream) || obj.dict.get(N('Subtype')) !== N('Image')) continue
    const num = (k: string) => {
      const v = obj.dict.lookup(N(k))
      return v instanceof PDFNumber ? v.asNumber() : 0
    }
    const mask = obj.dict.lookup(N('ImageMask'))
    images.push({ ...d, ref, pixelWidth: num('Width'), pixelHeight: num('Height'), isMask: mask instanceof PDFBool && mask.asBoolean() })
  }
  return { bytes, ops, images }
}

/**
 * Cuts the given draws out of the page and writes its content as one new
 * stream (the old streams may be shared with other pages, so they are not
 * changed). Returns the image object of each removed draw.
 */
export function cutDraws(context: PDFContext, leaf: PDFPageLeaf, drawIndices: number[]): Map<number, PDFRef> {
  const refs = new Map<number, PDFRef>()
  if (!drawIndices.length) return refs
  const { bytes, ops, images } = pageContent(context, leaf)
  const wanted = new Set(drawIndices)
  for (const img of images) if (wanted.has(img.drawIndex) && img.ref) refs.set(img.drawIndex, img.ref)
  const next = removeDraws(bytes, ops, [...wanted].filter((i) => refs.has(i)))
  leaf.set(N('Contents'), context.register(context.flateStream(next)))
  return refs
}

/** The unit square of a draw in page space, as an unrotated box turned about its centre. Null if skewed or mirrored. */
export function drawBox(ctm: Matrix, pdfToPage: Matrix) {
  const P = (x: number, y: number) => {
    const ux = ctm[0] * x + ctm[2] * y + ctm[4]
    const uy = ctm[1] * x + ctm[3] * y + ctm[5]
    return { x: pdfToPage[0] * ux + pdfToPage[2] * uy + pdfToPage[4], y: pdfToPage[1] * ux + pdfToPage[3] * uy + pdfToPage[5] }
  }
  // Image space: (0, 1) is the top-left of the picture.
  const tl = P(0, 1)
  const tr = P(1, 1)
  const bl = P(0, 0)
  const u = { x: tr.x - tl.x, y: tr.y - tl.y }
  const v = { x: bl.x - tl.x, y: bl.y - tl.y }
  const width = Math.hypot(u.x, u.y)
  const height = Math.hypot(v.x, v.y)
  if (width < 0.5 || height < 0.5) return null
  if (Math.abs(u.x * v.x + u.y * v.y) > 1e-3 * width * height) return null // skewed
  if (u.x * v.y - u.y * v.x <= 0) return null // mirrored
  const cx = tl.x + (u.x + v.x) / 2
  const cy = tl.y + (u.y + v.y) / 2
  const rotation = Math.round(((Math.atan2(u.y, u.x) * 180) / Math.PI) * 1e4) / 1e4
  return { x: cx - width / 2, y: cy - height / 2, width, height, rotation: rotation === 0 ? 0 : rotation }
}

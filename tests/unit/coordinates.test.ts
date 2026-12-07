import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  applyToPoint,
  clientToPage,
  displaySize,
  invert,
  multiply,
  pageToPdfMatrix,
  pdfToPageMatrix,
  type Matrix,
} from '../../src/modules/pdf-renderer/coordinates'

const closeTo = (m: readonly number[], n: readonly number[]) =>
  m.forEach((v, i) => expect(v).toBeCloseTo(n[i], 6))

interface Variant {
  name: string
  media: [number, number]
  crop?: [number, number, number, number] // x, y, w, h
  rotation: number
}

const VARIANTS: Variant[] = [
  { name: 'A4 portrait', media: [595.28, 841.89], rotation: 0 },
  { name: 'Letter landscape via /Rotate 90', media: [612, 792], rotation: 90 },
  { name: 'rotated 180', media: [612, 792], rotation: 180 },
  { name: 'rotated 270', media: [612, 792], rotation: 270 },
  { name: 'offset crop box', media: [600, 800], crop: [50, 70, 400, 500], rotation: 0 },
  { name: 'offset crop box + 90', media: [600, 800], crop: [50, 70, 400, 500], rotation: 90 },
  { name: 'offset crop box + 270', media: [600, 800], crop: [30, 10, 500, 300], rotation: 270 },
  { name: 'wide landscape page', media: [1190, 842], rotation: 0 },
]

async function buildPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const v of VARIANTS) {
    const page = doc.addPage(v.media)
    if (v.crop) page.setCropBox(...v.crop)
    page.setRotation(degrees(v.rotation))
  }
  return doc.save()
}

describe('matrix helpers', () => {
  it('inverts and multiplies', () => {
    const m: Matrix = [2, 0.5, -1, 3, 10, -4]
    closeTo(multiply(m, invert(m)), [1, 0, 0, 1, 0, 0])
    const p = { x: 7, y: -3 }
    const q = applyToPoint(invert(m), applyToPoint(m, p))
    expect(q.x).toBeCloseTo(7)
    expect(q.y).toBeCloseTo(-3)
  })

  it('maps client coordinates to page space independent of zoom', () => {
    const rect = { left: 100, top: 50 }
    for (const scale of [0.5, 1, 4 / 3, 3]) {
      const p = clientToPage(100 + 72 * scale, 50 + 144 * scale, rect, scale)
      expect(p.x).toBeCloseTo(72)
      expect(p.y).toBeCloseTo(144)
    }
  })
})

describe('page space matches pdf.js and pdf-lib', async () => {
  const bytes = await buildPdf()
  const pdfjsDoc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  const libDoc = await PDFDocument.load(bytes)

  VARIANTS.forEach((v, i) => {
    it(v.name, async () => {
      const page = await pdfjsDoc.getPage(i + 1)
      const viewport = page.getViewport({ scale: 1 })

      // 1. Our matrix equals pdf.js' viewport transform (what the user sees).
      closeTo(pdfToPageMatrix(page.view, page.rotate), viewport.transform)
      const size = displaySize(page.view, page.rotate)
      expect(size.width).toBeCloseTo(viewport.width)
      expect(size.height).toBeCloseTo(viewport.height)

      // 2. pdf-lib (the export engine) reports the same box and rotation, so it
      //    derives the identical matrix without pdf.js.
      const libPage = libDoc.getPage(i)
      const crop = libPage.getCropBox()
      const libView = [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]
      closeTo(pdfToPageMatrix(libView, libPage.getRotation().angle), viewport.transform)

      // 3. The displayed top-left corner maps to the correct PDF corner, and
      //    every displayed corner lands on a corner of the crop box.
      const toPdf = pageToPdfMatrix(page.view, page.rotate)
      const [x0, y0, x1, y1] = page.view
      const expectedTopLeft = { 0: [x0, y1], 90: [x0, y0], 180: [x1, y0], 270: [x1, y1] }[page.rotate]!
      const tl = applyToPoint(toPdf, { x: 0, y: 0 })
      expect(tl.x).toBeCloseTo(expectedTopLeft[0])
      expect(tl.y).toBeCloseTo(expectedTopLeft[1])
      for (const corner of [
        { x: size.width, y: 0 },
        { x: 0, y: size.height },
        { x: size.width, y: size.height },
      ]) {
        const p = applyToPoint(toPdf, corner)
        expect([x0, x1].some((x) => Math.abs(x - p.x) < 1e-6)).toBe(true)
        expect([y0, y1].some((y) => Math.abs(y - p.y) < 1e-6)).toBe(true)
      }

      // 4. Round trip.
      const pt = { x: size.width * 0.3, y: size.height * 0.8 }
      const back = applyToPoint(viewport.transform as unknown as Matrix, applyToPoint(toPdf, pt))
      expect(back.x).toBeCloseTo(pt.x)
      expect(back.y).toBeCloseTo(pt.y)
    })
  })
})

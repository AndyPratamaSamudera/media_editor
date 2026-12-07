import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFStream, degrees } from 'pdf-lib'
import { findDraws, parseContent, removeDraws } from '../../src/modules/pdf-content/contentStream'
import { drawBox, pageContent } from '../../src/modules/pdf-content/pageContent'
import { buildPdf, type ExportPage } from '../../src/modules/export/buildPdf'
import { pdfToPageMatrix } from '../../src/modules/pdf-renderer/coordinates'
import type { EditorElement, ImageElement } from '../../src/types/elements'

const enc = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'))
const dec = (b: Uint8Array) => Buffer.from(b).toString('latin1')

describe('content stream reader', () => {
  const content = [
    '% a comment with /Fake Do inside',
    'q 1 0 0 1 10 20 cm',
    'BT /F1 12 Tf (text \\) Do \\( inside (nested) ) Tj <48656c6c6f> Tj ET',
    '/P <</MCID 3 /Alt (a ] b) >> BDC',
    'q 100 0 0 50 0 0 cm /Im0 Do Q',
    'EMC',
    'BI /W 2 /H 1 /BPC 8 /CS /G ID \x01EI Do\xff EI',
    '[ (x) 3 ] 0 d',
    '/Im#201 Do',
    'Q',
    'q 2 0 0 2 0 0 cm 30 0 0 40 5 6 cm /Im0 Do Q',
  ].join('\n')

  it('finds draws with their transformation, ignoring strings, comments, dictionaries and inline images', () => {
    const ops = parseContent(enc(content))
    expect(ops.map((o) => o.op)).toEqual(['q', 'cm', 'BT', 'Tf', 'Tj', 'Tj', 'ET', 'BDC', 'q', 'cm', 'Do', 'Q', 'EMC', 'BI', 'd', 'Do', 'Q', 'q', 'cm', 'cm', 'Do', 'Q'])
    const draws = findDraws(ops)
    expect(draws.map((d) => d.name)).toEqual(['Im0', 'Im 1', 'Im0'])
    expect(draws[0].ctm).toEqual([100, 0, 0, 50, 10, 20])
    expect(draws[1].ctm).toEqual([1, 0, 0, 1, 10, 20])
    expect(draws[2].ctm).toEqual([60, 0, 0, 80, 10, 12])
  })

  it('cuts chosen draws and keeps every other byte', () => {
    const bytes = enc(content)
    const out = dec(removeDraws(bytes, parseContent(bytes), [0, 2]))
    // Each cut draw (operand + operator) becomes one space.
    let expected = content.replace('/Im0 Do', ' ')
    const last = expected.lastIndexOf('/Im0 Do')
    expected = expected.slice(0, last) + ' ' + expected.slice(last + '/Im0 Do'.length)
    expect(out).toBe(expected)
    expect(findDraws(parseContent(enc(out))).map((d) => d.name)).toEqual(['Im 1'])
  })

  it('turns an image draw into an editor box (page space, y down), rejecting mirrored ones', () => {
    const toPage = pdfToPageMatrix([0, 0, 400, 300], 0)
    expect(drawBox([120, 0, 0, 45, 50, 200], toPage)).toEqual({ x: 50, y: 55, width: 120, height: 45, rotation: 0 })
    // Turned 90° counter-clockwise in PDF space (y up) = −90° on screen.
    const b = drawBox([0, 120, -45, 0, 100, 100], toPage)!
    expect(b.rotation).toBe(-90)
    expect(b.width).toBeCloseTo(120, 9)
    expect(b.height).toBeCloseTo(45, 9)
    expect(drawBox([-120, 0, 0, 45, 170, 200], toPage)).toBeNull()
  })
})

describe('moving images of the original page', () => {
  it('exports a lifted image at its new place, reusing the original image object, and removes it from the old place', async () => {
    const src = await PDFDocument.create()
    const page = src.addPage([400, 300])
    const png = await src.embedPng(readFileSync('tests/fixtures/signature.png'))
    page.drawImage(png, { x: 50, y: 200, width: 120, height: 45 })
    page.drawImage(png, { x: 200, y: 40, width: 100, height: 40, rotate: degrees(30) })
    page.drawText('Keep me', { x: 50, y: 120, size: 14 })
    const bytes = await src.save()

    const loaded = await PDFDocument.load(bytes)
    const before = pageContent(loaded.context, loaded.getPage(0).node)
    expect(before.images.map((i) => [i.drawIndex, i.pixelWidth, i.isMask])).toEqual([
      [0, 240, false],
      [1, 240, false],
    ])
    const toPage = pdfToPageMatrix([0, 0, 400, 300], 0)
    const second = drawBox(before.images[1].ctm, toPage)!
    expect(second.rotation).toBeCloseTo(-30, 6)

    const exportPage: ExportPage = {
      ref: { id: 'p', docId: 'main', sourceIndex: 0, rotation: 0, lifted: [0] },
      view: [0, 0, 400, 300],
      sourceRotation: 0,
      baseWidth: 400,
      baseHeight: 300,
    }
    const moved: ImageElement = {
      id: 'm',
      type: 'image',
      role: 'image',
      pageId: 'p',
      assetId: 'lifted-asset',
      origin: { drawIndex: 0, assetId: 'lifted-asset' },
      keepAspectRatio: true,
      x: 220,
      y: 180,
      width: 120,
      height: 45,
      rotation: 0,
      opacity: 1,
    }
    let loadedAssets = 0
    const { bytes: out } = await buildPdf({
      sources: [{ id: 'main', name: 'src.pdf', bytes }],
      pages: [exportPage],
      elements: [moved as EditorElement],
      layout: () => {
        throw new Error('no text')
      },
      loadFont: async () => new Uint8Array(),
      loadImage: async () => {
        loadedAssets++
        return { bytes: new Uint8Array(readFileSync('tests/fixtures/signature.png')), mime: 'image/png' }
      },
      renderRedacted: async () => [],
      producer: 'Test',
    })
    expect(loadedAssets).toBe(0) // the original image object is drawn, not a re-encoded copy

    const result = await PDFDocument.load(out)
    const leaf = result.getPage(0).node
    const { images } = pageContent(result.context, leaf)
    const boxes = images.map((i) => drawBox(i.ctm, toPage))
    // The page's own content now draws only the second image, where it was.
    expect(boxes[0]!.x).toBeCloseTo(second.x, 6)
    expect(boxes.some((b) => b && Math.abs(b.x - 50) < 0.01 && Math.abs(b.y - 55) < 0.01)).toBe(false)
    // No image objects added: the same ones as in the original (picture + its transparency mask).
    const imageStreams = (d: PDFDocument) =>
      [...d.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')).length
    expect(imageStreams(result)).toBe(imageStreams(loaded))
    // The moved copy is drawn by the added content at the element's place (checked through pdf.js below).
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const doc = await pdfjs.getDocument({ data: out.slice(), isEvalSupported: false, verbosity: 0 }).promise
    const ops = await (await doc.getPage(1)).getOperatorList()
    const stack: number[][] = []
    let m = [1, 0, 0, 1, 0, 0]
    const placed: number[][] = []
    ops.fnArray.forEach((fn, k) => {
      if (fn === pdfjs.OPS.save) stack.push(m)
      else if (fn === pdfjs.OPS.restore) m = stack.pop()!
      else if (fn === pdfjs.OPS.transform) m = pdfjs.Util.transform(m, ops.argsArray[k])
      else if (fn === pdfjs.OPS.paintImageXObject) placed.push(m)
    })
    await doc.destroy()
    expect(placed).toHaveLength(2)
    const movedDraw = placed.find((t) => Math.abs(t[4] - 220) < 0.01)
    // Bottom-left in PDF space: x = 220, y = 300 − (180 + 45) = 75; size 120 × 45.
    expect(movedDraw).toBeDefined()
    expect(movedDraw![5]).toBeCloseTo(75, 6)
    expect(movedDraw![0]).toBeCloseTo(120, 6)
    expect(movedDraw![3]).toBeCloseTo(45, 6)
  })
})

// Export matrices: every bundled font and style, and unusual page geometries.
// Each case is exported with the real engine and read back with pdf.js.
import { describe, expect, it, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, degrees } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buildPdf, type ExportInput, type ExportPage } from '../../src/modules/export/buildPdf'
import { layoutText } from '../../src/modules/text-editor/textLayout'
import { FACE_METRICS, FONT_FAMILIES, faceMetrics, type FaceStyle } from '../../src/modules/fonts/fontCatalog'
import { TEXT_DEFAULTS } from '../../src/modules/pdf-editor/elementFactory'
import type { EditorElement, FontFamilyId, ImageElement, TextElement } from '../../src/types/elements'
import { applyToPoint, displaySize } from '../../src/modules/pdf-renderer/coordinates'
import type { QuarterTurn } from '../../src/modules/pdf-renderer/pageRotation'

const FONTS = 'public/fonts'
const measurers = new Map<string, (s: string) => number>()
beforeAll(async () => {
  const d = await PDFDocument.create()
  d.registerFontkit(fontkit)
  for (const styles of Object.values(FACE_METRICS)) {
    for (const m of Object.values(styles)) {
      const f = await d.embedFont(readFileSync(join(FONTS, m.file)), { subset: true })
      measurers.set(m.file, (s) => f.widthOfTextAtSize(s, 1))
    }
  }
})

const layout = (el: TextElement) => {
  const m = faceMetrics(el.fontFamily, el.bold, el.italic)
  return layoutText(
    { text: el.text, fontSize: el.fontSize, lineHeight: el.lineHeight, maxWidth: el.autoWidth ? null : el.width, align: el.align, ascent: m.ascent, descent: m.descent },
    measurers.get(m.file)!,
  )
}

const text = (id: string, pageId: string, t: string, x: number, y: number, extra: Partial<TextElement> = {}): TextElement => ({
  ...TEXT_DEFAULTS,
  id,
  pageId,
  text: t,
  x,
  y,
  width: 0,
  height: 0,
  ...extra,
})

async function pagesOf(bytes: Uint8Array, docId: string) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise
  const out = []
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    const view = p.view.slice()
    const rotation = (((p.rotate % 360) + 360) % 360) as QuarterTurn
    out.push({ docId, index: i - 1, view, rotation, ...displaySize(view, rotation) })
  }
  await doc.destroy()
  return out
}

interface Item {
  str: string
  x: number
  y: number
  width: number
  /** Text direction on the displayed page (1, 0 = left to right). */
  dir: [number, number]
  font: string
}

async function readBack(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0, standardFontDataUrl: undefined }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    const items: Item[] = (tc.items as { str: string; transform: number[]; width: number; fontName: string }[]).map((it) => {
      const p = applyToPoint(vp.transform as never, { x: it.transform[4], y: it.transform[5] })
      const q = applyToPoint(vp.transform as never, { x: it.transform[4] + it.transform[0], y: it.transform[5] + it.transform[1] })
      const len = Math.hypot(q.x - p.x, q.y - p.y)
      return { str: it.str, x: p.x, y: p.y, width: it.width, dir: [(q.x - p.x) / len, (q.y - p.y) / len], font: tc.styles[it.fontName]?.fontFamily ?? '' }
    })
    pages.push({ width: vp.width, height: vp.height, rotate: page.rotate, items })
  }
  await doc.destroy()
  return pages
}

/**
 * The text on one baseline, joined in reading order. pdf.js splits some runs
 * (monospaced text, for example) into one item per word.
 */
function lineAt(items: Item[], y: number): Item {
  const on = items.filter((i) => Math.abs(i.y - y) < 0.5 && (i.str || i.width)).sort((a, b) => a.x - b.x)
  if (!on.length) return { str: '', x: NaN, y, width: 0, dir: [NaN, NaN], font: '' }
  const last = on[on.length - 1]
  return { ...on[0], str: on.map((i) => i.str).join(''), width: last.x + last.width - on[0].x }
}

/** /BaseFont names of the embedded fonts (pdf-lib marks subsets with a numeric suffix: LiberationSans-Bold-1234). */
async function baseFonts(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes)
  const names: string[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Font') && obj.get(PDFName.of('Subtype')) === PDFName.of('Type0')) {
      names.push(obj.lookup(PDFName.of('BaseFont'), PDFName).decodeText())
    }
  }
  return names
}

function input(bytes: Uint8Array, pages: ExportPage[], elements: EditorElement[]): ExportInput {
  return {
    sources: [{ id: 'main', name: 'src.pdf', bytes }],
    pages,
    elements,
    layout,
    loadFont: async (file) => new Uint8Array(readFileSync(join(FONTS, file))),
    loadImage: async () => ({ bytes: new Uint8Array(readFileSync('tests/fixtures/signature.png')), mime: 'image/png' }),
    renderRedacted: async () => [],
    producer: 'Test',
  }
}

const exportPage = (src: Awaited<ReturnType<typeof pagesOf>>[number], id: string, rotation: QuarterTurn = 0): ExportPage => ({
  ref: { id, docId: src.docId, sourceIndex: src.index, rotation },
  view: src.view,
  sourceRotation: src.rotation,
  baseWidth: src.width,
  baseHeight: src.height,
})

/** Baseline start of a text element's first line on the displayed page. */
function expectedBaseline(el: TextElement, page: ExportPage) {
  const lay = layout(el)
  const s = { x: el.x + lay.lines[0].x, y: el.y + lay.lines[0].baseline }
  const W = page.baseWidth
  const H = page.baseHeight
  switch (page.ref.rotation) {
    case 90:
      return { x: H - s.y, y: s.x }
    case 180:
      return { x: W - s.x, y: H - s.y }
    case 270:
      return { x: s.y, y: W - s.x }
    default:
      return s
  }
}

describe('font matrix', () => {
  const STYLES: [FaceStyle, boolean, boolean][] = [
    ['Regular', false, false],
    ['Bold', true, false],
    ['Italic', false, true],
    ['BoldItalic', true, true],
  ]
  // Latin with diacritics, digits, punctuation and symbols the bundled fonts all cover.
  const SAMPLE = 'Ag 0123 äöüß éñç – “€” ½'

  it('exports every family and style with its own embedded font, at the edited position and width', async () => {
    const src = await PDFDocument.create()
    src.addPage([595.28, 841.89])
    const bytes = await src.save()
    const [p] = await pagesOf(bytes, 'main')
    const page = exportPage(p, 'p')
    const elements: TextElement[] = []
    FONT_FAMILIES.forEach((f, i) =>
      STYLES.forEach(([style, bold, italic], j) => {
        elements.push(text(`${f.id}-${style}`, 'p', `${f.id} ${style} ${SAMPLE}`, 30, 30 + (i * 4 + j) * 32, { fontFamily: f.id as FontFamilyId, bold, italic, fontSize: 14 }))
      }),
    )
    const { bytes: out, report } = await buildPdf(input(bytes, [page], elements))
    expect(report.missingCharacters).toEqual([])
    const [read] = await readBack(out)

    // One embedded subset per distinct font file (Arial and Helvetica share Liberation Sans).
    const files = new Set(elements.map((e) => faceMetrics(e.fontFamily, e.bold, e.italic).file))
    const fonts = await baseFonts(out)
    expect(new Set(fonts).size).toBe(files.size)
    for (const file of files) {
      const name = file.replace(/\.ttf$/, '').replace('-Regular', '')
      expect(fonts.some((f) => f.replace(/-\d+$/, '').replace('-Regular', '') === name), `${file} embedded in ${fonts.join(", ")}`).toBe(true)
    }

    for (const el of elements) {
      const item = lineAt(read.items, expectedBaseline(el, page).y)
      expect(item.str, `${el.id} text extracted exactly`).toBe(el.text)
      const want = expectedBaseline(el, page)
      expect(Math.abs(item.x - want.x), `${el.id} x`).toBeLessThan(0.05)
      expect(Math.abs(item.y - want.y), `${el.id} y`).toBeLessThan(0.05)
      // Same advance widths as the editor measured: line breaks and alignment match.
      expect(Math.abs(item.width - layout(el).lines[0].width), `${el.id} width`).toBeLessThan(0.05)
    }
  })

  it('reports characters no bundled font can draw, and still exports the rest', async () => {
    const src = await PDFDocument.create()
    src.addPage([400, 300])
    const bytes = await src.save()
    const [p] = await pagesOf(bytes, 'main')
    const el = text('t', 'p', 'Halo 漢字 ✓', 20, 20)
    const { bytes: out, report } = await buildPdf(input(bytes, [exportPage(p, 'p')], [el]))
    expect(report.missingCharacters).toEqual(expect.arrayContaining(['漢', '字']))
    const [read] = await readBack(out)
    expect(read.items.map((i) => i.str).join('')).toContain('Halo')
  })
})

describe('page geometry matrix', () => {
  interface Case {
    name: string
    make: (d: PDFDocument) => void
    userRotation?: QuarterTurn
  }
  const CASES: Case[] = [
    { name: 'tiny 1×1 inch', make: (d) => void d.addPage([72, 72]) },
    { name: 'huge 200×200 inch (PDF maximum)', make: (d) => void d.addPage([14400, 14400]) },
    { name: 'very wide banner', make: (d) => void d.addPage([2000, 150]) },
    {
      name: 'MediaBox with a non-zero origin',
      make: (d) => d.addPage([612, 792]).setMediaBox(100, 200, 612, 792),
    },
    {
      name: 'negative MediaBox origin',
      make: (d) => d.addPage([500, 500]).setMediaBox(-250, -250, 500, 500),
    },
    {
      name: 'CropBox inside an offset MediaBox, /Rotate 90',
      make: (d) => {
        const p = d.addPage([612, 792])
        p.setMediaBox(50, 50, 612, 792)
        p.setCropBox(120, 140, 300, 400)
        p.setRotation(degrees(90))
      },
    },
    {
      name: '/Rotate -90 (stored negative)',
      make: (d) => {
        const p = d.addPage([400, 600])
        p.node.set(PDFName.of('Rotate'), PDFNumber.of(-90))
      },
    },
    {
      name: 'MediaBox inherited from the page tree, turned 270° by the user',
      make: (d) => {
        const p = d.addPage([300, 500])
        p.node.delete(PDFName.of('MediaBox'))
        d.catalog.Pages().set(PDFName.of('MediaBox'), d.context.obj([0, 0, 300, 500]) as PDFArray)
      },
      userRotation: 270,
    },
    {
      name: '/Rotate 180 and turned 90° by the user',
      make: (d) => d.addPage([420, 595]).setRotation(degrees(180)),
      userRotation: 90,
    },
  ]

  for (const c of CASES) {
    it(`${c.name}: same displayed size, rotation, and edits in place`, async () => {
      const src = await PDFDocument.create()
      c.make(src)
      const bytes = await src.save()
      const [p] = await pagesOf(bytes, 'main')
      const page = exportPage(p, 'p', c.userRotation ?? 0)
      // Text near the top-left of the base page, scaled to the page; an image near the bottom-right.
      const fontSize = Math.max(4, Math.min(page.baseWidth, page.baseHeight) / 12)
      const el = text('t', 'p', 'Edge', page.baseWidth * 0.1, page.baseHeight * 0.1, { fontSize })
      const img: ImageElement = {
        id: 'i',
        type: 'image',
        role: 'image',
        pageId: 'p',
        assetId: 'a',
        keepAspectRatio: true,
        x: page.baseWidth * 0.6,
        y: page.baseHeight * 0.6,
        width: page.baseWidth * 0.3,
        height: page.baseHeight * 0.1,
        rotation: 0,
        opacity: 1,
      }
      const { bytes: out } = await buildPdf(input(bytes, [page], [el, img]))
      const [read] = await readBack(out)

      const swap = page.ref.rotation === 90 || page.ref.rotation === 270
      expect(read.width).toBeCloseTo(swap ? p.height : p.width, 3)
      expect(read.height).toBeCloseTo(swap ? p.width : p.height, 3)
      expect(((read.rotate % 360) + 360) % 360).toBe((p.rotation + page.ref.rotation) % 360)

      const item = read.items.find((i) => i.str === 'Edge')
      expect(item).toBeDefined()
      const want = expectedBaseline(el, page)
      const tol = Math.max(0.05, fontSize * 0.002)
      expect(Math.abs(item.x - want.x)).toBeLessThan(tol)
      expect(Math.abs(item.y - want.y)).toBeLessThan(tol)
      // Text runs the way it does in the editor: along the base page's x axis, turned with the page.
      const dir = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[page.ref.rotation]
      expect(item.dir[0]).toBeCloseTo(dir[0], 6)
      expect(item.dir[1]).toBeCloseTo(dir[1], 6)
    })
  }
})

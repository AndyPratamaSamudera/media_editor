import { describe, expect, it, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buildPdf, type ExportInput, type ExportPage } from '../../src/modules/export/buildPdf'
import { layoutText } from '../../src/modules/text-editor/textLayout'
import { faceMetrics } from '../../src/modules/fonts/fontCatalog'
import { TEXT_DEFAULTS } from '../../src/modules/pdf-editor/elementFactory'
import type { EditorElement, TextElement } from '../../src/types/elements'
import { applyToPoint, displaySize } from '../../src/modules/pdf-renderer/coordinates'

const FIX = join(import.meta.dirname, '../fixtures')
const read = (f: string) => new Uint8Array(readFileSync(join(FIX, f)))

/** Page info the way the editor gets it from pdf.js. */
async function pagesOf(bytes: Uint8Array, docId: string) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  const out = []
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    const view = p.view.slice()
    const rotation = ((p.rotate % 360) + 360) % 360
    const size = displaySize(view, rotation)
    out.push({ docId, index: i - 1, view, rotation, ...size })
  }
  await doc.destroy()
  return out
}

const measurers = new Map<string, (s: string) => number>()
async function measurerFor(file: string) {
  if (!measurers.has(file)) {
    const d = await PDFDocument.create()
    d.registerFontkit(fontkit)
    const f = await d.embedFont(readFileSync(join('public/fonts', file)), { subset: true })
    measurers.set(file, (s) => f.widthOfTextAtSize(s, 1))
  }
  return measurers.get(file)!
}
const layout = (el: TextElement) => {
  const m = faceMetrics(el.fontFamily, el.bold, el.italic)
  return layoutText(
    { text: el.text, fontSize: el.fontSize, lineHeight: el.lineHeight, maxWidth: el.autoWidth ? null : el.width, align: el.align, ascent: m.ascent, descent: m.descent },
    measurers.get(m.file)!,
  )
}

/** All decoded stream contents of a PDF, as Latin-1 text. */
async function allStreamText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  let text = ''
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      try {
        text += new TextDecoder('latin1').decode(decodePDFRawStream(obj).decode())
      } catch {
        /* image data etc. */
      }
    } else {
      text += obj.toString() + '\n'
    }
  }
  return text
}

/** pdf-lib writes standard-font text as hex strings. */
const hex = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('')
const utf16 = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('')
const contains = (all: string, s: string) => all.includes(s) || all.toUpperCase().includes(hex(s)) || all.toUpperCase().includes(utf16(s))

const text = (id: string, pageId: string, t: string, x: number, y: number, extra: Partial<TextElement> = {}): TextElement => ({
  ...TEXT_DEFAULTS, id, pageId, text: t, x, y, width: 0, height: 0, ...extra,
})

async function pageTexts(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    const items = (tc.items as { str: string; transform: number[] }[]).map((it) => {
      // Baseline origin in the displayed page (rotation applied), y down.
      const p = applyToPoint(vp.transform as never, { x: it.transform[4], y: it.transform[5] })
      return { str: it.str, x: p.x, y: p.y }
    })
    pages.push({ rotate: page.rotate, width: vp.width, height: vp.height, items, annots: await page.getAnnotations() })
  }
  await doc.destroy()
  return pages
}

describe('export engine', () => {
  const mainBytes = read('mixed-pages.pdf')
  const insertBytes = read('insert.pdf')
  let pages: ExportPage[]
  let base: Omit<ExportInput, 'pages' | 'elements'>

  beforeAll(async () => {
    await measurerFor('LiberationSans-Regular.ttf')
    await measurerFor('LiberationSerif-Bold.ttf')
    const main = await pagesOf(mainBytes, 'main')
    const ins = await pagesOf(insertBytes, 'ins-1')
    const P = (src: typeof main[number], id: string, rotation: 0 | 90 | 180 | 270 = 0): ExportPage => ({
      ref: { id, docId: src.docId, sourceIndex: src.index, rotation },
      view: src.view,
      sourceRotation: src.rotation,
      baseWidth: src.width,
      baseHeight: src.height,
    })
    // Order: page 3 turned right, page 1, a duplicate of page 1, an inserted page, page 5 (crop + /Rotate 270).
    // Pages 2, 4 and 6 are deleted.
    pages = [P(main[2], 'a', 90), P(main[0], 'b'), P(main[0], 'c'), P(ins[0], 'd'), P(main[4], 'e', 180)]
    base = {
      sources: [
        { id: 'main', name: 'mixed-pages.pdf', bytes: mainBytes },
        { id: 'ins-1', name: 'insert.pdf', bytes: insertBytes },
      ],
      layout,
      loadFont: async (file) => new Uint8Array(readFileSync(join('public/fonts', file))),
      loadImage: async () => ({ bytes: read('signature.png'), mime: 'image/png' }),
      renderRedacted: async (_pdf, jobs) => jobs.map(() => ({ bytes: read('signature.png'), mime: 'image/png' as const })),
      producer: 'Test',
    }
  })

  it('writes pages in order with rotation, text at the edited position, and drops deleted pages', async () => {
    const elements: EditorElement[] = pages.map((p, i) => text(`t${i}`, p.ref.id, `Hello ${i + 1}`, 40 + i * 5, 200))
    elements.push(text('serif', 'b', 'Bold serif', 100, 300, { fontFamily: 'times', bold: true, fontSize: 20 }))
    const { bytes, report } = await buildPdf({ ...base, pages, elements })
    const out = await pageTexts(bytes)

    expect(out.map((p) => p.rotate)).toEqual([180, 0, 0, 0, 90]) // 90+90, 0, 0, 0, 270+180
    expect(report.pageCount).toBe(5)
    for (const [i, p] of out.entries()) {
      const hello = p.items.find((it) => it.str === `Hello ${i + 1}`)
      expect(hello, `page ${i + 1}`).toBeDefined()
      // Expected baseline in the page's own (source) space, then turned by the user's rotation.
      const el = elements[i] as TextElement
      const lay = layout(el)
      const src = { x: el.x + lay.lines[0].x, y: el.y + lay.lines[0].baseline }
      const pg = pages[i]
      const rot = pg.ref.rotation
      const W = pg.baseWidth
      const H = pg.baseHeight
      const expected = rot === 0 ? src : rot === 90 ? { x: H - src.y, y: src.x } : rot === 180 ? { x: W - src.x, y: H - src.y } : { x: src.y, y: W - src.x }
      expect(hello!.x).toBeCloseTo(expected.x, 1)
      expect(hello!.y).toBeCloseTo(expected.y, 1)
    }
    // Original page text is preserved; deleted pages' text is gone from the file entirely.
    expect(out[1].items.some((it) => it.str.includes('Page 1'))).toBe(true)
    expect(out[0].items.some((it) => it.str.includes('Page 3'))).toBe(true)
    const all = await allStreamText(bytes)
    expect(contains(all, 'Letter landscape')).toBe(false) // page 2
    expect(contains(all, 'A5 with')).toBe(false) // page 6
    expect(contains(all, 'Offset crop box + /Rotate 270')).toBe(true) // page 5, kept
    expect(out[1].items.find((it) => it.str === 'Bold serif')).toBeDefined()
  })

  it('writes notes and markup as annotations with appearances', async () => {
    const elements: EditorElement[] = [
      { id: 'n', type: 'note', pageId: 'b', x: 300, y: 100, width: 22, height: 22, rotation: 0, opacity: 1, text: 'Check this — ünïcode', color: '#facc15' },
      { id: 'm', type: 'markup', kind: 'highlight', pageId: 'b', x: 60, y: 140, width: 100, height: 20, rotation: 0, opacity: 1, color: '#fde047', rects: [{ x: 60, y: 140, width: 100, height: 20 }] },
      { id: 'u', type: 'markup', kind: 'strikeout', pageId: 'a', x: 60, y: 140, width: 100, height: 20, rotation: 0, opacity: 1, color: '#ef4444', rects: [{ x: 60, y: 140, width: 100, height: 20 }] },
    ]
    const { bytes } = await buildPdf({ ...base, pages, elements })
    const out = await pageTexts(bytes)
    const note = out[1].annots.find((a) => a.subtype === 'Text')
    expect(note?.contentsObj?.str).toBe('Check this — ünïcode')
    expect(out[1].annots.some((a) => a.subtype === 'Highlight' && a.hasAppearance)).toBe(true)
    expect(out[0].annots.some((a) => a.subtype === 'StrikeOut')).toBe(true)
    // Highlight rect in user space matches page space on an unrotated page (y flipped).
    const hl = out[1].annots.find((a) => a.subtype === 'Highlight')!
    expect(hl.rect[0]).toBeCloseTo(59, 0)
    expect(out[2].annots.length).toBe(0) // the duplicate does not get page 1's new comments
  })

  it('redaction removes the page content and the text under it', async () => {
    const elements: EditorElement[] = [
      { id: 'r', type: 'shape', shape: 'rect', role: 'redaction', pageId: 'b', x: 40, y: 140, width: 300, height: 40, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#000000' },
      { id: 'n', type: 'note', pageId: 'b', x: 50, y: 150, width: 22, height: 22, rotation: 0, opacity: 1, text: 'my note', color: '#facc15' },
      text('t', 'b', 'Added on top', 60, 160),
    ]
    const jobs: unknown[] = []
    const { bytes, report } = await buildPdf({
      ...base,
      pages,
      elements,
      renderRedacted: async (_pdf, js) => (jobs.push(...js), js.map(() => ({ bytes: read('signature.png'), mime: 'image/png' as const }))),
    })
    expect(report.redactedPages).toEqual([2])
    expect(jobs).toHaveLength(1)
    const out = await pageTexts(bytes)
    // The page is an image now; your own additions are drawn on top, still as text and comments.
    expect(out[1].items.map((i) => i.str).filter((s) => s.trim())).toEqual(['Added on top'])
    expect(out[1].annots.map((a) => a.contentsObj?.str)).toEqual(['my note'])
    // Page 1 is also page 3 (the duplicate), which was not redacted: its text survives there only.
    expect(out[2].items.some((it) => it.str.includes('Page 1'))).toBe(true)
    // The redacted box in user space: page 1 is unrotated A4, so y is flipped.
    const box = (jobs[0] as { rects: { box: number[] }[] }).rects[0].box
    expect(box.map((v) => Math.round(v))).toEqual([40, Math.round(841.89 - 180), 340, Math.round(841.89 - 140)])
  })

  it('a redacted page that is not duplicated leaves no trace of its text in the file', async () => {
    const elements: EditorElement[] = [
      { id: 'r', type: 'shape', shape: 'rect', role: 'redaction', pageId: 'e', x: 10, y: 10, width: 50, height: 50, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#000000' },
    ]
    const { bytes } = await buildPdf({ ...base, pages, elements })
    expect(contains(await allStreamText(bytes), 'Offset crop box + /Rotate 270')).toBe(false)
  })

  it('exports encrypted originals decrypted, and reports it', async () => {
    const enc = read('encrypted.pdf')
    const encPages = await (async () => {
      const doc = await pdfjs.getDocument({ data: enc.slice(), password: 'secret', isEvalSupported: false }).promise
      const p = await doc.getPage(1)
      const r = { view: p.view.slice(), rotation: p.rotate }
      await doc.destroy()
      return r
    })()
    const { bytes, report } = await buildPdf({
      ...base,
      sources: [{ id: 'main', name: 'encrypted.pdf', bytes: enc, password: 'secret' }],
      pages: [{ ref: { id: 'x', docId: 'main', sourceIndex: 0, rotation: 0 }, view: encPages.view, sourceRotation: encPages.rotation, baseWidth: 595.28, baseHeight: 841.89 }],
      elements: [text('t', 'x', 'Added', 50, 50)],
    })
    expect(report.decrypted).toBe(true)
    const out = await pageTexts(bytes) // opens without a password
    expect(out[0].items.some((i) => i.str === 'Added')).toBe(true)
    expect(out[0].items.some((i) => i.str.includes('Page 1'))).toBe(true)
  })

  it('removes deleted pages even when links, bookmarks and form fields point at them', async () => {
    const src = await PDFDocument.create()
    const helv = await src.embedFont('Helvetica')
    const p1 = src.addPage([300, 300])
    const p2 = src.addPage([300, 300])
    p1.drawText('Visible page', { x: 20, y: 250, font: helv, size: 12 })
    p2.drawText('Deleted secret page', { x: 20, y: 250, font: helv, size: 12 })
    const form = src.getForm()
    const field = form.createTextField('secret.field')
    field.setText('SECRETVALUE')
    field.addToPage(p2, { x: 20, y: 100, width: 200, height: 30, font: helv })
    const kept = form.createTextField('kept.field')
    kept.setText('KEPTVALUE')
    kept.addToPage(p1, { x: 20, y: 100, width: 200, height: 30, font: helv })
    const ctx = src.context
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [p2.ref, 'Fit'] }))
    p1.node.addAnnot(link)
    const outlineItem = ctx.nextRef()
    const outlines = ctx.register(ctx.obj({ Type: 'Outlines', First: outlineItem, Last: outlineItem, Count: 1 }))
    ctx.assign(outlineItem, ctx.obj({ Title: 'Go', Parent: outlines, Dest: [p2.ref, 'Fit'] }))
    src.catalog.set(src.context.obj('Outlines') as never, outlines)
    const bytes = await src.save()
    const info = await pagesOf(bytes, 'main')
    const out = await buildPdf({
      ...base,
      sources: [{ id: 'main', name: 'f.pdf', bytes }],
      pages: [{ ref: { id: 'k', docId: 'main', sourceIndex: 0, rotation: 0 }, view: info[0].view, sourceRotation: 0, baseWidth: 300, baseHeight: 300 }],
      elements: [],
    })
    const all = await allStreamText(out.bytes)
    expect(contains(all, 'Visible page')).toBe(true)
    expect(contains(all, 'Deleted secret page')).toBe(false)
    expect(contains(all, 'SECRETVALUE')).toBe(false)
    expect(contains(all, 'KEPTVALUE')).toBe(true)
    const reread = await PDFDocument.load(out.bytes)
    expect(reread.getForm().getFields().map((f) => f.getName())).toEqual(['kept.field'])
    expect(reread.getPageCount()).toBe(1)
  })

  it('drops original annotations and form fields under a redaction, keeps the rest', async () => {
    const src = await PDFDocument.create()
    const helv = await src.embedFont('Helvetica')
    const p1 = src.addPage([300, 300])
    p1.drawText('Name: John Secret', { x: 20, y: 250, font: helv, size: 12 })
    const ctx = src.context
    p1.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [20, 240, 40, 260], Contents: 'ORIGCOMMENT' })))
    p1.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [250, 20, 270, 40], Contents: 'FARCOMMENT' })))
    const form = src.getForm()
    const f = form.createTextField('under')
    f.setText('FIELDSECRET')
    f.addToPage(p1, { x: 20, y: 200, width: 100, height: 20, font: helv })
    const bytes = await src.save()
    const info = await pagesOf(bytes, 'main')
    const out = await buildPdf({
      ...base,
      sources: [{ id: 'main', name: 'f.pdf', bytes }],
      pages: [{ ref: { id: 'k', docId: 'main', sourceIndex: 0, rotation: 0 }, view: info[0].view, sourceRotation: 0, baseWidth: 300, baseHeight: 300 }],
      elements: [
        { id: 'r', type: 'shape', shape: 'rect', role: 'redaction', pageId: 'k', x: 10, y: 30, width: 200, height: 80, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#000000' },
      ],
    })
    const all = await allStreamText(out.bytes)
    for (const secret of ['John Secret', 'ORIGCOMMENT', 'FIELDSECRET']) expect(contains(all, secret), secret).toBe(false)
    expect(contains(all, 'FARCOMMENT')).toBe(true)
  })

  it('can securely remove the original under edited text and whiteout', async () => {
    const elements: EditorElement[] = [
      { id: 'c', type: 'shape', shape: 'rect', role: 'text-cover', pageId: 'e', x: 0, y: 0, width: 400, height: 400, rotation: 0, opacity: 1, strokeColor: null, strokeWidth: 0, fillColor: '#ffffff' },
    ]
    const kept = await buildPdf({ ...base, pages, elements })
    expect(contains(await allStreamText(kept.bytes), 'Offset crop box + /Rotate 270')).toBe(true)
    const removed = await buildPdf({ ...base, pages, elements, removeCovered: true })
    expect(removed.report.redactedPages).toEqual([5])
    expect(contains(await allStreamText(removed.bytes), 'Offset crop box + /Rotate 270')).toBe(false)
  })
})

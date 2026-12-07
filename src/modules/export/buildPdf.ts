import fontkit from '@pdf-lib/fontkit'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, type PDFFont, type PDFImage, type PDFPageLeaf, type PDFRef } from 'pdf-lib'
import type { EditorElement, ImageElement, ShapeElement, TextElement } from '../../types/elements'
import type { PageRef } from '../../types/pages'
import type { TextLayout } from '../text-editor/textLayout'
import { applyToPoint, pageToPdfMatrix, type Matrix } from '../pdf-renderer/coordinates'
import { faceMetrics, unsupportedCharacters } from '../fonts/fontCatalog'
import { loadSource, SourceLoadError, type LoadedSource } from './loadSource'
import { describeRestrictions } from './crypto/standardSecurity'
import {
  collectGarbage,
  duplicatePage,
  hasDigitalSignature,
  pageLeaves,
  pruneForeignPageRefs,
  pruneFormFields,
  removeStructureTree,
  setPageTree,
} from './pdfStructure'
import { writePageElements, type DrawAssets } from './drawElements'
import { writeMarkup, writeNote } from './annotations'
import { cutDraws } from '../pdf-content/pageContent'
import { n } from './contentOps'

/**
 * The export engine. Starts from the untouched bytes of every source PDF and
 * writes a new file:
 *
 *  1. assemble pages in the user's order (original page objects are reused;
 *     duplicates share content; inserted pages are copied in) with rotation;
 *  2. draw elements as vector content, notes and markup as annotations;
 *  3. remove everything no longer referenced (deleted pages stay deleted);
 *  4. secure redaction: pages with redaction boxes are rendered to an image
 *     with the boxes painted in, and their original content is dropped.
 *
 * Environment-agnostic: rendering (needed for redaction and for sources
 * pdf-lib cannot read) is injected, so the engine also runs in unit tests.
 */

export interface ExportSource {
  id: string
  name: string
  bytes: Uint8Array
  password?: string
}

export interface ExportPage {
  ref: PageRef
  /** pdf.js view box of the source page (CropBox ∩ MediaBox) and its own /Rotate. */
  view: number[]
  sourceRotation: number
  /** Page-space size (source page as displayed by its own /Rotate). */
  baseWidth: number
  baseHeight: number
}

export interface RasterImage {
  bytes: Uint8Array
  mime: 'image/png' | 'image/jpeg'
}

/**
 * A page to rasterise: the renderer draws the page of the intermediate PDF
 * (original content only — elements are added afterwards) and paints the
 * rectangles over it.
 */
export interface RedactionJob {
  /** 0-based page index in the intermediate PDF. */
  pageIndex: number
  /** Areas to paint, in PDF user space [x0, y0, x1, y1]. */
  rects: { box: [number, number, number, number]; color: string }[]
  view: number[]
}

export interface ExportInput {
  sources: ExportSource[]
  /** Output pages in order. */
  pages: ExportPage[]
  elements: EditorElement[]
  layout: (el: TextElement) => TextLayout
  loadFont: (file: string) => Promise<Uint8Array>
  loadImage: (assetId: string) => Promise<RasterImage | undefined>
  /** Renders a page of an intermediate PDF with redaction areas painted in. */
  renderRedacted: (pdf: Uint8Array, jobs: RedactionJob[]) => Promise<RasterImage[]>
  /** Renders a source page as an image (for sources pdf-lib cannot read). */
  renderSourcePage?: (docId: string, sourceIndex: number) => Promise<RasterImage>
  producer: string
  /** Also remove (securely) the content under whiteout and under edited PDF text. */
  removeCovered?: boolean
  onProgress?: (stage: string) => void
}

export interface ExportReport {
  pageCount: number
  /** 1-based output page numbers that were converted to images by redaction. */
  redactedPages: number[]
  /** Sources that pdf-lib could not read and whose pages were exported as images. */
  imageOnlySources: { name: string; reason: string }[]
  /** The main file was encrypted; the export is not. */
  decrypted: boolean
  /** Permissions the author restricted (owner password). */
  restrictions: string[]
  /** The original carried a digital signature, which the changes invalidate. */
  signatureInvalidated: boolean
  /** Characters the chosen fonts cannot draw. */
  missingCharacters: string[]
  /** Objects removed because nothing referenced them any more. */
  removedObjects: number
}

export interface ExportResult {
  bytes: Uint8Array
  report: ExportReport
}

const N = (s: string) => PDFName.of(s)

/** Expands a rotated page-space box to its corners in user space. */
function userRect(m: Matrix, el: Pick<ShapeElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>): [number, number, number, number] {
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const r = (el.rotation * Math.PI) / 180
  const pts = [
    [-el.width / 2, -el.height / 2],
    [el.width / 2, -el.height / 2],
    [el.width / 2, el.height / 2],
    [-el.width / 2, el.height / 2],
  ].map(([dx, dy]) => applyToPoint(m, { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) }))
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))]
}

const intersects = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function normRect(arr: PDFArray | undefined): number[] | null {
  if (!arr || arr.size() < 4) return null
  const v = arr.asArray().slice(0, 4).map((o) => (o instanceof PDFNumber ? o.asNumber() : NaN))
  if (v.some((x) => !Number.isFinite(x))) return null
  return [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])]
}

async function embedImage(doc: PDFDocument, img: RasterImage): Promise<PDFImage> {
  return img.mime === 'image/png' ? doc.embedPng(img.bytes) : doc.embedJpg(img.bytes)
}

/** Replaces a page's content with a full-page image; keeps boxes and rotation. */
async function replaceWithImage(doc: PDFDocument, leaf: PDFPageLeaf, view: number[], img: RasterImage) {
  const context = doc.context
  const image = await embedImage(doc, img)
  const [x0, y0, x1, y1] = view
  leaf.set(N('Resources'), context.obj({ XObject: { Im0: image.ref } }))
  leaf.set(N('Contents'), context.register(context.flateStream(`q ${n(x1 - x0)} 0 0 ${n(y1 - y0)} ${n(x0)} ${n(y0)} cm /Im0 Do Q`)))
  for (const key of ['Group', 'StructParents', 'Thumb', 'PieceInfo', 'Metadata', 'AA', 'B', 'ID', 'PZ', 'SeparationInfo']) leaf.delete(N(key))
}

export async function buildPdf(input: ExportInput): Promise<ExportResult> {
  const progress = input.onProgress ?? (() => {})
  const report: ExportReport = {
    pageCount: input.pages.length,
    redactedPages: [],
    imageOnlySources: [],
    decrypted: false,
    restrictions: [],
    signatureInvalidated: false,
    missingCharacters: [],
    removedObjects: 0,
  }
  if (!input.pages.length) throw new Error('Nothing to export: no pages selected.')

  // ── 1. Load sources ─────────────────────────────────────────────────────────
  progress('Reading the original document')
  const used = new Set(input.pages.map((p) => p.ref.docId))
  const loaded = new Map<string, LoadedSource>()
  for (const source of input.sources) {
    if (!used.has(source.id) && source.id !== 'main') continue
    try {
      const l = await loadSource(source.bytes, source.password ?? '')
      loaded.set(source.id, l)
      if (source.id === 'main' && l.encryption) {
        report.decrypted = true
        report.restrictions = describeRestrictions(l.encryption.permissions)
      }
    } catch (error) {
      if (!used.has(source.id)) continue
      if (!input.renderSourcePage) throw error
      const reason = error instanceof SourceLoadError ? error.message : 'Its structure could not be read.'
      report.imageOnlySources.push({ name: source.name, reason })
    }
  }

  const main = loaded.get('main')
  const doc = main?.doc ?? (await PDFDocument.create({ updateMetadata: false }))
  doc.registerFontkit(fontkit)
  const context = doc.context
  report.signatureInvalidated = main ? hasDigitalSignature(main.doc) : false

  // ── 2. Assemble pages ───────────────────────────────────────────────────────
  progress('Arranging pages')
  const mainLeaves = main ? pageLeaves(main.doc) : []
  const copied = new Map<string, Map<number, { ref: PDFRef; leaf: PDFPageLeaf }>>()
  for (const [docId, src] of loaded) {
    if (docId === 'main') continue
    const indices = [...new Set(input.pages.filter((p) => p.ref.docId === docId).map((p) => p.ref.sourceIndex))]
    const pages = await doc.copyPages(src.doc, indices)
    const map = new Map<number, { ref: PDFRef; leaf: PDFPageLeaf }>()
    pages.forEach((p, i) => {
      p.node.delete(N('StructParents')) // the donor's structure tree is not copied
      map.set(indices[i], { ref: p.ref, leaf: p.node })
    })
    copied.set(docId, map)
  }

  const usedOnce = new Set<PDFRef>()
  /** Original image objects of lifted images, by page id and draw ordinal. */
  const liftedRefs = new Map<string, Map<number, PDFRef>>()
  const out: { ref: PDFRef; leaf: PDFPageLeaf; page: ExportPage; view: number[]; sourceRotation: number }[] = []
  for (const page of input.pages) {
    const { docId, sourceIndex } = page.ref
    let base: { ref: PDFRef; leaf: PDFPageLeaf } | undefined
    if (docId === 'main' && main) base = mainLeaves[sourceIndex]
    else base = copied.get(docId)?.get(sourceIndex)

    if (base) {
      let ref = base.ref
      if (usedOnce.has(ref)) ref = duplicatePage(context, base.leaf)
      usedOnce.add(base.ref)
      const leaf = context.lookup(ref) as PDFPageLeaf
      // Images moved out of the page: cut from its content; the elements draw them again where they now are.
      if (page.ref.lifted?.length) liftedRefs.set(page.ref.id, cutDraws(context, leaf, page.ref.lifted))
      out.push({ ref, leaf, page, view: page.view, sourceRotation: page.sourceRotation })
      continue
    }
    // Source pdf-lib cannot read: rebuild the page from a rendering of it.
    if (!input.renderSourcePage) throw new Error(`Page ${sourceIndex + 1} of ${docId} is not available`)
    const w = page.view[2] - page.view[0]
    const h = page.view[3] - page.view[1]
    const view = [0, 0, w, h]
    const leafPage = doc.addPage([w, h])
    await replaceWithImage(doc, leafPage.node, view, await input.renderSourcePage(docId, sourceIndex))
    out.push({ ref: leafPage.ref, leaf: leafPage.node, page, view, sourceRotation: page.sourceRotation })
  }

  const treeRef = setPageTree(
    doc,
    out.map((o) => ({ ref: o.ref, rotation: (o.sourceRotation + o.page.ref.rotation) % 360 })),
  )
  const pageRefs = out.map((o) => o.ref)
  pruneForeignPageRefs(context, new Set(pageRefs), treeRef)
  pruneFormFields(doc, pageRefs)

  // ── 3. Fonts and images used by the elements ────────────────────────────────
  progress('Embedding fonts and images')
  const outIds = new Set(input.pages.map((p) => p.ref.id))
  const elements = input.elements.filter((e) => outIds.has(e.pageId))
  const fonts = new Map<string, PDFFont>()
  const missing = new Set<string>()
  for (const el of elements) {
    if (el.type !== 'text' || !el.text) continue
    for (const ch of unsupportedCharacters(el.text, el.fontFamily, el.bold, el.italic)) missing.add(ch)
    const m = faceMetrics(el.fontFamily, el.bold, el.italic)
    if (!fonts.has(m.file)) fonts.set(m.file, await doc.embedFont(await input.loadFont(m.file), { subset: true }))
  }
  report.missingCharacters = [...missing]
  const images = new Map<string, PDFImage>()
  const originalImage = (el: ImageElement) =>
    el.origin && el.origin.assetId === el.assetId ? liftedRefs.get(el.pageId)?.get(el.origin.drawIndex) : undefined
  for (const el of elements) {
    if (el.type !== 'image' || images.has(el.assetId) || originalImage(el)) continue
    const img = await input.loadImage(el.assetId)
    if (img) images.set(el.assetId, await embedImage(doc, img))
  }
  const assets: DrawAssets = {
    font: (el) => fonts.get(faceMetrics(el.fontFamily, el.bold, el.italic).file) ?? fonts.values().next().value!,
    image: (id) => images.get(id),
    original: originalImage,
    layout: input.layout,
  }

  // ── 4. Draw elements and annotations ────────────────────────────────────────
  // Pages with redactions are drawn after their original content has been
  // replaced by the redacted image, so your additions stay sharp vectors on top.
  progress('Writing your changes')
  const jobs: RedactionJob[] = []
  const drawPage = (o: (typeof out)[number], mine: EditorElement[]) => {
    const toPdf = pageToPdfMatrix(o.view, o.sourceRotation)
    writePageElements(context, o.leaf, mine, toPdf, { width: o.page.baseWidth, height: o.page.baseHeight }, assets)
    for (const el of mine) {
      if (el.type === 'markup') writeMarkup(context, o.leaf, o.ref, el, toPdf)
      if (el.type === 'note') writeNote(context, o.leaf, o.ref, el, toPdf)
    }
  }
  const redactsHere = (el: EditorElement): el is ShapeElement =>
    el.type === 'shape' && (el.role === 'redaction' || (input.removeCovered === true && (el.role === 'whiteout' || el.role === 'text-cover')))
  out.forEach((o, index) => {
    const mine = elements.filter((e) => e.pageId === o.page.ref.id)
    const redactions = mine.filter(redactsHere)
    if (!redactions.length) return drawPage(o, mine)
    const toPdf = pageToPdfMatrix(o.view, o.sourceRotation)
    jobs.push({
      pageIndex: index,
      view: o.view,
      rects: redactions.map((r) => ({ box: userRect(toPdf, r), color: r.fillColor ?? '#000000' })),
    })
  })

  doc.setProducer(input.producer)
  doc.setModificationDate(new Date())
  if (jobs.length) removeStructureTree(doc, pageRefs)

  await doc.flush()
  // With redactions, unused objects are dropped only after step 5: the
  // elements of redacted pages are drawn there, and their images and fonts —
  // embedded already, but not yet used by any page — must survive until then.
  if (!jobs.length) report.removedObjects = collectGarbage(context)
  progress('Saving')
  let bytes = await doc.save({ addDefaultPage: false, updateFieldAppearances: false })

  // ── 5. Secure redaction ─────────────────────────────────────────────────────
  if (jobs.length) {
    progress('Applying redactions')
    const rendered = await input.renderRedacted(bytes, jobs)
    for (const [i, job] of jobs.entries()) {
      const o = out[job.pageIndex]
      // Annotations of the original over a redacted area go too (a comment or field could repeat the hidden text).
      const annots = o.leaf.lookup(N('Annots'))
      if (annots instanceof PDFArray) {
        const keep = annots.asArray().filter((a) => {
          const d = context.lookup(a)
          const r = d instanceof PDFDict ? normRect(d.lookup(N('Rect')) as PDFArray | undefined) : null
          return !r || !job.rects.some((x) => intersects(r, x.box))
        })
        o.leaf.set(N('Annots'), context.obj(keep))
      }
      await replaceWithImage(doc, o.leaf, job.view, rendered[i])
      drawPage(o, elements.filter((e) => e.pageId === o.page.ref.id))
      report.redactedPages.push(job.pageIndex + 1)
    }
    pruneFormFields(doc, pageRefs)
    await doc.flush()
    report.removedObjects += collectGarbage(context)
    progress('Saving')
    bytes = await doc.save({ addDefaultPage: false, updateFieldAppearances: false })
  }

  return { bytes, report }
}

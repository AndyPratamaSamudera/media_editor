import type { ShapeElement, TextElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'
import { editorActions, newElementId, useEditorStore } from '../../stores/editorStore'
import { TEXT_DEFAULTS } from '../pdf-editor/elementFactory'
import { textLayoutOf } from '../text-editor/measure'
import { ensureFontLoaded } from '../fonts/fontLoader'
import { sampleTextColors, type TextBlock } from './textModel'
import type { PageText } from './pageText'

/** Reads the colours of a block from the page bitmap currently on screen. */
function sampleBlockColors(page: DisplayPage, block: TextBlock): { text: string; background: string } {
  const canvas = document.querySelector<HTMLCanvasElement>(`[data-page-id="${page.ref.id}"] canvas[data-page-canvas]`)
  const ctx = canvas?.getContext('2d', { willReadFrequently: true })
  if (!canvas || !ctx || !canvas.width) return { text: '#000000', background: '#ffffff' }
  const k = canvas.width / page.baseWidth
  const ring = 4
  const x = Math.max(0, Math.floor(block.x * k) - ring - 1)
  const y = Math.max(0, Math.floor(block.top * k) - ring - 1)
  const w = Math.min(canvas.width - x, Math.ceil(block.width * k) + 2 * ring + 2)
  const h = Math.min(canvas.height - y, Math.ceil(block.height * k) + 2 * ring + 2)
  if (w <= 0 || h <= 0) return { text: '#000000', background: '#ffffff' }
  const img = ctx.getImageData(x, y, w, h)
  return sampleTextColors(img.data, w, h, { x: block.x * k - x, y: block.top * k - y, width: block.width * k, height: block.height * k }, ring)
}

/** The replacement already made for a block on this page, if any. */
export function findReplacement(pageId: string, blockKey: string): TextElement | undefined {
  return useEditorStore
    .getState()
    .elements.find((e): e is TextElement => e.type === 'text' && e.pageId === pageId && e.replaces?.blockKey === blockKey)
}

/**
 * Starts editing text that exists in the PDF. The original is covered with
 * an opaque box in the sampled background colour and a new text box with the
 * same words, a matching font, size, colour and baseline is opened on top.
 * The original text is NOT removed from the file — it is hidden underneath.
 * Adding both and typing is one undo step; leaving the text unchanged adds nothing.
 */
export async function editExistingText(page: DisplayPage, text: PageText, block: TextBlock) {
  const existing = findReplacement(page.ref.id, block.key)
  if (existing) {
    editorActions.startEditing(existing.id)
    return
  }
  const font = text.fonts[block.fontName] ?? text.fonts.ocr
  const family = font?.family ?? 'arial'
  const bold = font?.bold ?? false
  const italic = font?.italic ?? false
  await ensureFontLoaded(family, bold, italic).catch(() => {})
  const colors = sampleBlockColors(page, block)
  const pad = Math.max(0.5, block.size * 0.08)
  const cover: ShapeElement = {
    id: newElementId(),
    type: 'shape',
    shape: 'rect',
    role: 'text-cover',
    pageId: page.ref.id,
    x: block.x - pad,
    y: block.top - pad,
    width: block.width + pad * 2,
    height: block.height + pad * 2,
    rotation: 0,
    opacity: 1,
    strokeColor: null,
    strokeWidth: 0,
    fillColor: colors.background,
  }
  const originalText = block.lines.map((l) => l.text).join('\n')
  const fontSize = Math.round(block.size * 10) / 10
  const draft: TextElement = {
    ...TEXT_DEFAULTS,
    id: newElementId(),
    pageId: page.ref.id,
    x: block.x,
    y: 0,
    width: 0,
    height: 0,
    text: originalText,
    fontFamily: family,
    fontSize,
    bold,
    italic,
    color: colors.text,
    lineHeight: block.pitch ? Math.round((block.pitch / fontSize) * 1000) / 1000 : TEXT_DEFAULTS.lineHeight,
    autoWidth: true,
    replaces: { blockKey: block.key, coverId: cover.id, originalText, originalFont: font?.original ?? 'Unknown' },
  }
  // Put the first baseline exactly where the original one is.
  const layout = textLayoutOf(draft)
  const el: TextElement = { ...draft, y: block.lines[0].baseline - (layout.lines[0]?.baseline ?? fontSize * 0.8), width: layout.width, height: layout.height }

  // Must not interleave with another gesture (e.g. an open text box).
  editorActions.stopEditing()
  editorActions.beginGesture()
  editorActions.addTransient(cover)
  editorActions.addTransient(el)
  editorActions.startEditing(el.id)
}

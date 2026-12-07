import { cssFont, faceMetrics } from '../fonts/fontCatalog'
import { isFontLoaded, useFontStore } from '../fonts/fontLoader'
import { layoutText, type MeasureEm, type TextLayout } from './textLayout'
import type { FontFamilyId, TextElement } from '../../types/elements'

const REF_SIZE = 1000 // measure at a large size, then scale: avoids rounding in small sizes
let ctx: CanvasRenderingContext2D | null = null
const cache = new Map<string, number>()
let cacheVersion = -1

function context(): CanvasRenderingContext2D {
  if (!ctx) {
    ctx = document.createElement('canvas').getContext('2d')!
    // Must match the editor's CSS and pdf-lib: no kerning, no ligatures.
    ctx.fontKerning = 'none'
    ;(ctx as unknown as { textRendering: string }).textRendering = 'optimizeSpeed'
  }
  return ctx
}

export function canvasMeasurer(family: FontFamilyId, bold: boolean, italic: boolean): MeasureEm {
  const version = useFontStore.getState().version
  if (version !== cacheVersion) {
    cache.clear()
    cacheVersion = version
  }
  const font = cssFont(family, bold, italic, REF_SIZE)
  return (text) => {
    if (!text) return 0
    const k = `${font}|${text}`
    let w = cache.get(k)
    if (w === undefined) {
      const c = context()
      c.font = font
      w = c.measureText(text).width / REF_SIZE
      if (cache.size > 20000) cache.clear()
      cache.set(k, w)
    }
    return w
  }
}

/** Test hook: lets unit tests run layout without a browser. */
let measurerOverride: ((family: FontFamilyId, bold: boolean, italic: boolean) => MeasureEm) | null = null
export function setMeasurerForTests(m: typeof measurerOverride) {
  measurerOverride = m
}

type TextLayoutProps = Pick<
  TextElement,
  'text' | 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'lineHeight' | 'align' | 'autoWidth' | 'width'
>

const layoutCache = new WeakMap<object, { version: number; layout: TextLayout }>()

/** Layout for a text element (memoised per element object and font-load state). */
export function textLayoutOf(el: TextLayoutProps): TextLayout {
  const version = measurerOverride ? -2 : useFontStore.getState().version
  const hit = layoutCache.get(el)
  if (hit && hit.version === version) return hit.layout
  const m = faceMetrics(el.fontFamily, el.bold, el.italic)
  const measure = (measurerOverride ?? canvasMeasurer)(el.fontFamily, el.bold, el.italic)
  const layout = layoutText(
    {
      text: el.text,
      fontSize: el.fontSize,
      lineHeight: el.lineHeight,
      maxWidth: el.autoWidth ? null : el.width,
      align: el.align,
      ascent: m.ascent,
      descent: m.descent,
    },
    measure,
  )
  layoutCache.set(el, { version, layout })
  return layout
}

export function isTextFontReady(el: Pick<TextElement, 'fontFamily' | 'bold' | 'italic'>) {
  return isFontLoaded(el.fontFamily, el.bold, el.italic)
}

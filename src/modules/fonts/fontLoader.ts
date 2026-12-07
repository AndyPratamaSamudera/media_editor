import { create } from 'zustand'
import { FACE_METRICS, FONT_BY_ID, cssFamily, cssFont, type FaceId, type FaceStyle } from './fontCatalog'
import type { FontFamilyId } from '../../types/elements'

/**
 * Registers the bundled fonts with the browser and tracks which have loaded.
 *
 * The @font-face rules override ascent/descent/line-gap with the values read
 * from the font files, so every browser on every OS places the baseline at
 * the same spot — the one the export engine will use.
 */
export const useFontStore = create<{ version: number }>(() => ({ version: 0 }))

const loaded = new Set<string>()
const pending = new Map<string, Promise<void>>()
let injected = false

const STYLE_DESC: Record<FaceStyle, { weight: number; style: string }> = {
  Regular: { weight: 400, style: 'normal' },
  Bold: { weight: 700, style: 'normal' },
  Italic: { weight: 400, style: 'italic' },
  BoldItalic: { weight: 700, style: 'italic' },
}

export function fontUrl(file: string): string {
  return `${import.meta.env.BASE_URL}fonts/${file}`
}

export function injectFontFaces() {
  if (injected || typeof document === 'undefined') return
  injected = true
  const rules: string[] = []
  for (const [face, styles] of Object.entries(FACE_METRICS) as [FaceId, Record<FaceStyle, (typeof FACE_METRICS)[FaceId][FaceStyle]>][]) {
    for (const [style, m] of Object.entries(styles) as [FaceStyle, (typeof styles)[FaceStyle]][]) {
      const d = STYLE_DESC[style]
      rules.push(`@font-face {
  font-family: "${cssFamily(face)}";
  src: url("${fontUrl(m.file)}") format("truetype");
  font-weight: ${d.weight};
  font-style: ${d.style};
  font-display: block;
  ascent-override: ${(m.ascent * 100).toFixed(4)}%;
  descent-override: ${(m.descent * 100).toFixed(4)}%;
  line-gap-override: 0%;
}`)
    }
  }
  const el = document.createElement('style')
  el.dataset.fonts = 'editor'
  el.textContent = rules.join('\n')
  document.head.appendChild(el)
}

const key = (family: FontFamilyId, bold: boolean, italic: boolean) =>
  `${FONT_BY_ID[family].face}:${bold ? 1 : 0}${italic ? 1 : 0}`

export function isFontLoaded(family: FontFamilyId, bold: boolean, italic: boolean): boolean {
  return loaded.has(key(family, bold, italic))
}

/** Loads a font variant; resolves when the browser can draw and measure with it. */
export function ensureFontLoaded(family: FontFamilyId, bold: boolean, italic: boolean): Promise<void> {
  injectFontFaces()
  const k = key(family, bold, italic)
  if (loaded.has(k)) return Promise.resolve()
  let p = pending.get(k)
  if (!p) {
    p = document.fonts
      .load(cssFont(family, bold, italic, 16))
      .then((faces) => {
        if (!faces.length) throw new Error(`Font ${k} did not load`)
        loaded.add(k)
        useFontStore.setState((s) => ({ version: s.version + 1 }))
      })
      .finally(() => pending.delete(k))
    pending.set(k, p)
  }
  return p
}

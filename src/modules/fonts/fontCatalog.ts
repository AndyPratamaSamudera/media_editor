import type { FontFamilyId } from '../../types/elements'
import metricsJson from './fontMetrics.json'

/** A bundled font file family. */
export type FaceId = 'liberationSans' | 'liberationSerif' | 'liberationMono' | 'carlito' | 'roboto'
export type FaceStyle = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic'

export interface FaceMetrics {
  file: string
  /** Fractions of the em. */
  ascent: number
  descent: number
  underlinePosition: number
  underlineThickness: number
  /** Supported code points as [start, end] ranges. */
  coverage: [number, number][]
}

export const FACE_METRICS = metricsJson as unknown as Record<FaceId, Record<FaceStyle, FaceMetrics>>

export interface FontFamilyDef {
  id: FontFamilyId
  /** Name shown to the user. */
  label: string
  face: FaceId
  /** Human name of the bundled font. */
  faceName: string
  /** Shown when the bundled font is a metric-compatible substitute. */
  substituteNote?: string
}

/**
 * The fonts users can pick. Proprietary fonts cannot be shipped, so each is
 * backed by an open font with identical character widths — line breaks and
 * spacing match the original; letter shapes differ slightly. The same file is
 * used on screen and embedded in the exported PDF.
 */
export const FONT_FAMILIES: FontFamilyDef[] = [
  {
    id: 'arial',
    label: 'Arial',
    face: 'liberationSans',
    faceName: 'Liberation Sans',
    substituteNote: 'Uses Liberation Sans, which has the same character widths as Arial.',
  },
  {
    id: 'helvetica',
    label: 'Helvetica',
    face: 'liberationSans',
    faceName: 'Liberation Sans',
    substituteNote: 'Uses Liberation Sans, which has the same character widths as Helvetica.',
  },
  {
    id: 'times',
    label: 'Times New Roman',
    face: 'liberationSerif',
    faceName: 'Liberation Serif',
    substituteNote: 'Uses Liberation Serif, which has the same character widths as Times New Roman.',
  },
  {
    id: 'courier',
    label: 'Courier New',
    face: 'liberationMono',
    faceName: 'Liberation Mono',
    substituteNote: 'Uses Liberation Mono, which has the same character widths as Courier New.',
  },
  {
    id: 'calibri',
    label: 'Calibri',
    face: 'carlito',
    faceName: 'Carlito',
    substituteNote: 'Uses Carlito, which has the same character widths as Calibri.',
  },
  { id: 'roboto', label: 'Roboto', face: 'roboto', faceName: 'Roboto' },
]

export const FONT_BY_ID = Object.fromEntries(FONT_FAMILIES.map((f) => [f.id, f])) as Record<FontFamilyId, FontFamilyDef>

export function faceStyle(bold: boolean, italic: boolean): FaceStyle {
  return bold ? (italic ? 'BoldItalic' : 'Bold') : italic ? 'Italic' : 'Regular'
}

export function faceMetrics(family: FontFamilyId, bold: boolean, italic: boolean): FaceMetrics {
  return FACE_METRICS[FONT_BY_ID[family].face][faceStyle(bold, italic)]
}

/** CSS font-family name registered for a face. */
export function cssFamily(face: FaceId): string {
  return `OL ${face}`
}

/** Full CSS `font` shorthand for a family/style at a pixel size. */
export function cssFont(family: FontFamilyId, bold: boolean, italic: boolean, sizePx: number): string {
  return `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${sizePx}px "${cssFamily(FONT_BY_ID[family].face)}"`
}

function covered(ranges: [number, number][], cp: number): boolean {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cp < ranges[mid][0]) hi = mid - 1
    else if (cp > ranges[mid][1]) lo = mid + 1
    else return true
  }
  return false
}

/** Characters in `text` the font cannot draw (they would be missing from the exported PDF). */
export function unsupportedCharacters(text: string, family: FontFamilyId, bold: boolean, italic: boolean): string[] {
  const { coverage } = faceMetrics(family, bold, italic)
  const missing = new Set<string>()
  for (const ch of text) {
    if (ch === '\n' || ch === '\r') continue
    if (!covered(coverage, ch.codePointAt(0)!)) missing.add(ch)
  }
  return [...missing]
}

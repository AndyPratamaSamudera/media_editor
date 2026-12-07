/**
 * Text layout shared by the editor and the export engine.
 *
 * Line breaking, alignment, baselines and underline positions are computed
 * here from font metrics — not left to the browser — so the exported PDF
 * draws exactly the lines the user saw. Kerning and ligatures are disabled on
 * screen because pdf-lib does not apply them either.
 */

/** Width of `text` in em units (multiply by font size in points). */
export type MeasureEm = (text: string) => number

export interface LayoutInput {
  text: string
  fontSize: number
  lineHeight: number
  /** null = no wrapping (box grows with its longest line). */
  maxWidth: number | null
  align: 'left' | 'center' | 'right'
  /** Font vertical metrics as fractions of the em. */
  ascent: number
  descent: number
}

export interface LayoutLine {
  text: string
  /** Advance width in points. */
  width: number
  /** Offset of the line start from the box's left edge, in points. */
  x: number
  /** Baseline offset from the box's top edge, in points. */
  baseline: number
}

export interface TextLayout {
  lines: LayoutLine[]
  width: number
  height: number
  /** Height of one line box in points. */
  lineBoxHeight: number
}

/** Smallest width of an auto-width box, so an empty text box stays visible and clickable. */
export const MIN_AUTO_WIDTH_EM = 0.6

export function layoutText(input: LayoutInput, measure: MeasureEm): TextLayout {
  const { fontSize, lineHeight, maxWidth, align } = input
  const widthOf = (s: string) => measure(s) * fontSize
  const raw: string[] = []

  for (const paragraph of input.text.replace(/\r\n?/g, '\n').split('\n')) {
    if (maxWidth === null) raw.push(paragraph)
    else raw.push(...wrapParagraph(paragraph, maxWidth, widthOf))
  }

  const measured = raw.map((t) => {
    const text = t.replace(/\s+$/, '')
    return { text, width: widthOf(text) }
  })
  const contentWidth = measured.reduce((m, l) => Math.max(m, l.width), 0)
  const width = maxWidth ?? Math.max(contentWidth, MIN_AUTO_WIDTH_EM * fontSize)

  const lineBoxHeight = lineHeight * fontSize
  // CSS places the baseline in a line box at half-leading + ascent.
  const halfLeading = (lineBoxHeight - (input.ascent + input.descent) * fontSize) / 2
  const lines = measured.map((l, i) => ({
    text: l.text,
    width: l.width,
    x: align === 'left' ? 0 : align === 'center' ? (width - l.width) / 2 : width - l.width,
    baseline: i * lineBoxHeight + halfLeading + input.ascent * fontSize,
  }))
  return { lines, width, height: lines.length * lineBoxHeight, lineBoxHeight }
}

/** Greedy word wrap; words longer than the line are broken between characters. */
function wrapParagraph(paragraph: string, maxWidth: number, widthOf: (s: string) => number): string[] {
  if (!paragraph) return ['']
  const tokens = paragraph.match(/\s+|\S+/g) ?? []
  const lines: string[] = []
  let line = ''
  for (const token of tokens) {
    const candidate = line + token
    if (/^\s+$/.test(token) || widthOf(candidate.replace(/\s+$/, '')) <= maxWidth) {
      line = candidate
      continue
    }
    if (line.trim()) {
      lines.push(line)
      line = ''
    }
    // Token alone may still be too wide: break it by characters.
    if (widthOf(token) <= maxWidth) {
      line = token
      continue
    }
    let chunk = ''
    for (const ch of Array.from(token)) {
      if (chunk && widthOf(chunk + ch) > maxWidth) {
        lines.push(chunk)
        chunk = ''
      }
      chunk += ch
    }
    line = chunk
  }
  lines.push(line)
  return lines
}

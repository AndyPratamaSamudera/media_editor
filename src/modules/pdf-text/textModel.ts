import type { FontFamilyId } from '../../types/elements'

/**
 * Text that already exists on a page, in page space (points, y down).
 * Built from pdf.js text runs (or OCR words) — pure functions, no pdf.js here.
 */
export interface TextRun {
  str: string
  /** Left edge of the run. */
  x: number
  baseline: number
  width: number
  /** Font size in points. */
  size: number
  /** Ascent/descent as fractions of the size (descent positive, below the baseline). */
  ascent: number
  descent: number
  fontName: string
}

export interface TextLine {
  runs: TextRun[]
  text: string
  x: number
  width: number
  baseline: number
  top: number
  bottom: number
  size: number
  /** Font of the longest run. */
  fontName: string
}

export interface TextBlock {
  /** Stable id within the page (same input → same key). */
  key: string
  lines: TextLine[]
  x: number
  top: number
  width: number
  height: number
  size: number
  fontName: string
  /** Baseline-to-baseline distance, or null for a single line. */
  pitch: number | null
  source: 'pdf' | 'ocr'
}

const isSpace = (s: string) => /^\s*$/.test(s)

/** Groups runs into lines: same baseline (within tolerance), left to right, split at wide gaps (columns). */
export function groupRuns(runs: TextRun[]): TextLine[] {
  const usable = runs.filter((r) => r.size > 0 && Number.isFinite(r.x) && Number.isFinite(r.baseline))
  const sorted = [...usable].sort((a, b) => a.baseline - b.baseline || a.x - b.x)
  // 1. Bands of equal baseline.
  const bands: TextRun[][] = []
  for (const r of sorted) {
    const band = bands[bands.length - 1]
    if (band && Math.abs(band[0].baseline - r.baseline) < Math.min(band[0].size, r.size) * 0.3) band.push(r)
    else bands.push([r])
  }
  // 2. Split each band at column gaps.
  const lines: TextLine[] = []
  for (const band of bands) {
    band.sort((a, b) => a.x - b.x)
    let current: TextRun[] = []
    let right = -Infinity
    const flush = () => {
      const line = makeLine(current)
      if (line) lines.push(line)
      current = []
    }
    for (const r of band) {
      const size = Math.max(r.size, current[0]?.size ?? 0)
      if (current.length && r.x - right > size * 1.5) flush()
      current.push(r)
      right = Math.max(right, r.x + r.width)
    }
    flush()
  }
  return lines
}

function makeLine(runs: TextRun[]): TextLine | null {
  const visible = runs.filter((r) => !isSpace(r.str))
  if (!visible.length) return null
  let text = ''
  let prevRight: number | null = null
  for (const r of runs) {
    if (prevRight !== null && r.x - prevRight > r.size * 0.12 && !/\s$/.test(text) && !/^\s/.test(r.str)) text += ' '
    text += r.str
    prevRight = r.x + r.width
  }
  const x = Math.min(...visible.map((r) => r.x))
  const right = Math.max(...visible.map((r) => r.x + r.width))
  const main = visible.reduce((a, b) => (b.str.length * b.size > a.str.length * a.size ? b : a))
  const baseline = main.baseline
  return {
    runs,
    text: text.replace(/\s+/g, ' ').trim(),
    x,
    width: right - x,
    baseline,
    top: Math.min(...visible.map((r) => r.baseline - r.ascent * r.size)),
    bottom: Math.max(...visible.map((r) => r.baseline + r.descent * r.size)),
    size: main.size,
    fontName: main.fontName,
  }
}

/**
 * Groups lines into paragraph blocks: same font and size, consistent line
 * pitch, aligned or overlapping horizontally. Lines of another column never
 * join because they do not overlap.
 */
export function groupLines(lines: TextLine[], source: TextBlock['source'] = 'pdf'): TextBlock[] {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline || a.x - b.x)
  const open: { lines: TextLine[]; pitch: number | null }[] = []
  const done: { lines: TextLine[]; pitch: number | null }[] = []
  for (const line of sorted) {
    let best: (typeof open)[number] | null = null
    for (const b of open) {
      const last = b.lines[b.lines.length - 1]
      const gap = line.baseline - last.baseline
      const sameStyle = last.fontName === line.fontName && Math.abs(last.size - line.size) <= line.size * 0.08
      const overlaps = line.x < last.x + last.width && line.x + line.width > last.x
      const aligned = Math.abs(line.x - last.x) < line.size * 2
      const pitchOk = gap > line.size * 0.9 && gap < line.size * 1.9 && (b.pitch === null || Math.abs(gap - b.pitch) < line.size * 0.15)
      if (sameStyle && overlaps && aligned && pitchOk) {
        best = b
        break
      }
    }
    if (best) {
      const last = best.lines[best.lines.length - 1]
      best.pitch ??= line.baseline - last.baseline
      best.lines.push(line)
    } else {
      // Blocks that can no longer grow (far above this line) are closed.
      for (let i = open.length - 1; i >= 0; i--) {
        const last = open[i].lines[open[i].lines.length - 1]
        if (line.baseline - last.baseline > last.size * 2) done.push(...open.splice(i, 1))
      }
      open.push({ lines: [line], pitch: null })
    }
  }
  done.push(...open)
  return done
    .map(({ lines: ls, pitch }) => {
      const x = Math.min(...ls.map((l) => l.x))
      const right = Math.max(...ls.map((l) => l.x + l.width))
      const top = Math.min(...ls.map((l) => l.top))
      const bottom = Math.max(...ls.map((l) => l.bottom))
      return {
        key: `${source}:${ls[0].baseline.toFixed(1)}:${ls[0].x.toFixed(1)}`,
        lines: ls,
        x,
        top,
        width: right - x,
        height: bottom - top,
        size: ls[0].size,
        fontName: ls[0].fontName,
        pitch: ls.length > 1 ? pitch : null,
        source,
      }
    })
    .sort((a, b) => a.top - b.top || a.x - b.x)
}

// ── Fonts ─────────────────────────────────────────────────────────────────────

export interface PdfFontInfo {
  /** PostScript / base font name, e.g. "ABCDEF+Calibri-Bold". */
  name: string
  bold?: boolean
  italic?: boolean
  monospace?: boolean
  serif?: boolean
}

export interface FontMatch {
  family: FontFamilyId
  bold: boolean
  italic: boolean
  /** metric: the original font or a metric-compatible one; similar: same style class only. */
  quality: 'metric' | 'similar'
  /** Readable original name without the subset prefix. */
  original: string
}

const FAMILY_PATTERNS: [RegExp, FontFamilyId][] = [
  [/calibri|carlito/, 'calibri'],
  [/helvetica|nimbussans/, 'helvetica'],
  [/arial|arimo|liberationsans/, 'arial'],
  [/times|tinos|liberationserif|nimbusrom/, 'times'],
  [/courier|cousine|liberationmono|nimbusmono/, 'courier'],
  [/roboto/, 'roboto'],
]

export function cleanFontName(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, '').replace(/[,_]/g, '-')
}

export function matchFont(info: PdfFontInfo | null, generic?: string): FontMatch {
  const original = info ? cleanFontName(info.name) : generic || 'Unknown'
  const key = original.toLowerCase().replace(/[\s-]/g, '')
  const bold = !!info?.bold || /bold|black|heavy|semibold|demi/.test(key)
  const italic = !!info?.italic || /italic|oblique/.test(key)
  for (const [re, family] of FAMILY_PATTERNS) if (re.test(key)) return { family, bold, italic, quality: 'metric', original }
  const mono = info?.monospace || generic === 'monospace' || /mono|code|consol/.test(key)
  const serif = info?.serif || generic === 'serif' || /serif|roman|georgia|garamond|cambria|book|minion/.test(key.replace('sans', ''))
  return { family: mono ? 'courier' : serif && !/sans/.test(key) ? 'times' : 'arial', bold, italic, quality: 'similar', original }
}

// ── Colours ───────────────────────────────────────────────────────────────────

export interface PixelRect {
  x: number
  y: number
  width: number
  height: number
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/**
 * Estimates the background (most common colour in a ring just outside the
 * text) and the text colour (the inside pixels most different from it).
 */
export function sampleTextColors(data: Uint8ClampedArray, width: number, height: number, rect: PixelRect, ring = 3): { text: string; background: string } {
  const x0 = Math.max(0, Math.floor(rect.x))
  const y0 = Math.max(0, Math.floor(rect.y))
  const x1 = Math.min(width - 1, Math.ceil(rect.x + rect.width))
  const y1 = Math.min(height - 1, Math.ceil(rect.y + rect.height))
  const at = (x: number, y: number) => (y * width + x) * 4

  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  const addBg = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const i = at(x, y)
    const k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
    const b = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }
    b.n++
    b.r += data[i]
    b.g += data[i + 1]
    b.b += data[i + 2]
    buckets.set(k, b)
  }
  for (let d = 1; d <= ring; d++) {
    for (let x = x0 - d; x <= x1 + d; x++) {
      addBg(x, y0 - d)
      addBg(x, y1 + d)
    }
    for (let y = y0 - d; y <= y1 + d; y++) {
      addBg(x0 - d, y)
      addBg(x1 + d, y)
    }
  }
  let bg = { r: 255, g: 255, b: 255 }
  let bestN = 0
  for (const b of buckets.values()) if (b.n > bestN) [bestN, bg] = [b.n, { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n }]

  const ink: { d: number; r: number; g: number; b: number }[] = []
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = at(x, y)
      const d = Math.abs(data[i] - bg.r) + Math.abs(data[i + 1] - bg.g) + Math.abs(data[i + 2] - bg.b)
      if (d > 90) ink.push({ d, r: data[i], g: data[i + 1], b: data[i + 2] })
    }
  }
  let text = bg.r + bg.g + bg.b > 384 ? '#000000' : '#ffffff'
  if (ink.length) {
    // The core of the glyphs (most different 30 %) — edges are blended with the background.
    ink.sort((a, b) => b.d - a.d)
    const core = ink.slice(0, Math.max(1, Math.ceil(ink.length * 0.3)))
    const sum = core.reduce((s, p) => ({ r: s.r + p.r, g: s.g + p.g, b: s.b + p.b }), { r: 0, g: 0, b: 0 })
    text = hex(sum.r / core.length, sum.g / core.length, sum.b / core.length)
  }
  return { text, background: hex(bg.r, bg.g, bg.b) }
}

// ── Character positions (for text markup) ────────────────────────────────────

/** x positions of the boundaries between characters of a run, proportional to measured widths. */
export function charBoundaries(run: TextRun, measure: (s: string) => number): number[] {
  const total = measure(run.str) || run.str.length || 1
  const out = [run.x]
  for (let i = 1; i <= run.str.length; i++) out.push(run.x + (run.width * (measure(run.str.slice(0, i)) || i)) / total)
  return out
}

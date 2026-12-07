import type { Rect } from '../../types/elements'
import type { Point } from '../pdf-renderer/coordinates'
import { charBoundaries, type TextBlock, type TextLine } from './textModel'

/** Lines in reading order: block by block (columns stay together), top to bottom inside a block. */
export function readingOrder(blocks: TextBlock[]): TextLine[] {
  return blocks.flatMap((b) => b.lines)
}

export interface TextPosition {
  line: number
  x: number
}

/** Nearest text position to a point, or null when the point is not near any text. */
export function positionAt(lines: TextLine[], p: Point, measure: (s: string) => number, maxDistance = Infinity): TextPosition | null {
  let best: { i: number; d: number } | null = null
  lines.forEach((l, i) => {
    const dy = p.y < l.top ? l.top - p.y : p.y > l.bottom ? p.y - l.bottom : 0
    const dx = p.x < l.x ? l.x - p.x : p.x > l.x + l.width ? p.x - (l.x + l.width) : 0
    const d = dy * 3 + dx // prefer the line the pointer is vertically on
    if (!best || d < best.d) best = { i, d }
  })
  if (!best) return null
  const { i, d } = best as { i: number; d: number }
  if (d > maxDistance) return null
  return { line: i, x: snapX(lines[i], p.x, measure) }
}

/** Snaps x to the closest boundary between characters on the line. */
export function snapX(line: TextLine, x: number, measure: (s: string) => number): number {
  let best = line.x
  let bestD = Infinity
  for (const run of line.runs) {
    if (!run.str.trim()) continue
    for (const b of charBoundaries(run, measure)) {
      const d = Math.abs(b - x)
      if (d < bestD) [bestD, best] = [d, b]
    }
  }
  return best
}

/** Rectangles covering the text between two positions (in either order). */
export function selectionRects(lines: TextLine[], a: TextPosition, b: TextPosition): Rect[] {
  const [start, end] = a.line < b.line || (a.line === b.line && a.x <= b.x) ? [a, b] : [b, a]
  const rects: Rect[] = []
  for (let i = start.line; i <= end.line; i++) {
    const l = lines[i]
    const left = i === start.line ? start.x : l.x
    const right = i === end.line ? end.x : l.x + l.width
    if (right - left > 0.5) rects.push({ x: left, y: l.top, width: right - left, height: l.bottom - l.top })
  }
  return rects
}

let ctx: CanvasRenderingContext2D | null = null
/** Rough glyph widths for placing selection boundaries inside a run (scaled to the run's real width anyway). */
export function genericMeasure(s: string): number {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return s.length
  ctx.font = '100px sans-serif'
  return ctx.measureText(s).width
}

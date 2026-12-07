import type { Point } from '../pdf-renderer/coordinates'

/** Pure geometry for lines, arrows and freehand ink, shared by the editor view and the export engine. */

export function lineBounds(x1: number, y1: number, x2: number, y2: number) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
}

/** Snaps the end point to the nearest 45° direction from the start (Shift while drawing). */
export function snapAngle(start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.hypot(dx, dy)
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len }
}

export function arrowHeadLength(strokeWidth: number) {
  return Math.max(7, strokeWidth * 4)
}

/** Triangle at `tip` pointing away from `from`: [tip, left, right]. */
export function arrowHead(from: Point, tip: Point, strokeWidth: number): [Point, Point, Point] {
  const len = arrowHeadLength(strokeWidth)
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  const spread = (27 * Math.PI) / 180
  return [
    tip,
    { x: tip.x - len * Math.cos(angle - spread), y: tip.y - len * Math.sin(angle - spread) },
    { x: tip.x - len * Math.cos(angle + spread), y: tip.y - len * Math.sin(angle + spread) },
  ]
}

/** The visible shaft of a line: shortened under arrow heads so the thick line does not poke through the tip. */
export function lineShaft(a: Point, b: Point, strokeWidth: number, arrowStart: boolean, arrowEnd: boolean): [Point, Point] {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (len === 0) return [a, b]
  const ux = (b.x - a.x) / len
  const uy = (b.y - a.y) / len
  const cut = Math.min(len / 2, arrowHeadLength(strokeWidth) * 0.8)
  return [
    arrowStart ? { x: a.x + ux * cut, y: a.y + uy * cut } : a,
    arrowEnd ? { x: b.x - ux * cut, y: b.y - uy * cut } : b,
  ]
}

/**
 * Smooth SVG path through freehand points (quadratic curves through midpoints).
 * The same curve is drawn into the PDF at export, so view and file match.
 */
export function inkPath(points: number[]): string {
  const n = points.length / 2
  if (n === 0) return ''
  const f = (v: number) => Math.round(v * 100) / 100
  if (n === 1) return `M ${f(points[0])} ${f(points[1])} L ${f(points[0] + 0.01)} ${f(points[1])}`
  if (n === 2) return `M ${f(points[0])} ${f(points[1])} L ${f(points[2])} ${f(points[3])}`
  let d = `M ${f(points[0])} ${f(points[1])}`
  for (let i = 1; i < n - 1; i++) {
    const x = points[i * 2]
    const y = points[i * 2 + 1]
    const mx = (x + points[i * 2 + 2]) / 2
    const my = (y + points[i * 2 + 3]) / 2
    d += ` Q ${f(x)} ${f(y)} ${f(mx)} ${f(my)}`
  }
  d += ` L ${f(points[(n - 1) * 2])} ${f(points[(n - 1) * 2 + 1])}`
  return d
}

/**
 * Turns absolute page-space points into an ink box: bounds padded by half
 * the stroke (so the box encloses the drawn line) and points relative to it.
 */
export function inkFromPoints(abs: number[], strokeWidth: number) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < abs.length; i += 2) {
    minX = Math.min(minX, abs[i])
    maxX = Math.max(maxX, abs[i])
    minY = Math.min(minY, abs[i + 1])
    maxY = Math.max(maxY, abs[i + 1])
  }
  const pad = strokeWidth / 2
  const x = minX - pad
  const y = minY - pad
  const width = maxX - minX + strokeWidth
  const height = maxY - minY + strokeWidth
  const points = abs.map((v, i) => (i % 2 === 0 ? v - x : v - y))
  return { x, y, width, height, points, naturalWidth: width, naturalHeight: height }
}

/** Drops points closer than `minDist` to the previous kept point (keeps the last one). */
export function simplifyPoints(points: number[], minDist: number): number[] {
  if (points.length <= 4) return points
  const out = [points[0], points[1]]
  for (let i = 2; i < points.length - 2; i += 2) {
    const lx = out[out.length - 2]
    const ly = out[out.length - 1]
    if (Math.hypot(points[i] - lx, points[i + 1] - ly) >= minDist) out.push(points[i], points[i + 1])
  }
  out.push(points[points.length - 2], points[points.length - 1])
  return out
}

/**
 * Text markup lines. A markup rect spans a text line from ascender to
 * descender (baseline ≈ 80 % down); these give the line's centre and thickness
 * in page space, shared with the export.
 */
export function markupLine(rect: { y: number; height: number }, kind: 'underline' | 'strikeout') {
  const thickness = Math.max(0.75, rect.height / 14)
  const centre = rect.y + rect.height * (kind === 'underline' ? 0.88 : 0.55)
  return { centre, thickness }
}

export function rectsBounds(rects: { x: number; y: number; width: number; height: number }[]) {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  const right = Math.max(...rects.map((r) => r.x + r.width))
  const bottom = Math.max(...rects.map((r) => r.y + r.height))
  return { x, y, width: right - x, height: bottom - y }
}

import type { Point } from '../pdf-renderer/coordinates'

export interface Box {
  x: number
  y: number
  width: number
  height: number
  /** Degrees, clockwise, about the box centre. */
  rotation: number
}

/** Resize handles: n/s/e/w edges and the four corners. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

const HANDLE_SIGN: Record<Handle, [number, number]> = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
}

export const handleSign = (h: Handle) => HANDLE_SIGN[h]
export const isCorner = (h: Handle) => HANDLE_SIGN[h][0] !== 0 && HANDLE_SIGN[h][1] !== 0

const rad = (deg: number) => (deg * Math.PI) / 180

export function rotatePoint(p: Point, deg: number): Point {
  const c = Math.cos(rad(deg))
  const s = Math.sin(rad(deg))
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

export function center(b: Box): Point {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** The four corners of a (possibly rotated) box in page space: nw, ne, se, sw. */
export function corners(b: Box): Point[] {
  const c = center(b)
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const r = rotatePoint({ x: (sx * b.width) / 2, y: (sy * b.height) / 2 }, b.rotation)
    return { x: c.x + r.x, y: c.y + r.y }
  })
}

/** Axis-aligned bounds of a rotated box. */
export function bounds(b: Box): { x: number; y: number; width: number; height: number } {
  const pts = corners(b)
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** Page-space point -> box-local coordinates (origin at centre, unrotated). */
export function toLocal(b: Box, p: Point): Point {
  const c = center(b)
  return rotatePoint({ x: p.x - c.x, y: p.y - c.y }, -b.rotation)
}

export interface ResizeOptions {
  keepAspectRatio?: boolean
  minWidth?: number
  minHeight?: number
}

/**
 * Resizes a box by dragging `handle` to `pointer` (page space). The opposite
 * edge/corner stays fixed on the page, also for rotated boxes. Never flips.
 */
export function resizeBox(b: Box, handle: Handle, pointer: Point, opts: ResizeOptions = {}): Box {
  const [sx, sy] = HANDLE_SIGN[handle]
  const minW = opts.minWidth ?? 4
  const minH = opts.minHeight ?? 4
  const p = toLocal(b, pointer)
  // Fixed anchor in local coordinates (opposite side; centre line for edges).
  const ax = (-sx * b.width) / 2
  const ay = (-sy * b.height) / 2

  let w = sx ? Math.max(minW, sx * (p.x - ax)) : b.width
  let h = sy ? Math.max(minH, sy * (p.y - ay)) : b.height

  if (opts.keepAspectRatio && b.width > 0 && b.height > 0) {
    const ratio = b.width / b.height
    if (sx && sy) {
      // Corner: follow whichever axis moved proportionally further.
      if (w / b.width > h / b.height) h = w / ratio
      else w = h * ratio
    } else if (sx) {
      h = w / ratio
    } else {
      w = h * ratio
    }
    if (w < minW) {
      w = minW
      h = w / ratio
    }
    if (h < minH) {
      h = minH
      w = h * ratio
    }
  }

  // New centre in local coordinates: anchor + half the new size toward the handle.
  const cx = sx ? ax + (sx * w) / 2 : 0
  const cy = sy ? ay + (sy * h) / 2 : 0
  const offset = rotatePoint({ x: cx, y: cy }, b.rotation)
  const c = center(b)
  return {
    x: c.x + offset.x - w / 2,
    y: c.y + offset.y - h / 2,
    width: w,
    height: h,
    rotation: b.rotation,
  }
}

/** Rotation (degrees, normalised to (-180, 180]) that points the box's top towards `pointer`. */
export function rotationTowards(b: Box, pointer: Point, snap = false): number {
  const c = center(b)
  let deg = (Math.atan2(pointer.y - c.y, pointer.x - c.x) * 180) / Math.PI + 90
  if (snap) deg = Math.round(deg / 15) * 15
  return normalizeRotation(deg)
}

export function normalizeRotation(deg: number): number {
  let r = ((deg % 360) + 360) % 360
  if (r > 180) r -= 360
  // Avoid -0 and float noise like 89.99999.
  r = Math.round(r * 100) / 100
  return r === 0 ? 0 : r
}

/** Keeps the box centre on the page so an element can never be lost off-page. */
export function clampCenterToPage(b: Box, pageWidth: number, pageHeight: number): Box {
  const c = center(b)
  const cx = Math.min(pageWidth, Math.max(0, c.x))
  const cy = Math.min(pageHeight, Math.max(0, c.y))
  return { ...b, x: b.x + (cx - c.x), y: b.y + (cy - c.y) }
}

/**
 * Changes a box's size while keeping its visual top-left corner fixed on the
 * page (matters for rotated boxes, whose rotation centre moves with the size).
 */
export function resizeKeepingTopLeft(b: Box, width: number, height: number): Box {
  const before = corners(b)[0]
  const next = { ...b, width, height }
  const after = corners(next)[0]
  return { ...next, x: next.x + (before.x - after.x), y: next.y + (before.y - after.y) }
}

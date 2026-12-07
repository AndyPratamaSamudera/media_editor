import type { Point } from './coordinates'

/**
 * A rotation the user adds to a page turns the whole page — picture and
 * editing layer — about its centre. Elements keep living in the page space of
 * the unrotated source page ("base" space); only the view is turned. These
 * helpers convert between base space and the turned display, both in points.
 */
export type QuarterTurn = 0 | 90 | 180 | 270

export function normalizeRotation(deg: number): QuarterTurn {
  return ((((Math.round(deg / 90) * 90) % 360) + 360) % 360) as QuarterTurn
}

/** Base page-space point → displayed (turned) page point. */
export function baseToDisplay(p: Point, baseWidth: number, baseHeight: number, rotation: QuarterTurn): Point {
  switch (rotation) {
    case 90:
      return { x: baseHeight - p.y, y: p.x }
    case 180:
      return { x: baseWidth - p.x, y: baseHeight - p.y }
    case 270:
      return { x: p.y, y: baseWidth - p.x }
    default:
      return { x: p.x, y: p.y }
  }
}

/** Displayed (turned) page point → base page-space point. */
export function displayToBase(p: Point, baseWidth: number, baseHeight: number, rotation: QuarterTurn): Point {
  switch (rotation) {
    case 90:
      return { x: p.y, y: baseHeight - p.x }
    case 180:
      return { x: baseWidth - p.x, y: baseHeight - p.y }
    case 270:
      return { x: baseWidth - p.y, y: p.x }
    default:
      return { x: p.x, y: p.y }
  }
}

/** Turns a direction vector (e.g. an arrow-key nudge seen on screen) into base space. */
export function displayVectorToBase(v: Point, rotation: QuarterTurn): Point {
  switch (rotation) {
    case 90:
      return { x: v.y, y: -v.x }
    case 180:
      return { x: -v.x, y: -v.y }
    case 270:
      return { x: -v.y, y: v.x }
    default:
      return { x: v.x, y: v.y }
  }
}

/**
 * Client (screen) point → base page space, given the on-screen rectangle of
 * the displayed page and the workspace scale.
 */
export function clientToBase(
  clientX: number,
  clientY: number,
  pageRect: { left: number; top: number },
  scale: number,
  baseWidth: number,
  baseHeight: number,
  rotation: QuarterTurn,
): Point {
  const display = { x: (clientX - pageRect.left) / scale, y: (clientY - pageRect.top) / scale }
  return displayToBase(display, baseWidth, baseHeight, rotation)
}

/** CSS placement of the base-space layer inside the displayed page box (scaled pixels). */
export function layerTransform(baseWidth: number, baseHeight: number, rotation: QuarterTurn, scale: number) {
  const w = baseWidth * scale
  const h = baseHeight * scale
  // Rotate about the layer's own centre, then shift it so it fills the (possibly swapped) host box.
  const swap = rotation === 90 || rotation === 270
  const dx = swap ? (h - w) / 2 : 0
  const dy = swap ? (w - h) / 2 : 0
  return {
    width: w,
    height: h,
    transform: rotation ? `translate(${dx}px, ${dy}px) rotate(${rotation}deg)` : undefined,
  }
}

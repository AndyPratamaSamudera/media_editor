/**
 * Coordinate system
 * =================
 *
 * Four spaces exist in this editor. Every conversion between them goes through
 * this module — never compute positions from raw screen coordinates elsewhere.
 *
 * 1. PDF user space      Points (1/72 in). Origin bottom-left of the MediaBox,
 *                        y grows UP, page /Rotate NOT applied. This is what
 *                        pdf-lib draws in at export time.
 *
 * 2. Page space          Points. Origin top-left of the page *as the user sees
 *    (canonical)         it*: CropBox applied, intrinsic /Rotate applied, y grows
 *                        DOWN. Every editing element is stored in this space, so
 *                        stored positions are independent of zoom and device.
 *                        It equals pdf.js' viewport at scale 1 (`viewport.transform`
 *                        maps PDF user space -> page space).
 *
 * 3. Workspace (CSS px)  Page space multiplied by `scale`, relative to the page's
 *                        top-left corner on screen. scale = zoom * CSS_UNITS, so
 *                        "100 %" means the document's true physical size.
 *
 * 4. Canvas pixels       Workspace * outputScale (devicePixelRatio, capped for
 *                        memory). Only the renderer cares about this.
 */

/** Affine matrix [a, b, c, d, e, f] as used by PDF and Canvas: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Matrix = readonly [number, number, number, number, number, number]

export interface Point {
  x: number
  y: number
}

/** CSS pixels per PDF point at 100 % zoom (96 dpi / 72 dpi). */
export const CSS_UNITS = 96 / 72

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export function multiply(m1: Matrix, m2: Matrix): Matrix {
  // Result applies m2 first, then m1 (same convention as pdf.js Util.transform).
  const [a1, b1, c1, d1, e1, f1] = m1
  const [a2, b2, c2, d2, e2, f2] = m2
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ]
}

export function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  if (Math.abs(det) < 1e-12) throw new Error('Matrix is not invertible')
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

export function applyToPoint(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }
}

/** Zoom level (1 = 100 %) to the CSS px-per-point scale used for layout and rendering. */
export function zoomToScale(zoom: number): number {
  return zoom * CSS_UNITS
}

export function scaleToZoom(scale: number): number {
  return scale / CSS_UNITS
}

/** Page space -> workspace CSS px (relative to the page's top-left corner). */
export function pageToWorkspace(p: Point, scale: number): Point {
  return { x: p.x * scale, y: p.y * scale }
}

/** Workspace CSS px (relative to the page's top-left corner) -> page space. */
export function workspaceToPage(p: Point, scale: number): Point {
  return { x: p.x / scale, y: p.y / scale }
}

/**
 * Pointer event -> page space. `pageRect` is the page element's
 * getBoundingClientRect(); this stays correct under scrolling and zoom.
 */
export function clientToPage(
  clientX: number,
  clientY: number,
  pageRect: { left: number; top: number },
  scale: number,
): Point {
  return workspaceToPage({ x: clientX - pageRect.left, y: clientY - pageRect.top }, scale)
}

/**
 * Builds the PDF user space -> page space matrix for a page, given its view
 * box ([x0, y0, x1, y1], usually the CropBox) and its /Rotate value.
 * This mirrors pdf.js' PageViewport at scale 1 with no offset, so it can be
 * used where pdf.js is unavailable (e.g. inside the export engine) and is
 * verified against pdf.js in the unit tests.
 */
export function pdfToPageMatrix(viewBox: readonly number[], rotation: number): Matrix {
  const [x0, y0, x1, y1] = viewBox
  const centerX = (x0 + x1) / 2
  const centerY = (y0 + y1) / 2
  const rot = ((rotation % 360) + 360) % 360

  let rotateA: number, rotateB: number, rotateC: number, rotateD: number
  switch (rot) {
    case 90:
      ;[rotateA, rotateB, rotateC, rotateD] = [0, 1, 1, 0]
      break
    case 180:
      ;[rotateA, rotateB, rotateC, rotateD] = [-1, 0, 0, 1]
      break
    case 270:
      ;[rotateA, rotateB, rotateC, rotateD] = [0, -1, -1, 0]
      break
    case 0:
      ;[rotateA, rotateB, rotateC, rotateD] = [1, 0, 0, -1]
      break
    default:
      throw new Error(`Page rotation must be a multiple of 90, got ${rotation}`)
  }

  // The view box centre maps to the centre of the displayed page.
  const offsetCanvasX = rotateA === 0 ? Math.abs(centerY - y0) : Math.abs(centerX - x0)
  const offsetCanvasY = rotateA === 0 ? Math.abs(centerX - x0) : Math.abs(centerY - y0)
  return [
    rotateA,
    rotateB,
    rotateC,
    rotateD,
    offsetCanvasX - rotateA * centerX - rotateC * centerY,
    offsetCanvasY - rotateB * centerX - rotateD * centerY,
  ]
}

/** Page space -> PDF user space matrix (what the export engine needs). */
export function pageToPdfMatrix(viewBox: readonly number[], rotation: number): Matrix {
  return invert(pdfToPageMatrix(viewBox, rotation))
}

/** Size of the page as displayed (rotation applied), in points. */
export function displaySize(viewBox: readonly number[], rotation: number): { width: number; height: number } {
  const w = Math.abs(viewBox[2] - viewBox[0])
  const h = Math.abs(viewBox[3] - viewBox[1])
  const swap = ((rotation % 360) + 360) % 180 === 90
  return swap ? { width: h, height: w } : { width: w, height: h }
}

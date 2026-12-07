import type { ImageCrop, ImageElement } from '../../types/elements'
import { rotatePoint } from '../pdf-editor/geometry'

/**
 * Cropping hides part of an image without changing its bytes: `crop` holds
 * the fractions cut off each side of the full image, and the element box is
 * the part that stays visible. The editor and the export both draw the full
 * image and clip it to the box, so they match exactly.
 */
export const NO_CROP: ImageCrop = { left: 0, top: 0, right: 0, bottom: 0 }

/** At least this fraction of the image stays visible in each direction. */
export const MIN_VISIBLE = 0.05

export const cropOf = (el: ImageElement): ImageCrop => el.crop ?? NO_CROP
export const isCropped = (el: ImageElement) => Boolean(el.crop && (el.crop.left || el.crop.top || el.crop.right || el.crop.bottom))

/** The full (uncropped) image in the element's unrotated frame, in page space. */
export function fullImageRect(el: ImageElement) {
  const c = cropOf(el)
  const width = el.width / (1 - c.left - c.right)
  const height = el.height / (1 - c.top - c.bottom)
  return { x: el.x - c.left * width, y: el.y - c.top * height, width, height }
}

export function clampCrop(c: ImageCrop): ImageCrop {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0))
  let { left, top, right, bottom } = { left: clamp01(c.left), top: clamp01(c.top), right: clamp01(c.right), bottom: clamp01(c.bottom) }
  const max = 1 - MIN_VISIBLE
  if (left + right > max) [left, right] = left >= right ? [max - right, right] : [left, max - left]
  if (top + bottom > max) [top, bottom] = top >= bottom ? [max - bottom, bottom] : [top, max - top]
  return { left: Math.max(0, left), top: Math.max(0, top), right: Math.max(0, right), bottom: Math.max(0, bottom) }
}

/**
 * Patch that changes the crop while the image itself stays where it is on the
 * page (also when the element is rotated): only the visible window changes.
 */
export function cropPatch(el: ImageElement, next: ImageCrop): Pick<ImageElement, 'crop' | 'x' | 'y' | 'width' | 'height'> {
  const c = clampCrop(next)
  const prev = cropOf(el)
  const full = fullImageRect(el)
  const width = full.width * (1 - c.left - c.right)
  const height = full.height * (1 - c.top - c.bottom)
  // Movement of the box centre in the element's own (unrotated) frame.
  const local = {
    x: (full.width * (c.left - prev.left) - full.width * (c.right - prev.right)) / 2,
    y: (full.height * (c.top - prev.top) - full.height * (c.bottom - prev.bottom)) / 2,
  }
  const d = rotatePoint(local, el.rotation)
  const cx = el.x + el.width / 2 + d.x
  const cy = el.y + el.height / 2 + d.y
  const none = !c.left && !c.top && !c.right && !c.bottom
  return { crop: none ? undefined : c, x: cx - width / 2, y: cy - height / 2, width, height }
}

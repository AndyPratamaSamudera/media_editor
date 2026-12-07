import { jpegOrientation } from './exif'
import { addAsset, type ImageAsset } from './assetStore'

/** An image ready to embed (PNG or JPEG, upright, size-capped), not yet registered as an asset. */
export type PreparedImage = Omit<ImageAsset, 'id' | 'url'>
import { formatBytes } from '../../utils/format'

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024
/** Longest side kept as-is; larger images are scaled down to protect memory. */
export const MAX_IMAGE_SIDE = 4096
export const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'

export class ImageImportError extends Error {}

type Kind = 'png' | 'jpeg' | 'webp'

/** Identifies the format from the bytes, not the file name. */
export function sniffImage(b: Uint8Array): Kind | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (
    b.length >= 12 &&
    String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' &&
    String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP'
  )
    return 'webp'
  return null
}

/**
 * Prepares an image for placement. The result is always PNG or JPEG (the
 * formats PDF can embed). Images are kept byte-for-byte when possible, so no
 * quality is lost; they are re-encoded only when:
 *  - WebP (converted: PNG if it has transparency, otherwise high-quality JPEG),
 *  - JPEG with an EXIF rotation (rotation applied, so the PDF matches the screen),
 *  - larger than MAX_IMAGE_SIDE (scaled down).
 */
export async function importImageFile(file: File): Promise<ImageAsset> {
  return addAsset(await prepareImage(file))
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new ImageImportError(`"${file.name}" is ${formatBytes(file.size)}. Images up to ${formatBytes(MAX_IMAGE_BYTES)} are supported.`)
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniffImage(bytes)
  if (!kind) {
    throw new ImageImportError(`"${file.name}" is not a supported image. Please use PNG, JPG or WebP.`)
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: `image/${kind}` }), { imageOrientation: 'from-image' })
  } catch {
    throw new ImageImportError(`"${file.name}" could not be decoded. The file may be damaged.`)
  }

  try {
    const tooLarge = Math.max(bitmap.width, bitmap.height) > MAX_IMAGE_SIDE
    const rotated = kind === 'jpeg' && jpegOrientation(bytes) !== 1
    const name = file.name

    if (!tooLarge && !rotated && kind !== 'webp') {
      return {
        blob: new Blob([bytes], { type: `image/${kind}` }),
        mime: kind === 'png' ? 'image/png' : 'image/jpeg',
        width: bitmap.width,
        height: bitmap.height,
        name,
      }
    }

    const scale = tooLarge ? MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height) : 1
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, w, h)

    const keepPng = kind === 'png' || (kind === 'webp' && hasTransparency(ctx, w, h))
    const mime = keepPng ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92))
    canvas.width = canvas.height = 0
    if (!blob) throw new ImageImportError(`"${file.name}" could not be converted.`)
    return { blob, mime, width: w, height: h, name }
  } finally {
    bitmap.close()
  }
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
  return false
}

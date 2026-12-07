import { estimatePaperWhite, hasTransparency, opaqueBounds, padBounds, whiteToAlpha } from './imageProcessing'

export interface ImageJob {
  blob: Blob
  removeBackground: boolean
  trim: boolean
}

export interface ImageJobResult {
  blob: Blob
  width: number
  height: number
  /** Whether the SOURCE image already had transparency. */
  sourceHadTransparency: boolean
  /** False when trimming/background removal left nothing visible. */
  hasContent: boolean
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
type MakeCanvas = (w: number, h: number) => AnyCanvas

async function toBlob(canvas: AnyCanvas): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/png' })
  const blob = await new Promise<Blob | null>((r) => (canvas as HTMLCanvasElement).toBlob(r, 'image/png'))
  if (!blob) throw new Error('PNG encoding failed')
  return blob
}

/** Shared by the worker and the main-thread fallback. Output is always PNG. */
export async function runImageJob(job: ImageJob, makeCanvas: MakeCanvas): Promise<ImageJobResult> {
  const bitmap = await createImageBitmap(job.blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const { width, height } = bitmap
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const image = ctx.getImageData(0, 0, width, height)
  const sourceHadTransparency = hasTransparency(image.data)

  if (job.removeBackground) {
    whiteToAlpha(image.data, { paperWhite: estimatePaperWhite(image.data) })
    ctx.putImageData(image, 0, 0)
  }

  let out: AnyCanvas = canvas
  let outW = width
  let outH = height
  // Bounds are needed to trim, and to tell whether background removal left anything.
  const b = job.trim || job.removeBackground ? opaqueBounds(image.data, width, height) : { x: 0, y: 0, width, height }
  const hasContent = b !== null
  if (job.trim) {
    if (b) {
      const p = padBounds(b, Math.round(Math.max(b.width, b.height) * 0.02) + 2, width, height)
      if (p.width < width || p.height < height) {
        out = makeCanvas(p.width, p.height)
        const octx = out.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
        octx.drawImage(canvas as CanvasImageSource, -p.x, -p.y)
        outW = p.width
        outH = p.height
      }
    }
  }
  return { blob: await toBlob(out), width: outW, height: outH, sourceHadTransparency, hasContent }
}

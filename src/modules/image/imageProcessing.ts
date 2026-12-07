/**
 * Pixel operations for signatures and stamps. Pure functions on RGBA data,
 * shared by the Web Worker and the main-thread fallback (and unit tests).
 */

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** True if any pixel is not (almost) fully opaque. */
export function hasTransparency(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true
  return false
}

/**
 * Brightness of the paper: the median of each pixel's brightest channel.
 * Paper dominates a scanned signature or stamp, so the median lands on it,
 * even when it is off-white or slightly grey from the camera. Returns 255
 * for dark images (no paper to remove).
 */
export function estimatePaperWhite(data: Uint8ClampedArray): number {
  const hist = new Uint32Array(256)
  let n = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    hist[Math.max(data[i], data[i + 1], data[i + 2])]++
    n++
  }
  if (!n) return 255
  let acc = 0
  for (let v = 0; v < 256; v++) {
    acc += hist[v]
    if (acc >= n / 2) return v < 140 ? 255 : v
  }
  return 255
}

export interface WhiteToAlphaOptions {
  /** Paper brightness (0–255); pixels this bright become fully transparent. */
  paperWhite: number
  /** Darkness (0–1) treated as paper noise and removed. */
  cleanup?: number
}

/**
 * "Colour to alpha" against white paper. Each pixel is treated as ink of some
 * colour laid over paper with some coverage; the coverage becomes alpha and
 * the ink colour is recovered. Anti-aliased edges stay smooth and coloured ink
 * (blue pen, red stamp) keeps its colour — unlike a hard white threshold.
 * Modifies `data` in place.
 */
export function whiteToAlpha(data: Uint8ClampedArray, { paperWhite, cleanup = 0.12 }: WhiteToAlphaOptions) {
  const pw = Math.max(1, paperWhite)
  for (let i = 0; i < data.length; i += 4) {
    const r = Math.min(1, data[i] / pw)
    const g = Math.min(1, data[i + 1] / pw)
    const b = Math.min(1, data[i + 2] / pw)
    const coverage = 1 - Math.min(r, g, b)
    const alpha = coverage <= cleanup ? 0 : (coverage - cleanup) / (1 - cleanup)
    if (alpha <= 0) {
      data[i + 3] = 0
      continue
    }
    // observed = coverage * ink + (1 - coverage) * white  →  solve for ink.
    const k = 1 - coverage
    data[i] = Math.round(((r - k) / coverage) * 255)
    data[i + 1] = Math.round(((g - k) / coverage) * 255)
    data[i + 2] = Math.round(((b - k) / coverage) * 255)
    data[i + 3] = Math.round(alpha * data[i + 3])
  }
}

/** Smallest rectangle containing every pixel with alpha above `threshold`, or null if none. */
export function opaqueBounds(data: Uint8ClampedArray, width: number, height: number, threshold = 8): Bounds | null {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const row = y * width * 4
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/** Grows bounds by `pad` pixels, clamped to the image. */
export function padBounds(b: Bounds, pad: number, width: number, height: number): Bounds {
  const x = Math.max(0, b.x - pad)
  const y = Math.max(0, b.y - pad)
  return { x, y, width: Math.min(width, b.x + b.width + pad) - x, height: Math.min(height, b.y + b.height + pad) - y }
}

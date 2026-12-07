import { createTrackedObjectUrl, onRelease } from '../privacy/resourceRegistry'

/**
 * Image data used by elements, kept in memory only. Elements refer to assets
 * by id, so history snapshots and duplicates never copy image bytes. Assets
 * live until the document is closed (undo may bring an element back).
 */
export interface ImageAsset {
  id: string
  /** Bytes as they will be embedded: always PNG or JPEG. */
  blob: Blob
  mime: 'image/png' | 'image/jpeg'
  /** Pixel size, orientation already applied. */
  width: number
  height: number
  url: string
  name: string
}

const assets = new Map<string, ImageAsset>()
let unregister: (() => void) | null = null
let counter = 0

export function addAsset(data: Omit<ImageAsset, 'id' | 'url'>): ImageAsset {
  if (!unregister) {
    unregister = onRelease(() => {
      assets.clear() // object URLs are revoked by the registry
      unregister = null
    })
  }
  const asset: ImageAsset = { ...data, id: `asset-${++counter}`, url: createTrackedObjectUrl(data.blob) }
  assets.set(asset.id, asset)
  return asset
}

export function getAsset(id: string): ImageAsset | undefined {
  return assets.get(id)
}

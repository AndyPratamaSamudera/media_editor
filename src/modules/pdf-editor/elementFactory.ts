import type { ImageElement, TextElement } from '../../types/elements'
import type { Point } from '../pdf-renderer/coordinates'
import type { ImageAsset } from '../image/assetStore'
import { newElementId } from '../../stores/editorStore'
import { textLayoutOf } from '../text-editor/measure'

export const TEXT_DEFAULTS: Omit<TextElement, 'id' | 'pageId' | 'x' | 'y' | 'width' | 'height' | 'text'> = {
  type: 'text',
  rotation: 0,
  opacity: 1,
  fontFamily: 'arial',
  fontSize: 14,
  bold: false,
  italic: false,
  underline: false,
  color: '#000000',
  backgroundColor: null,
  align: 'left',
  lineHeight: 1.2,
  autoWidth: true,
}

/** A new empty text box whose first line is vertically centred on the click point. */
export function createTextElement(pageId: string, at: Point, style: Partial<TextElement> = {}): TextElement {
  const base = { ...TEXT_DEFAULTS, ...style, id: newElementId(), pageId, x: at.x, y: at.y, width: 0, height: 0, text: '' }
  const layout = textLayoutOf(base)
  return { ...base, y: at.y - layout.lineBoxHeight / 2, width: layout.width, height: layout.height }
}

/**
 * A new image centred on `at`, at its natural size (96 dpi) but no larger than
 * half the page in either direction.
 */
export function createImageElement(
  pageId: string,
  asset: ImageAsset,
  at: Point,
  page: { width: number; height: number },
  role: ImageElement['role'] = 'image',
): ImageElement {
  const natural = { width: asset.width * 0.75, height: asset.height * 0.75 }
  const fit = Math.min(1, (page.width * 0.5) / natural.width, (page.height * 0.5) / natural.height)
  const width = natural.width * fit
  const height = natural.height * fit
  return {
    id: newElementId(),
    type: 'image',
    role,
    pageId,
    assetId: asset.id,
    x: at.x - width / 2,
    y: at.y - height / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
    keepAspectRatio: true,
  }
}

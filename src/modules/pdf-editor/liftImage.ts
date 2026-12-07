import type { ImageElement } from '../../types/elements'
import type { DisplayPage } from '../../types/pages'
import type { PageImage } from '../pdf-content/pageImages'
import { editorActions, newElementId } from '../../stores/editorStore'
import { useViewStore } from '../../stores/viewStore'
import { addAsset } from '../image/assetStore'
import { toast } from '../../stores/toastStore'

let busy = false

/**
 * Turns an image of the original page into a normal image element at the
 * same place. The page no longer draws it; the export draws the original
 * image object at the element's position (no quality loss while the image is
 * not edited).
 */
export async function liftPageImage(page: DisplayPage, img: PageImage, pageNumber: number) {
  if (busy || page.ref.lifted?.includes(img.drawIndex)) return
  busy = true
  try {
    const { imagePixels } = await import('../pdf-content/pageImages')
    const px = await imagePixels(page.ref.docId, page.ref.sourceIndex, img.drawIndex)
    const asset = addAsset({ blob: px.blob, mime: 'image/png', width: px.width, height: px.height, name: `Image from page ${pageNumber}` })
    const el: ImageElement = {
      id: newElementId(),
      type: 'image',
      role: 'image',
      pageId: page.ref.id,
      assetId: asset.id,
      origin: { drawIndex: img.drawIndex, assetId: asset.id },
      keepAspectRatio: true,
      ...img.box,
      opacity: 1,
    }
    editorActions.stopEditing()
    editorActions.liftImage(page.ref.id, img.drawIndex, el)
    useViewStore.setState({ activeTool: 'select' })
  } catch (error) {
    console.warn('Taking the image out failed', (error as Error)?.name)
    toast('This image could not be taken out of the page.', 'error')
  } finally {
    busy = false
  }
}

/** Static facts about one page of the original document. */
export interface PageInfo {
  /** 0-based index in the original document. */
  index: number
  /** Displayed width in points (CropBox, /Rotate applied). */
  width: number
  /** Displayed height in points (CropBox, /Rotate applied). */
  height: number
  /** Intrinsic /Rotate of the page: 0, 90, 180 or 270. */
  rotation: number
  /** View box in PDF user space [x0, y0, x1, y1] (CropBox ∩ MediaBox). */
  view: [number, number, number, number]
}

export interface DocumentMeta {
  fileName: string
  fileSize: number
  pageCount: number
  pdfVersion: string | null
  title: string | null
  encrypted: boolean
}

import type { PageInfo } from './pdf'

/** A page of the edited document: which source page it shows, and how the user turned it. */
export interface PageRef {
  id: string
  /** Source document ('main' = the opened file; others are inserted PDFs). */
  docId: string
  /** 0-based page index in the source document. */
  sourceIndex: number
  /** Rotation added by the user, clockwise. */
  rotation: 0 | 90 | 180 | 270
  /**
   * Images taken out of the page's own content to become movable elements:
   * ordinals of their `Do` draws (see pdf-content/contentStream.ts). They are
   * not drawn in place any more — on screen and in the exported file.
   */
  lifted?: number[]
}

/** A page as laid out in the editor. */
export interface DisplayPage {
  ref: PageRef
  source: PageInfo
  /** Page-space size (source page, before user rotation) — the space elements live in. */
  baseWidth: number
  baseHeight: number
  /** On-screen size in points (after user rotation). */
  width: number
  height: number
}

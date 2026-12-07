/**
 * Editing elements. All geometry is in PAGE SPACE of the element's page
 * (points, y down, origin at the page's top-left as the source PDF displays it:
 * CropBox + the PDF's own /Rotate applied; see coordinates.ts). A rotation the
 * USER adds to a page is applied around the whole layer, so elements never need
 * to change when a page is turned.
 *
 * (x, y) is the top-left of the UNROTATED box; `rotation` (degrees, clockwise)
 * turns it about its centre.
 */
export type ElementId = string

interface BaseElement {
  id: ElementId
  /** Stable id of the page (survives reordering). */
  pageId: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  /** 0..1 */
  opacity: number
}

export type FontFamilyId = 'arial' | 'helvetica' | 'times' | 'courier' | 'calibri' | 'roboto'
export type TextAlign = 'left' | 'center' | 'right'

export interface TextElement extends BaseElement {
  type: 'text'
  text: string
  fontFamily: FontFamilyId
  /** Points. */
  fontSize: number
  bold: boolean
  italic: boolean
  underline: boolean
  /** #rrggbb */
  color: string
  /** #rrggbb or null for transparent. */
  backgroundColor: string | null
  align: TextAlign
  /** Multiple of fontSize. */
  lineHeight: number
  /** Box grows with its longest line (no wrapping). Resizing the width turns it off. */
  autoWidth: boolean
  /** Set when this text replaces text that exists in the PDF (it sits on a cover). */
  replaces?: { blockKey: string; coverId: ElementId; originalText: string; originalFont: string }
}

/** Images, signatures and stamps. */
/** Fractions (0..1) of the full image cut off each side. */
export interface ImageCrop {
  left: number
  top: number
  right: number
  bottom: number
}

export interface ImageElement extends BaseElement {
  type: 'image'
  role: 'image' | 'signature' | 'stamp'
  assetId: string
  keepAspectRatio: boolean
  /** Hidden parts of the image; the element box is the visible part. */
  crop?: ImageCrop
  /**
   * Set for an image taken out of the original page ("lifted"): which image
   * draw of the page's own content it was (see PageRef.lifted), and the asset
   * made from it. While the element still shows that asset, the export draws
   * the original image object again (no re-encoding).
   */
  origin?: { drawIndex: number; assetId: string }
  /**
   * Set for a picture of an area of the page made by "Move area": the
   * whiteout left at the old place. Picture and cover belong together.
   */
  area?: { coverId: ElementId }
}

/**
 * Rectangles and ellipses. `whiteout` and `text-cover` are opaque rectangles
 * that hide content VISUALLY — what lies underneath is still in the file.
 * `redaction` marks an area for secure removal: at export the page is
 * re-created as an image with the area filled, so nothing underneath survives.
 */
export interface ShapeElement extends BaseElement {
  type: 'shape'
  shape: 'rect' | 'ellipse'
  role: 'shape' | 'whiteout' | 'text-cover' | 'redaction'
  strokeColor: string | null
  /** Points; the stroke is drawn inside the box. */
  strokeWidth: number
  fillColor: string | null
}

/** Straight line or arrow. Endpoints are authoritative; x/y/width/height mirror their bounds. */
export interface LineElement extends BaseElement {
  type: 'line'
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  strokeWidth: number
  arrowStart: boolean
  arrowEnd: boolean
}

/** Freehand drawing. Points are in the coordinate space of naturalWidth × naturalHeight and scale with the box. */
export interface InkElement extends BaseElement {
  type: 'ink'
  /** Flat [x0, y0, x1, y1, …]. */
  points: number[]
  naturalWidth: number
  naturalHeight: number
  color: string
  strokeWidth: number
  /** Highlighter pen: multiplies with the page so text stays readable. */
  highlighter: boolean
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Highlight / underline / strikethrough over text. Rects cover the text line boxes; not movable. */
export interface MarkupElement extends BaseElement {
  type: 'markup'
  kind: 'highlight' | 'underline' | 'strikeout'
  rects: Rect[]
  color: string
}

/** Sticky note: an icon on the page holding a comment. */
export interface NoteElement extends BaseElement {
  type: 'note'
  text: string
  color: string
}

export type EditorElement = TextElement | ImageElement | ShapeElement | LineElement | InkElement | MarkupElement | NoteElement
export type ElementType = EditorElement['type']

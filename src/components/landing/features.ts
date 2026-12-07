import {
  FileStack,
  Highlighter,
  ImagePlus,
  PenLine,
  Stamp,
  Type,
  TextCursorInput,
  Eraser,
  Download,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react'

export interface Feature {
  icon: LucideIcon
  title: string
  description: string
  /**
   * Whether the feature is usable in the current build. The landing page labels
   * unavailable ones "Coming soon" — we never advertise what does not work yet.
   */
  available: boolean
}

export const FEATURES: Feature[] = [
  {
    icon: ZoomIn,
    title: 'Accurate viewing',
    description: 'Crisp rendering at any zoom, true page sizes, portrait and landscape, page thumbnails.',
    available: true,
  },
  {
    icon: Type,
    title: 'Add text',
    description: 'Type anywhere on a page. Choose font, size, colour and alignment; move, resize and rotate freely.',
    available: true,
  },
  {
    icon: TextCursorInput,
    title: 'Edit existing text',
    description: 'Click text in the PDF to retype it in a matching font. The original is covered, not deleted. Scanned pages can be read with OCR.',
    available: true,
  },
  {
    icon: PenLine,
    title: 'Signatures',
    description: 'Draw or upload your signature, then move, resize and rotate it precisely.',
    available: true,
  },
  {
    icon: Stamp,
    title: 'Company stamps',
    description: 'Place your organisation’s stamp or logo with adjustable size and transparency.',
    available: true,
  },
  {
    icon: ImagePlus,
    title: 'Images',
    description: 'Insert PNG, JPG and WebP images, or move the images already in your PDF; resize, rotate, crop and layer them without losing quality.',
    available: true,
  },
  {
    icon: Highlighter,
    title: 'Annotate',
    description: 'Highlight, underline, draw, add shapes, arrows and sticky notes.',
    available: true,
  },
  {
    icon: Eraser,
    title: 'Whiteout & redaction',
    description: 'Cover content visually, or redact it: redaction permanently removes what lies underneath from the downloaded file.',
    available: true,
  },
  {
    icon: FileStack,
    title: 'Organise pages',
    description: 'Reorder, rotate, delete, duplicate, insert pages from other PDFs, and download just the pages you pick.',
    available: true,
  },
  {
    icon: Download,
    title: 'Free download',
    description: 'Preview and download the finished PDF instantly. No watermark, no account, no payment.',
    available: true,
  },
]

# Architecture

## Principles
1. **Client-side only.** pdf.js renders, pdf-lib exports. No backend. pdf.js assets (CMaps,
   fonts, wasm decoders) are served from our own origin (`scripts/copy-pdfjs-assets.mjs`), so opening a
   document causes no third-party request (asserted by the e2e test).
2. **The original upload is immutable.** `documentSession.ts` keeps the uploaded bytes; pdf.js receives a
   copy (it transfers/detaches buffers to its worker). Export will start from these original bytes and
   overlay edits, never re-render the document to images.
3. **Edits are data, not pixels.** Elements will be stored as structured objects in page space; the canvas
   is only a picture of the page.

## Coordinate system (`src/modules/pdf-renderer/coordinates.ts`)
| Space | Units / origin | Used by |
|---|---|---|
| PDF user space | pt, bottom-left of MediaBox, y up, no /Rotate | pdf-lib at export |
| **Page space** (canonical) | pt, top-left of the page *as displayed* (CropBox + /Rotate applied), y down | every stored element |
| Workspace | CSS px = page space × `scale` (`scale = zoom × 96/72`, so 100 % = physical size) | DOM layout, pointer input |
| Canvas | workspace × outputScale (DPR, capped by `MAX_CANVAS_PIXELS`) | renderer only |

`pdfToPageMatrix(view, rotation)` equals pdf.js' `viewport.transform` at scale 1; its inverse
(`pageToPdfMatrix`) is what export will use. Unit tests check it against pdf.js *and* against the
CropBox/rotation pdf-lib reports for the same file (rotations 0/90/180/270, offset crop boxes). The e2e test
checks rendered marker pixels on such pages at several zoom levels.

**Open decision for Phase 4:** when users rotate pages, elements stored in page space must be transformed
with the page (or stored pre-user-rotation). Decide before page management lands.

## Rendering
- `layout.ts` computes every page's box arithmetically from page sizes → no DOM measurement, O(log n)
  visibility queries, and exact zoom anchoring (the document point under the cursor stays fixed; anchor is
  held for a whole wheel/pinch gesture so rounding does not accumulate).
- Only pages within one viewport of the visible area are mounted (≈3–6 canvases for any document length).
- Pages render into an off-DOM canvas that is swapped in when complete; on zoom the old bitmap is stretched
  until the new one is ready (no white flash). Unmounted pages free their canvas and pdf.js page caches.
- `renderScheduler.ts`: priority queue (visible > prefetch > thumbnail), 2 concurrent jobs.
- Thumbnails are encoded to small JPEG object URLs and their canvases freed.

## Editing (Phase 2)
**Element model** (`src/types/elements.ts`): text and image elements in page space — `(x, y)` is the
unrotated box's top-left, `rotation` turns it about its centre. Text boxes derive their size from the text
layout, so everything reads geometry through `elementBox()`.

**Editing layer: DOM, not Konva.** One absolutely positioned layer per mounted page, above the canvas.
Text editing uses a native `<textarea>` overlaid with identical font/size/rotation (caret, IME,
spellcheck, accessibility for free); text stays vector-sharp at any zoom; browser hit-testing handles
rotated elements. Handles and the resize/rotate maths (`pdf-editor/geometry.ts`, unit-tested: opposite
corner stays fixed for any rotation, no flipping, aspect lock) are ours. Elements are clipped to the page
like in the PDF; the selection frame is not.

**What you see is what will export (text).**
- Every font is a real file; the same file is used for CSS `@font-face` and (Phase 5) pdf-lib embedding.
- `@font-face` overrides ascent/descent/line-gap with values read from the font by fontkit → identical
  baselines on every browser/OS; the export uses the same numbers.
- Line breaking, alignment, baselines and underline position are computed by `text-editor/textLayout.ts`
  (pure, measurer injected) — not by the browser. Kerning and ligatures are off on screen because pdf-lib
  applies neither. A unit test runs the layout with pdf-lib's own measurements for every font/style.
- Characters a font cannot draw are detected from the font's cmap and flagged in the properties panel.

**History** (`history/history.ts`, `stores/editorStore.ts`): snapshots of the element array (structural
sharing; image bytes live in `image/assetStore.ts`). Gestures (drag, resize, rotate, a typing session)
record one entry; numeric/colour/slider changes coalesce by key within 1 s. Max 200 entries. A new empty
text box that is left empty disappears without a history entry.

**Images** (`image/imageImport.ts`): type sniffed from bytes (SVG refused); PNG/JPEG kept byte-for-byte;
WebP → PNG (if transparent) or JPEG 0.92; JPEG with EXIF rotation re-encoded upright (pdf-lib would embed
it sideways); longest side capped at 4096 px. Placed at natural size (96 dpi), max half the page.

## Signatures & stamps (Phase 3)
- They are `ImageElement`s with `role: 'signature' | 'stamp'` — same handles, history and (later) export
  path as images. Defaults: signature 150 pt wide (≈53 mm), stamp 113 pt on the long side (≈40 mm).
- **Drawing** (`signature/strokes.ts`, `SignaturePad`): pointer events incl. coalesced events; width from
  stylus pressure, or from speed for mouse/touch; quadratic smoothing. Exported at 4× the pad resolution
  as a transparent PNG cropped to the ink.
- **Upload clean-up** (`image/imageProcessing.ts`, pure + unit-tested): paper brightness = median of
  each pixel's brightest channel; "colour to alpha" against that paper — coverage becomes alpha and the
  ink colour is recovered, so anti-aliased edges stay smooth and blue/red ink keeps its colour; then
  trim to the ink. On by default only for images without transparency. Runs in a Web Worker
  (`workers/imageProcessing.worker.ts`, OffscreenCanvas) with a main-thread fallback. Also offered as an
  undoable action on any placed image.
- **Session library** (`signature/signatureLibrary.ts`): signatures/stamps made this session can be
  placed again; memory only, cleared on close together with the worker.
- **Honesty**: dialogs and the properties panel state that these are images — not certified digital
  signatures — and must be authorised. No "generate a signature from a typed name".

## Pages, annotations, existing text, OCR (Phase 4)
- **Page model** (`types/pages.ts`, `stores/editorStore.ts`): the document is a list of `PageRef
  {id, docId, sourceIndex, rotation}`. Elements reference the stable `pageId`, so reordering never touches
  them. Page list and elements are one undo snapshot `{elements, pages}`; every page operation is one step.
  `documentRegistry.ts` holds every source PDF (the opened file as `main`, plus inserted PDFs) with its
  pdf.js proxy and untouched bytes, for rendering now and for the export engine.
- **User rotation** turns a whole page *frame* — the bitmap of the unrotated source page and the editing
  layer together (`pageRotation.ts: layerTransform`). Elements stay in the source page's space;
  pointer input goes through `clientToBase`, arrow-key nudges through `displayVectorToBase`. Turning
  needs no re-render, and CSS blending (highlighter) works because canvas and elements share one stacking
  context. Thumbnails are rendered turned (cache key: source page + rotation).
- **Annotations** are elements: `shape` (rect/ellipse; roles `shape`, `whiteout`, `text-cover`), `line`
  (endpoints authoritative; arrow heads), `ink` (points normalised to the box; constant stroke width when
  resized), `markup` (highlight/underline/strikeout rectangles over detected text lines), `note`.
  Geometry used by both view and (future) export lives in `pdf-editor/shapes.ts`. While a creation tool is
  active, existing elements ignore the pointer.
- **Existing text** (`pdf-text/`): `pageText.ts` reads pdf.js text runs in page space; `textModel.ts`
  (pure) groups runs into lines (column gaps split) and lines into blocks (same font/size, steady pitch,
  overlapping), matches fonts from pdf.js font objects (`commonObjs`: name, bold/italic, serif/mono) to a
  bundled font — "metric" when the family is known, else "similar" — and samples text/background colour
  from the rendered bitmap. `replaceText.ts` adds an opaque `text-cover` in the background colour plus a
  `TextElement` with `replaces` metadata on the original first baseline, as one undo step. **The original
  text stays in the file underneath** (the UI says so). Rotated/vertical runs are not offered.
- **OCR** (`ocr/ocr.ts`): Tesseract.js, LSTM only, `cacheMethod: 'none'`, worker/core/models self-hosted.
  Renders the source page at 300 dpi (capped by `MAX_CANVAS_PIXELS`), maps word boxes back to page space
  and feeds them through the same grouping, so OCR text is editable and markable like PDF text. The worker
  is terminated when the document closes.

## Export (Phase 5, `src/modules/export/`)
`buildPdf.ts` is environment-agnostic (unit-tested in Node); `exportService.ts` supplies the browser parts
(fonts fetched from our origin, image asset bytes, text layout with the screen's measurements, pdf.js
rendering). pdf-lib + fontkit are loaded only when the user exports.

1. **Load sources** (`loadSource.ts`) from the untouched upload bytes. pdf-lib cannot read encrypted files,
   so for those we drive pdf-lib's parser ourselves: pass 1 reads the trailer and `/Encrypt`, pass 2
   decrypts every string and stream *before* object streams are unpacked (Standard handler R2–R6:
   RC4 40/128, AES-128, AES-256; `crypto/` holds MD5, RC4 and AES — WebCrypto is used for SHA-2 only).
   The password typed at open time (kept in memory with the source) or the empty password is used. Tested
   against files written by pypdf (independent implementation) and Ghostscript (object streams).
2. **Pages** (`pdfStructure.ts`): inherited attributes are materialised, then a new flat page tree is
   built in the user's order. Original page objects are reused; repeats are shallow duplicates (content
   and resources shared, annotations copied, form widgets not); inserted pages are copied with
   `copyPages`. `/Rotate` = source rotation + user rotation.
3. **Edits** are written in page space under one `cm` with `pageToPdfMatrix(view, sourceRotation)`, after
   the original content wrapped in `q … Q`. Text uses the same layout lines/baselines as the screen with
   the same font files (embedded, subset, with ToUnicode → selectable/searchable). Images keep their
   bytes. Opacity uses a transparency group (fades the element as a whole, like CSS); the highlighter uses
   `/BM /Multiply`. Resource dictionaries are copied before additions, so shared ones are never modified.
   Notes become `/Text` annotations, markup becomes `/Highlight` `/Underline` `/StrikeOut` with QuadPoints;
   both carry appearance streams drawn with the editor's geometry.
4. **Nothing deleted survives**: references to pages that are not in the output (links, bookmarks,
   named destinations) are cut, form fields without a remaining widget are removed, and unreachable
   objects are garbage-collected — pdf-lib would otherwise write them all back.
5. **Secure redaction**: pages with redaction boxes (and, if the user ticks it, whiteout/edited-text covers)
   are rendered by pdf.js from the intermediate PDF *without annotations* at 300 dpi (capped by
   `MAX_CANVAS_PIXELS`), the boxes are filled on whole pixels, and the page content is replaced by that
   image (PNG or JPEG, whichever is smaller). Original annotations and fields over a box are removed, the
   structure tree (which can repeat text as /ActualText) is dropped, then the user's own additions are
   drawn on top as vectors. In the editor, redactions are therefore drawn beneath other elements.
6. **Fallback**: a source pdf-lib cannot read at all is exported as page images rendered by pdf.js
   (reported in the preview).

The preview renders the generated bytes with pdf.js, so it shows the file, not the editor. The e2e test
compares feature positions (by colour) between the editor and the exported file on rotated and cropped
pages (≤ 1.3 pt), and checks the downloaded file in Node (text, rotation, annotations, removed content).

## Quality & optimisation (Phase 6)
- **Measured first** (`tests/e2e/perf.mjs`, PerformanceObserver long tasks). Scrolling the 1,202-page
  manual caused 16 long tasks (up to 75 ms): the thumbnail list kept 1,202 items mounted, re-rendered
  them on every page change and called `scrollIntoView` (full layout). The list is now virtualised
  (precomputed offsets, ~1,500 px overscan) and scrolls itself arithmetically: 0 long tasks. Export long
  tasks are ≤ ~0.2 s for that file, so the export stays on the main thread (no worker).
- **Thumbnails show the edits**: the page's elements are drawn over the cached bitmap with the same
  `ElementView` in a `decorative` mode (no ids, no interaction), so they match the download.
- **Turned pages** (`pdf-editor/displayGeometry.ts`): an element's box is converted to the displayed
  page (centre turned with the page, page turn added to its rotation). The properties panel shows and
  edits X/Y/rotation in that frame, and new text, images, signatures and stamps are created upright as
  seen (stored with rotation −turn).
- **Image crop** (`image/crop.ts`): `crop` stores the fractions hidden on each side; the element box is
  the visible window. Editor and export both draw the full image and clip it to the box; changing the
  crop keeps the image fixed on the page (also when rotated). The hidden parts stay inside the image in
  the file (the panel says so).
- **Touch**: on `pointer: coarse` handles are 16 px with a ~40 px invisible hit area; below 1024 px the
  properties panel opens as a bottom sheet from the selection's context bar.
- **Matrices** (`tests/unit/exportMatrix.test.ts`): 6 families × 4 styles exported and read back
  (text, embedded subset per file, baseline and advance width within 0.05 pt; missing glyphs reported);
  page geometries: 1-inch and 200-inch pages, a banner, MediaBox with positive/negative origin, offset
  CropBox + /Rotate 90, /Rotate −90, inherited MediaBox, source + user rotation combined.
- **Fixed along the way**: number fields committed twice on Enter (two undo steps) and committed on
  Escape instead of discarding; the new text box got focus a frame late (first keystrokes lost in WebKit);
  a press with the markup tool before the page text was read was silently ignored (now explained).

## Layers and images of the original PDF

**Layer groups** (`pdf-editor/layers.ts`). Paint order on a page, bottom to top: the original page
content → redactions → objects (text, images, signatures, stamps, shapes, lines, ink — in element-array
order) → comments & markup. Comments/markup are PDF annotations, which every viewer draws above page
content, so the editor draws them above too; redactions are applied first. Reordering
(`editorStore.reorder` / `moveLayer`) only moves an element within its group and reuses the group's own
slots in the element array, so elements on other pages keep their positions. `paintOrder()` is used by
the page, the thumbnails and the Layers panel (`sidebar/LayersPanel.tsx`), and matches the export.

**Why only text and images.** A PDF page is a list of drawing commands, not objects. Text is "edited" by
covering it and drawing new text (Phase 4). An image, however, is one command (`/Name Do`) that paints a
whole image object — so it can genuinely be moved:
- `pdf-content/contentStream.ts` tokenises the page's top-level content stream (strings, hex, dicts,
  arrays, inline images) and tracks `q`/`Q`/`cm` to find each `Do` with its matrix (`drawIndex` = n-th
  `Do` on the page).
- `pageContent.ts` (pdf-lib) resolves which draws are images (inherited resources included) and converts
  the matrix to an element box; skewed/mirrored placements, stencil masks and tiny (< 6 pt) images are
  not offered.
- Clicking one (`ImageBlocksOverlay`, edit tool) adds an image element with `origin {drawIndex, assetId}`
  and records the draw in `PageRef.lifted`. The editor shows the page from a one-page pdf-lib copy with
  those draws removed (`pageImages.liftedPageSource`, cached per set); the element's pixels come from
  pdf.js rendering a one-image PDF, so colour spaces, filters and soft masks match the page.
- Export (`buildPdf`): `cutDraws` writes a new content stream for that page without those `Do`s (shared
  streams are never modified), and the element draws the **original image object** again while its asset
  is unchanged — no re-encoding, no duplicate image data. Undo restores the draw.

**Move area** (`pdf-editor/moveArea.ts`, tool `move-area`). For content that is not one object (tables,
vector drawings, text with lines): the dragged rectangle of the page's own content is rendered by pdf.js
(lifted images excluded, annotations disabled, transparent background) at 3 px/pt; covers and redactions
already on the page are painted into the picture so hidden content does not reappear; an empty area is
refused. The result is an image element with `area {coverId}` plus a whiteout at the old place, committed
as one step (`editorStore.moveArea`: cover at the bottom of the page's objects, picture on top). Picture and
cover are deleted together, like replacement text and its cover. Because the cover is an ordinary
whiteout, "remove the original under covers" at download removes the original content too.
pdf.js renders into an opaque context when given a canvas, so snapshots (and lifted-image pixels) pass
their own `canvasContext` to keep transparency.

## Privacy / resource lifetime
`privacy/resourceRegistry.ts` tracks object URLs and cleanup callbacks. `closeDocument()` (also on
`pagehide`) destroys the pdf.js document/worker, clears the render queue, revokes URLs, drops the original
bytes. Nothing is written to storage. Logs carry error codes only, never document content.

## Security
`isEvalSupported: false` (blocks the font-eval exploit class, e.g. CVE-2024-4367), XFA and scripting off,
files validated by extension/MIME + `%PDF-` signature + size limit before parsing.

## State
Zustand: `documentStore` (status, meta), `editorStore` (pages, elements, selection, history),
`viewStore` (zoom, fit mode, current page, tool + tool options, panels), `pageTextStore`, `ocrStore`.
pdf.js proxies and bytes live outside React state in `documentRegistry.ts`.

## Known limitations / follow-ups
- **Whiteout and text covers hide content visually only**, unless the user ticks "remove the original"
  when downloading (or uses Redact). The UI says so at each step.
- Redacted pages become images: their original text can no longer be selected or searched (no OCR layer
  is added), and the file grows. Bookmark titles and document properties (title, author) are kept —
  they are not page content; check them if they could contain redacted text.
- The export is never encrypted (pdf-lib cannot write encryption); the dialog says so for protected
  originals. Owner-password restrictions are reported. Editing invalidates existing digital signatures
  (reported).
- Duplicated pages do not repeat form fields; widgets of inserted PDFs keep their appearance but are not
  joined to the main document's form.
- Export runs on the main thread: a 1,200-page manual takes ~2.3 s with freezes of up to ~0.2 s behind
  the progress screen. Much larger files (or many redacted pages) will freeze longer; a worker would need
  text layout and pdf.js rendering moved off the main thread too.
- Editing existing text replaces whole blocks with a bundled font. Fonts other than the five families are
  approximated ("similar font"); rotated or vertical text is not editable; a substitute that is wider than
  the original can run past the cover.
- Text markup needs a text layer (or OCR first); character positions inside a run are approximated
  proportionally.
- Inserting password-protected PDFs is refused with a message (opening them as the main file works).
- Single selection only; elements cannot be dragged from one page to another (delete + re-add).
- While editing a fixed-width text box, the textarea wraps with the browser's algorithm; the committed
  text uses ours. They agree except in rare edge cases (visible only while typing).
- Image crop is numeric (percent per side) — there are no crop handles on the page. Cropped-away pixels
  remain in the embedded image.
- Elements added *before* a page is turned turn with it (they belong to the page); only new ones are
  placed upright.
- The signature library does not survive closing the document (deliberate: nothing is persisted).
- Opening reads all page dictionaries up front for sizes (~0.9 s to the first page for a 1,200-page
  manual) — acceptable, so not made progressive.
- Embedded font subsets are named `Name-1234` (pdf-lib) rather than the `ABCDEF+Name` convention; viewers
  do not care, strict PDF/A validators may.
- Cross-browser coverage is a smoke test in Playwright's Firefox and WebKit builds on Linux, not real
  Safari/iOS devices.
- Moving images of the original PDF: images inside form XObjects, inline images (`BI … EI`), stencil
  masks and skewed or mirrored placements are not offered. A clipping path that cropped the image on the
  page is not kept once it is moved (the whole image is shown). Tables, lines and vector graphics are not
  objects in a PDF; they can only be moved as a picture with Move area.
- Move area: the moved content becomes an image (not selectable/searchable text); the cover is white, so on
  a coloured background change the whiteout colour; annotations (links, form fields, comments) in the area
  stay where they are.
- Pages turned by the user are shown up to ~1.5 pt off at non-round zoom levels (e.g. "Fit page" = 78 %)
  because the page bitmap is not a whole number of pixels; at 50/75/100 % it is exact, and the downloaded
  file is never affected.
- UI primitives are hand-written in shadcn style (no Radix yet); adopt shadcn/Radix when menus/popovers
  grow in Phase 2.

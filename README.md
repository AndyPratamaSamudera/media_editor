# OpenLeaf PDF — free, private, in-browser PDF editor

Upload a PDF, edit it visually, download it. No account, no paywall, no watermark.
Documents are processed entirely in the browser; nothing is uploaded.

> `OpenLeaf PDF` is a placeholder product name — change `APP_NAME` in `src/config.ts`.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 Foundation | Landing page, upload & validation, rendering, workspace, zoom, navigation, thumbnails | **Done** |
| 2 Core editing | Text & image elements, selection, move/resize/rotate, properties, undo/redo, shortcuts | **Done** |
| 3 Signatures & stamps | Draw / upload signatures, stamps, white-background removal, session reuse | **Done** |
| 4 Advanced | Existing-text editing, OCR fallback, annotations, page management | **Done** |
| 5 Export | pdf-lib export, preview, download, secure redaction, extract pages | **Done** |
| 6 QA & optimisation | Performance, compatibility, mobile polish, image crop, test matrices | **Done** |
| + Layers & PDF images | Layers panel per page (reorder by drag or arrows); images already in the PDF can be moved, resized, rotated or deleted | **Done** |
| + Move area | Drag a box around anything on the page (a table, a drawing) and move it as a picture | **Done** |

**Layers** (left sidebar → *Layers* tab) lists everything placed on the current page, top first. Drag a row
or use the arrows to decide what is on top — e.g. keep a stamp above a signature. Comments and highlights
always stay above, and redactions below, because that is how they are written into the file.

**Images of the original PDF**: choose *Edit PDF text & images* and click an image with an orange outline.
It becomes a normal object; moving it really moves it in the file (the original image data is reused —
no quality loss, no leftover copy at the old place). Tables, lines and vector drawings are not objects in a
PDF and cannot be moved this way (see the architecture notes) — use **Move area** (shortcut M) for them:
drag a box around e.g. a table; it becomes a picture (216 dpi, transparent background) you can move, and the
old place is covered in white. Honest caveats, also shown in the app: the moved text can no longer be
selected or searched, and the original stays in the file under the cover unless you tick *Remove the
original under edited text and whiteout* when downloading.

**Download** (toolbar, or Ctrl+S) builds the edited PDF in the browser tab with pdf-lib, shows a preview
rendered from the generated file, and downloads it — no watermark, nothing uploaded. Selected pages can be
downloaded on their own (Pages panel → "Download only these pages"). Tools that are not built yet appear **disabled and labelled "coming soon"** in the UI and on the landing page (see `available` flags in `src/components/landing/features.ts` and `src/components/sidebar/ToolRail.tsx`).

## Scripts

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # typecheck + production build
npm test             # unit tests (vitest)
npm run test:e2e     # real-Chrome checks against the production build (run `npm run build` first)
node tests/e2e/make-fixtures.mjs   # regenerate test PDFs (needs Ghostscript for the encrypted one)
python tests/fixtures/crypto/make-encrypted.py   # regenerate RC4/AES test files (needs pypdf + cryptography)
```

`test:e2e` uses `/usr/bin/google-chrome` (override with `CHROME_PATH`) and two public PDFs from
`/usr/share/doc` as real-world samples (override with `LARGE_PDF`, `TEXT_PDF`); they are skipped if absent.
Screenshots and the exported test PDFs land in `test-results/`. `ONLY=phase5` / `ONLY=phase6` /
`ONLY=objects npm run test:e2e` runs just those checks (`objects` = layers and moving images of the PDF).

```bash
npx playwright-core install firefox webkit   # once
node tests/e2e/smoke.mjs     # core flow in Chromium, Firefox and WebKit (BROWSERS=webkit to pick)
node tests/e2e/perf.mjs      # open / scroll / export timings and main-thread long tasks
```

## Browser support

Tested with Playwright on Linux: the full suite in Chrome, and a smoke test (open, render, edit text /
image / shape, export and verify the file, password-protected file, phone viewport with touch) in each
engine:

| Engine | Version tested | Result |
|---|---|---|
| Chromium (Google Chrome) | 156 | Full suite 197/197, smoke 7/7 |
| Firefox (Gecko) | 159 | Smoke 7/7 |
| WebKit (Safari's engine) | 27.2 | Smoke 7/7 |

WebKit on Linux is close to, but not the same as, Safari on macOS/iOS; real Safari and real phones were
not tested. Requires a current browser with ES2022, `OffscreenCanvas` and Web Workers.

## Performance (measured, Chrome, this machine)

| File | Opens (first page visible) | Freezes while scrolling | Export | Longest freeze during export |
|---|---|---|---|---|
| 19-page spec, 0.1 MB | 0.9 s | none | 1.2 s | 0.12 s |
| 1,202-page manual, 9.6 MB | 0.9 s | none | 2.3 s | 0.2 s |

Only the pages and thumbnails near the view are mounted (≈ 3 pages, ≈ 20 thumbnails), so memory stays
around 40 MB of JS heap for the 1,202-page file. pdf.js, pdf-lib (+ fontkit) and Tesseract load only when
needed; the landing page loads ~140 kB of gzipped JS.

`npm run assets` (run automatically before `dev`/`build`) copies pdf.js and Tesseract runtime files into
`public/pdfjs` and `public/tesseract`, so the app never loads code or OCR models from a CDN.

## OCR

Pages without a text layer (scans) can be recognised with [Tesseract.js](https://github.com/naptha/tesseract.js)
(Apache-2.0), LSTM engine, English + Indonesian `best_int` models (~4 MB, downloaded from this site the
first time OCR runs, not cached in storage). Recognition runs in a Web Worker in the tab.

## Fonts

Users pick familiar names; each is backed by a bundled open font with identical character widths
(the same file on screen and embedded in the PDF — every family and style is exported and read back in
the unit tests, with positions and widths within 0.05 pt of the editor):

| Shown as | Bundled font | License |
|---|---|---|
| Arial, Helvetica | Liberation Sans | OFL 1.1 |
| Times New Roman | Liberation Serif | OFL 1.1 |
| Courier New | Liberation Mono | OFL 1.1 |
| Calibri | Carlito | OFL 1.1 |
| Roboto | Roboto 3 (static) | OFL 1.1 |

Files and licenses are in `public/fonts/`. After changing fonts run `npm run fonts` to regenerate
`src/modules/fonts/fontMetrics.json` (metrics + character coverage, read with fontkit).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for design decisions.

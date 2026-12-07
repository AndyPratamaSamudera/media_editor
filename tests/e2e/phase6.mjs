// Phase 6 — consistency, large files and mobile.
//
// Thumbnails show edits; on a page the user turned, new text and images are
// upright and the position fields follow the turned page; image crop matches
// between editor and exported file; the thumbnail list stays small and smooth
// on a 1,000-page file; and a complete edit → export works on a phone.
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { MEASURE, t, setZoom, goTo, fillField, setColor, pageToClient, drag, downloadFrom, editorBoxes, previewBoxes, inspectPdf } from './phase5.mjs'

const GREEN = '#0f8a3c'
const MAGENTA = '#b0128f'
const ORANGE = '#f08c00'
const TEXT = '#1f6feb'
const MM = 72 / 25.4

export async function runPhase6Tests({ browser, BASE, FIX, SHOTS, check, consoleErrors, LARGE_PDF }) {
  await desktopChecks({ browser, BASE, FIX, SHOTS, check, consoleErrors })
  if (LARGE_PDF && existsSync(LARGE_PDF)) await largeFileChecks({ browser, BASE, SHOTS, check, consoleErrors, LARGE_PDF })
  else check('Large-file thumbnail checks (skipped: file not found)', true)
  await mobileChecks({ browser, BASE, FIX, SHOTS, check, consoleErrors })
}

async function desktopChecks({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))
  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  await setZoom(page, '100%')

  // ── Thumbnails show what is placed on the page ────────────────────────────
  await page.click('[data-testid="tool-shapes"]')
  await page.click('[data-testid="shape-rect"]')
  await setColor(page, 'tool-color', GREEN)
  await fillField(page, 'tool-width', '8')
  await drag(page, await pageToClient(page, 0, 300, 300), await pageToClient(page, 0, 450, 420))
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-thumb="0"] [data-thumb-edits="1"]')
  await page.waitForSelector('[data-thumb="0"] img')
  const thumb = await thumbBoxes(page, 0, [t('rect', GREEN, 90)], 595.28)
  const r = thumb.rect
  // At thumbnail size (132 px wide) a pixel is 4.5 pt: allow two.
  check(
    'Thumbnail shows the rectangle drawn on the page, in the same place',
    r && Math.abs(r.x0 - 300) < 9 && Math.abs(r.y0 - 300) < 9 && Math.abs(r.x1 - 450) < 9 && Math.abs(r.y1 - 420) < 9,
    r ? `thumbnail box ${[r.x0, r.y0, r.x1, r.y1].map((v) => v.toFixed(0)).join(', ')} pt (drawn at 300, 300, 450, 420)` : 'not found',
  )

  // ── Turned page: new things are upright, fields follow the turned page ───
  await page.click('[data-thumb="0"] button')
  await page.click('[data-testid="page-rotate-right"]')
  await page.waitForSelector('[data-page-index="0"][data-page-rotation="90"][data-render-state="done"]')
  await page.waitForSelector('[data-thumb="0"] [data-thumb-edits="1"]')
  await page.keyboard.press('Escape')

  await page.click('[data-testid="tool-text"]')
  const at = await pageToClient(page, 0, 300, 200)
  await page.mouse.click(at.x, at.y)
  await page.waitForSelector('[data-testid="text-editor"]')
  await page.keyboard.type('Upright 6')
  await page.keyboard.press('Escape')
  await fillField(page, 'font-size', '20')
  await setColor(page, 'text-color', TEXT)
  await fillField(page, 'pos-x', '30')
  await fillField(page, 'pos-y', '40')
  const textEl = await selectedScreenBox(page, 0)
  check(
    'Text added on a turned page is upright, and X/Y are measured on the page as shown',
    (await page.inputValue('[data-testid="rotation"]')) === '0' && textEl.width > textEl.height * 3 && Math.abs(textEl.x - 30 * MM) < 0.6 && Math.abs(textEl.y - 40 * MM) < 0.6,
    `rotation field ${await page.inputValue('[data-testid="rotation"]')}°, on-screen box at ${textEl.x.toFixed(2)}, ${textEl.y.toFixed(2)} pt (expected ${(30 * MM).toFixed(2)}, ${(40 * MM).toFixed(2)}), ${textEl.width.toFixed(0)}×${textEl.height.toFixed(0)} pt`,
  )
  await page.keyboard.press('Escape')

  // Two-colour image, 200×100 px: left half magenta, right half orange.
  const png = await page.evaluate(async ([a, b]) => {
    const c = new OffscreenCanvas(200, 100)
    const ctx = c.getContext('2d')
    ctx.fillStyle = a
    ctx.fillRect(0, 0, 100, 100)
    ctx.fillStyle = b
    ctx.fillRect(100, 0, 100, 100)
    const blob = await c.convertToBlob({ type: 'image/png' })
    return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
  }, [MAGENTA, ORANGE])
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await chooser.setFiles({ name: 'halves.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]')
  await fillField(page, 'pos-x', '120')
  await fillField(page, 'pos-y', '90')
  const imgBox = await selectedScreenBox(page, 0)
  check(
    'Image added on a turned page is upright',
    (await page.inputValue('[data-testid="rotation"]')) === '0' && Math.abs(imgBox.width - 150) < 0.6 && Math.abs(imgBox.height - 75) < 0.6,
    `${imgBox.width.toFixed(1)}×${imgBox.height.toFixed(1)} pt on screen`,
  )

  // ── Crop: the image stays put, only the visible part changes ──────────────
  const halves = [t('magenta', MAGENTA, 40), t('orange', ORANGE, 40)]
  const before = await editorBoxes(page, 0, halves)
  await fillField(page, 'crop-left', '25')
  await fillField(page, 'crop-right', '10')
  await fillField(page, 'crop-top', '20')
  const after = await editorBoxes(page, 0, halves)
  const W = 150
  const H = 75
  const dev = (a, b) => Math.abs(a - b)
  const cropErr = Math.max(
    dev(after.magenta.x0, before.magenta.x0 + 0.25 * W),
    dev(after.magenta.x1, before.magenta.x1),
    dev(after.orange.x0, before.orange.x0),
    dev(after.orange.x1, before.orange.x1 - 0.1 * W),
    dev(after.magenta.y0, before.magenta.y0 + 0.2 * H),
    dev(after.orange.y1, before.orange.y1),
  )
  const cropped = await selectedScreenBox(page, 0)
  check(
    'Cropping hides the chosen part while the rest of the image stays in place',
    cropErr < 0.6 && Math.abs(cropped.width - 0.65 * W) < 0.6 && Math.abs(cropped.height - 0.8 * H) < 0.6,
    `max deviation ${cropErr.toFixed(2)} pt; visible box ${cropped.width.toFixed(1)}×${cropped.height.toFixed(1)} pt`,
  )
  await page.screenshot({ path: join(SHOTS, 'phase6-crop.png') })

  // Undo restores the uncropped image in one step per change.
  await page.keyboard.press('Escape')
  for (let i = 0; i < 3; i++) await page.click('[data-testid="undo"]')
  const undone = await editorBoxes(page, 0, halves)
  check(
    'Undo restores the crop',
    dev(undone.magenta.x0, before.magenta.x0) < 0.6 && dev(undone.orange.x1, before.orange.x1) < 0.6,
    `magenta ${JSON.stringify(undone.magenta)} vs ${JSON.stringify(before.magenta)}; labels ${await page.getAttribute('[data-testid="undo"]', 'aria-label')}`,
  )
  for (let i = 0; i < 3; i++) await page.click('[data-testid="redo"]')

  // A typed value is committed once (one undo step), and Escape discards it.
  await page.click('[data-page-index="0"] [data-element-type="image"]')
  const undoBefore = await page.getAttribute('[data-testid="undo"]', 'aria-label')
  const bottomBefore = await page.inputValue('[data-testid="crop-bottom"]')
  await page.fill('[data-testid="crop-bottom"]', '30')
  await page.press('[data-testid="crop-bottom"]', 'Escape')
  const afterEscape = await page.inputValue('[data-testid="crop-bottom"]')
  await fillField(page, 'crop-bottom', '5')
  await page.click('[data-testid="undo"]')
  check(
    'Number fields: Escape discards what was typed, Enter commits it as one undo step',
    afterEscape === bottomBefore && (await page.inputValue('[data-testid="crop-bottom"]')) === bottomBefore && (await page.getAttribute('[data-testid="undo"]', 'aria-label')) === undoBefore,
    `after Escape "${afterEscape}", after Enter + one undo "${await page.inputValue('[data-testid="crop-bottom"]')}"`,
  )

  // ── Export: same positions in the file; text upright on the turned page ──
  const targets = [t('text', TEXT, 60), t('magenta', MAGENTA, 40), t('orange', ORANGE, 40), t('rect', GREEN, 60)]
  const onScreen = await editorBoxes(page, 0, targets)
  await page.click('[data-testid="download"]')
  await page.click('[data-testid="export-create"]')
  await page.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  const inFile = await previewBoxes(page, 0, targets, [841.89, 792, 612, 350, 430, 595.28])
  const worst = Math.max(
    ...targets.map(({ name }) => {
      const a = onScreen[name]
      const b = inFile[name]
      return a && b ? Math.max(dev(a.x0, b.x0), dev(a.y0, b.y0), dev(a.x1, b.x1), dev(a.y1, b.y1)) : Infinity
    }),
  )
  check('Turned page with text, cropped image and shape: editor and exported file match', worst < 1.5, `max deviation ${worst.toFixed(2)} pt`)
  const file = await downloadFrom(page, join(SHOTS, 'phase6-turned.pdf'))
  const line = await textRun(file.bytes, 1, 'Upright 6')
  const info = await inspectPdf(file.bytes, 1)
  check(
    'In the file the turned page has /Rotate 90 and the text reads left to right as shown',
    info.pages[0].rotate === 90 && line && Math.abs(line.dir[0] - 1) < 1e-6 && Math.abs(line.dir[1]) < 1e-6,
    line ? `direction ${line.dir.map((v) => v.toFixed(3))}` : 'text not found',
  )
  await page.keyboard.press('Escape')
  await context.close()
}

async function largeFileChecks({ browser, BASE, SHOTS, check, consoleErrors, LARGE_PDF }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', LARGE_PDF)
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 60000 })
  const count = Number((await page.textContent('[data-testid="page-count"]')).replace(/\D/g, ''))
  const mounted = await page.$$eval('[data-thumb]', (els) => els.length)
  const target = Math.floor(count / 2)
  await goTo(page, target)
  await page.waitForTimeout(300)
  const active = await page.evaluate((i) => {
    const li = document.querySelector(`[data-thumb="${i}"]`)
    const list = document.querySelector('[aria-label="Page thumbnails"]')?.parentElement
    if (!li || !list) return null
    const a = li.getBoundingClientRect()
    const b = list.getBoundingClientRect()
    return { inView: a.top >= b.top - 1 && a.bottom <= b.bottom + 1, mounted: document.querySelectorAll('[data-thumb]').length }
  }, target - 1)
  check(
    `Thumbnail list of a ${count}-page file keeps few items mounted and follows the current page`,
    mounted < 40 && active?.inView && active.mounted < 40,
    `${mounted} thumbnails mounted at the start, ${active?.mounted} at page ${target}`,
  )

  // Main-thread blocking while scrolling quickly through the document.
  await page.evaluate(() => {
    window.__long = []
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask' })
  })
  const vp = await (await page.$('[data-testid="document-viewport"]')).boundingBox()
  await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2)
  for (let k = 0; k < 40; k++) {
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(1200)
  const long = await page.evaluate(() => window.__long)
  check(
    'Fast scrolling through the large file does not freeze the page (no task over 150 ms)',
    Math.max(0, ...long) < 150,
    `${long.length} tasks over 50 ms, longest ${Math.round(Math.max(0, ...long))} ms`,
  )
  await page.screenshot({ path: join(SHOTS, 'phase6-large.png') })
  await context.close()
}

async function mobileChecks({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true })
  const m = await context.newPage()
  m.on('pageerror', (e) => consoleErrors.push(String(e)))
  m.on('console', (msg) => msg.type() === 'error' && !msg.location().url.startsWith('blob:') && consoleErrors.push(msg.text()))
  await m.goto(BASE)
  await m.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await m.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })

  // Add text with the bottom bar's menu, by tapping.
  await m.tap('[data-testid="mobile-add"]')
  await m.tap('[role="menuitem"]:text-is("Text")')
  const host = await (await m.$('[data-page-index="0"]')).boundingBox()
  await m.touchscreen.tap(host.x + host.width * 0.3, host.y + host.height * 0.4)
  await m.waitForSelector('[data-testid="text-editor"]')
  await m.keyboard.type('Phone edit')
  await m.touchscreen.tap(host.x + host.width * 0.8, host.y + host.height * 0.8) // tap the page: done typing
  await m.waitForTimeout(150)
  const textNode = await m.$('[data-page-index="0"] [data-element-type="text"]')
  await textNode.tap()
  await m.waitForSelector('[data-testid="context-bar"]')

  // Handles are bigger and easier to hit with a finger.
  const handles = await m.evaluate(() => {
    const coarse = matchMedia('(pointer: coarse)').matches
    const h = document.querySelector('[data-handle="se"]')
    const r = h.getBoundingClientRect()
    // A point 14 px from the handle centre still grabs the handle.
    const hit = document.elementFromPoint(r.left + r.width / 2 + 14, r.top + r.height / 2)
    return { coarse, size: r.width, hit: hit === h }
  })
  check('On touch screens handles are larger, with a finger-sized hit area', handles.coarse && handles.size >= 16 && handles.hit, JSON.stringify(handles))

  // Properties as a sheet: change the font size.
  await m.tap('[data-testid="open-properties"]')
  await m.waitForSelector('[data-testid="properties-sheet"]')
  const sheet = await m.evaluate(() => {
    const s = document.querySelector('[data-testid="properties-sheet"]').getBoundingClientRect()
    return { fits: s.left >= 0 && s.right <= window.innerWidth && s.bottom <= window.innerHeight + 1, overflow: document.documentElement.scrollWidth > window.innerWidth }
  })
  await m.screenshot({ path: join(SHOTS, 'phase6-mobile-properties.png') })
  await m.fill('[data-testid="font-size"]', '28')
  await m.press('[data-testid="font-size"]', 'Enter')
  check('Properties open as a sheet on a phone, within the screen', sheet.fits && !sheet.overflow, JSON.stringify(sheet))
  await m.tap('[data-testid="close-properties"]')
  await m.waitForSelector('[data-testid="properties-sheet"]', { state: 'detached' })

  // Download from the phone.
  await m.tap('[data-testid="download"]')
  await m.tap('[data-testid="export-create"]')
  await m.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  const dialogFits = await m.evaluate(() => {
    const d = document.querySelector('dialog[open]').getBoundingClientRect()
    return d.left >= 0 && d.right <= window.innerWidth
  })
  await m.screenshot({ path: join(SHOTS, 'phase6-mobile-export.png') })
  const file = await downloadFrom(m, join(SHOTS, 'phase6-mobile.pdf'))
  const line = await textRun(file.bytes, 1, 'Phone edit')
  check(
    'Complete edit → download works on a phone, and the text is in the file at the chosen size',
    dialogFits && line && Math.abs(line.size - 28) < 0.01,
    line ? `font size in file ${line.size.toFixed(2)} pt` : 'text not found',
  )
  await context.close()
}

// ── helpers ───────────────────────────────────────────────────────────────────

/** On-screen box of the selected element on a page, in displayed-page points. */
async function selectedScreenBox(page, pageIndex) {
  return page.evaluate((i) => {
    const host = document.querySelector(`[data-page-index="${i}"]`)
    const s = host.getBoundingClientRect().width / parseFloat(host.dataset.pageWidth)
    const frame = host.querySelector('[data-testid="selection-frame"]')
    const el = [...host.querySelectorAll('[data-element-id]')].find((e) => {
      const a = e.getBoundingClientRect()
      const b = frame.getBoundingClientRect()
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1
    })
    const r = (el ?? frame).getBoundingClientRect()
    const h = host.getBoundingClientRect()
    return { x: (r.left - h.left) / s, y: (r.top - h.top) / s, width: r.width / s, height: r.height / s }
  }, pageIndex)
}

/** Colour boxes on a thumbnail, in displayed-page points. */
async function thumbBoxes(page, index, targets, pageWidth) {
  const btn = await page.$(`[data-thumb="${index}"] button`)
  await btn.scrollIntoViewIfNeeded()
  const png = await btn.screenshot()
  return page.evaluate(
    async ({ b64, pageWidth, targets, measure }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      ctx.drawImage(bmp, 0, 0)
      const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data
      return new Function(`return (${measure})`)()({ data, width: bmp.width, height: bmp.height, pxPerPt: bmp.width / pageWidth, targets })
    },
    { b64: png.toString('base64'), pageWidth, targets, measure: MEASURE.toString() },
  )
}

/** A text run in the file: direction on the displayed page and font size. */
async function textRun(bytes, pageNumber, str) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise
  try {
    const p = await doc.getPage(pageNumber)
    const vp = p.getViewport({ scale: 1 })
    const tc = await p.getTextContent()
    const it = tc.items.find((i) => i.str === str)
    if (!it) return null
    const [a, b, c, d] = pdfjs.Util.transform(vp.transform, it.transform)
    const len = Math.hypot(a, b)
    return { dir: [a / len, b / len], size: Math.hypot(c, d) }
  } finally {
    await doc.destroy()
  }
}

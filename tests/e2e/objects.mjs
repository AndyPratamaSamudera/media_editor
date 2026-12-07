// Layers and images of the original PDF: take images out of the page, move
// them, change their layer order, and check the downloaded file.
import { join } from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { t, setZoom, fillField, editorBoxes, previewBoxes, downloadFrom, inspectPdf, drag, pageToClient, addText } from './phase5.mjs'

const MAGENTA = '#b0128f'
const ORANGE = '#f08c00'
const GREEN = '#0f8a3c'
const MM = 72 / 25.4
const A4 = 595.28

export async function runObjectTests({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))
  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'images.pdf'))
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  await setZoom(page, '100%')
  const targets = [t('magenta', MAGENTA, 40), t('orange', ORANGE, 40), t('green', GREEN, 40)]
  const original = await editorBoxes(page, 0, targets)

  // ── The edit tool outlines the page's own images (not the table or text) ──
  await page.click('[data-testid="tool-edit-text"]')
  await page.waitForSelector('[data-page-index="0"] [data-testid="image-blocks"]', { timeout: 30000 })
  const found = await page.getAttribute('[data-page-index="0"] [data-testid="image-blocks"]', 'data-image-count')
  check('"Edit PDF text & images" finds the two images drawn by the page', found === '2', `${found} image(s)`)

  // ── Take the two-colour image out and move it ─────────────────────────────
  await page.click('[data-page-index="0"] [data-image-draw="0"]')
  await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]')
  await page.waitForSelector('[data-testid="origin-notice"]')
  const lifted = await editorBoxes(page, 0, targets)
  const same = (a, b, tol = 1) => a && b && ['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(a[k] - b[k]) < tol)
  check(
    'Clicking an image of the PDF makes it an object in the same place',
    same(lifted.magenta, original.magenta) && same(lifted.orange, original.orange) && (await page.inputValue('[data-testid="pos-x"]')) !== '',
    `magenta ${fmt(lifted.magenta)} (was ${fmt(original.magenta)})`,
  )
  await fillField(page, 'pos-x', '100')
  await fillField(page, 'pos-y', '150')
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]')
  await page.waitForTimeout(300)
  const moved = await editorBoxes(page, 0, [...targets, t('old place', MAGENTA, 40, [55, 115, 265, 225])])
  check(
    'The image moves, and it is no longer drawn at its old place',
    Math.abs(moved.magenta.x0 - 100 * MM) < 1 && Math.abs(moved.magenta.y0 - 150 * MM) < 1 && moved['old place'] === null,
    `now at ${moved.magenta.x0.toFixed(1)}, ${moved.magenta.y0.toFixed(1)} pt; old place ${moved['old place'] ? 'still shows it' : 'empty'}`,
  )
  await page.waitForFunction(() => document.querySelector('[data-thumb="0"] img')?.complete)
  await page.screenshot({ path: join(SHOTS, 'objects-moved.png') })

  // ── Second image: on top of the first one, then reorder with Layers ──────
  await page.click('[data-testid="tool-edit-text"]')
  await page.waitForSelector('[data-page-index="0"] [data-image-draw="1"]')
  await page.click('[data-page-index="0"] [data-image-draw="1"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-page-index="0"] [data-element-type="image"]').length === 2)
  check('A rotated image is taken out with its rotation', (await page.inputValue('[data-testid="rotation"]')) === '-30', `rotation ${await page.inputValue('[data-testid="rotation"]')}°`)
  await fillField(page, 'rotation', '0')
  await fillField(page, 'pos-x', '120')
  await fillField(page, 'pos-y', '155')

  await page.click('[data-testid="sidebar-layers"]')
  await page.waitForSelector('[data-testid="layers"]')
  const rows = () => page.$$eval('[data-testid="layers"] [data-testid="layer-row"]', (els) => els.map((e) => e.textContent.trim()))
  const before = await rows()
  const overlap = { x: 125 * MM, y: 165 * MM } // inside both images
  const colourAt = async () => {
    const b = await editorBoxes(page, 0, [t('green here', GREEN, 40, [overlap.x - 2, overlap.y - 2, overlap.x + 2, overlap.y + 2])])
    return b['green here'] ? 'green' : 'other'
  }
  const topBefore = await colourAt()
  // The selected (green) image is the top row; move it down below the other one.
  await page.click('[data-testid="layers"] li:first-child [data-testid="layer-down"]')
  const after = await rows()
  const topAfter = await colourAt()
  check(
    'Layers panel lists the page objects top first, and moving one down changes what is on top',
    before.length === 2 && topBefore === 'green' && topAfter === 'other' && after[0] === before[1],
    `${JSON.stringify(before)} → ${JSON.stringify(after)}; at the overlap: ${topBefore} → ${topAfter}`,
  )
  await page.screenshot({ path: join(SHOTS, 'objects-layers.png') })

  // Drag in the Layers panel: green back on top.
  await page.dragAndDrop('[data-testid="layers"] li:nth-child(2)', '[data-testid="layers"] li:nth-child(1)', { targetPosition: { x: 20, y: 3 } })
  check('Dragging a layer to the top brings it to the front', (await colourAt()) === 'green', JSON.stringify(await rows()))

  // ── Export: same picture, images really moved in the file ─────────────────
  const onScreen = await editorBoxes(page, 0, [t('magenta', MAGENTA, 40, [0, 0, A4, 841.89]), t('green', GREEN, 40)])
  await page.click('[data-testid="download"]')
  await page.click('[data-testid="export-create"]')
  await page.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  const inFile = await previewBoxes(page, 0, [t('magenta', MAGENTA, 40, [0, 0, A4, 841.89]), t('green', GREEN, 40)], [A4])
  const dev = Math.max(
    ...['magenta', 'green'].flatMap((k) => ['x0', 'y0', 'x1', 'y1'].map((c) => Math.abs((onScreen[k]?.[c] ?? Infinity) - (inFile[k]?.[c] ?? -Infinity)))),
  )
  const file = await downloadFrom(page, join(SHOTS, 'objects.pdf'))
  const info = await inspectPdf(file.bytes)
  const draws = await imageDraws(file.bytes)
  check(
    'Exported file: images at their new places and layer order, drawn once each, text and table kept',
    dev < 1.5 && draws.length === 2 && info.pages[0].text.includes('Report with images') && info.pages[0].text.includes('Item'),
    `max deviation ${dev.toFixed(2)} pt, ${draws.length} image draws`,
  )
  await page.keyboard.press('Escape')

  // ── Undo puts the images back into the page ───────────────────────────────
  for (let i = 0; i < 12 && !(await page.isDisabled('[data-testid="undo"]')); i++) await page.click('[data-testid="undo"]')
  await page.waitForTimeout(400)
  const restored = await editorBoxes(page, 0, targets)
  check(
    'Undo returns the images to the page as they were',
    same(restored.magenta, original.magenta) && same(restored.green, original.green) && !(await page.$('[data-page-index="0"] [data-element-type="image"]')),
    `magenta ${fmt(restored.magenta)}`,
  )
  await context.close()
}

const fmt = (b) => (b ? [b.x0, b.y0, b.x1, b.y1].map((v) => v.toFixed(1)).join(', ') : 'none')

async function imageDraws(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise
  try {
    const ops = await (await doc.getPage(1)).getOperatorList()
    return ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject)
  } finally {
    await doc.destroy()
  }
}

// ── "Move area": a table (lines + text, not an object in the PDF) ───────────
export async function runAreaTests({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))
  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'images.pdf'))
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  await setZoom(page, '100%')
  const OLD = [55, 595, 365, 695] // the table: lines 60–360 × 600–690 pt
  const table = (region) => t('table', '#000000', 60, region)
  const original = (await editorBoxes(page, 0, [table(OLD)])).table

  await page.click('[data-testid="tool-move-area"]')
  await drag(page, await pageToClient(page, 0, 50, 590), await pageToClient(page, 0, 370, 700))
  await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]', { timeout: 20000 })
  await page.waitForSelector('[data-testid="area-notice"]')
  const lifted = (await editorBoxes(page, 0, [table(OLD)])).table
  const near = (a, b, tol = 1) => a && b && ['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(a[k] - b[k]) < tol)
  check('Move area: the dragged area becomes a picture in the same place', near(lifted, original), `table ${fmt(lifted)} (was ${fmt(original)})`)

  // Move it up to the empty space under the images.
  await fillField(page, 'pos-x', '20')
  await fillField(page, 'pos-y', '90')
  await page.waitForTimeout(300)
  const dx = 20 * MM - 50
  const dy = 90 * MM - 590
  const NEW = [OLD[0] + dx, OLD[1] + dy, OLD[2] + dx, OLD[3] + dy]
  const after = await editorBoxes(page, 0, [t('old place', '#000000', 60, OLD), table(NEW)])
  const expected = { x0: original.x0 + dx, y0: original.y0 + dy, x1: original.x1 + dx, y1: original.y1 + dy }
  check(
    'The table moves with it, and its old place is covered',
    after['old place'] === null && near(after.table, expected),
    `old place ${after['old place'] ? 'still shows it' : 'empty'}; table ${fmt(after.table)} (expected ${fmt(expected)})`,
  )
  await page.click('[data-testid="sidebar-layers"]')
  const rows = await page.$$eval('[data-testid="layers"] [data-testid="layer-row"]', (els) => els.map((e) => e.textContent.trim()))
  check('Layers shows the moved area above its cover', rows[0] === 'Moved area' && rows[rows.length - 1] === 'Whiteout', JSON.stringify(rows))
  await page.screenshot({ path: join(SHOTS, 'area-moved.png') })

  // ── Download: same picture; the original stays under the cover unless removed ──
  const onScreen = (await editorBoxes(page, 0, [table(NEW)])).table
  await page.click('[data-testid="download"]')
  const warned = await page.isVisible('[data-testid="notice-covers"]')
  await page.click('[data-testid="export-create"]')
  await page.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  const inFile = (await previewBoxes(page, 0, [t('old place', '#000000', 60, OLD), table(NEW)], [A4]))
  const kept = await inspectPdf((await downloadFrom(page, join(SHOTS, 'area.pdf'))).bytes)
  check(
    'Exported file shows the table at its new place and nothing at the old one',
    near(onScreen, inFile.table, 1.5) && inFile['old place'] === null,
    `screen ${fmt(onScreen)} file ${fmt(inFile.table)}`,
  )
  check(
    'Without "remove the original", the dialog warns and the covered text is honestly still in the file',
    warned && kept.pages[0].text.includes('Item'),
    `warning ${warned}; text ${JSON.stringify(kept.pages[0].text)}`,
  )
  await page.keyboard.press('Escape')
  // Text added on that page must survive the page being turned into an image.
  await addText(page, 0, 80, 500, 'Kept text')
  await page.keyboard.press('Escape')
  await page.click('[data-testid="download"]')
  await page.check('[data-testid="export-remove-covered"]')
  await page.click('[data-testid="export-create"]')
  await page.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  const removed = await inspectPdf((await downloadFrom(page, join(SHOTS, 'area-removed.pdf'))).bytes)
  const still = (await previewBoxes(page, 0, [table(NEW)], [A4])).table
  check(
    'With "remove the original", the table text is gone from the file; the moved picture and added text are kept',
    !removed.pages[0].text.includes('Item') && removed.pages[0].text.includes('Kept text') && near(onScreen, still, 1.5),
    `text ${JSON.stringify(removed.pages[0].text)}; table screen ${fmt(onScreen)} file ${fmt(still)}`,
  )
  await page.keyboard.press('Escape')

  // ── Deleting the picture deletes its cover: the table is back ──────────────
  await page.click('[data-testid="layers"] [data-testid="layer-row"]:has-text("Moved area")')
  await page.keyboard.press('Delete')
  await page.waitForTimeout(300)
  const back = await editorBoxes(page, 0, [table(OLD)])
  check(
    'Deleting the moved area removes its cover too, and the table is back in place',
    near(back.table, original) && (await page.$$('[data-page-index="0"] [data-element-id]')).length === 1,
    fmt(back.table),
  )

  // An empty area is refused with an explanation.
  await page.click('[data-testid="tool-move-area"]')
  await drag(page, await pageToClient(page, 0, 400, 700), await pageToClient(page, 0, 500, 780))
  await page.waitForTimeout(500)
  const toastText = await page.locator('[data-testid="toast"]').last().textContent({ timeout: 3000 }).catch(() => '')
  check('Dragging over an empty area adds nothing and says why', (await page.$$('[data-page-index="0"] [data-element-id]')).length === 1 && /nothing in this area/.test(toastText ?? ''), toastText)
  await context.close()
}

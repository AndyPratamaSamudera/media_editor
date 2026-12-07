// Phase 4 — page management, annotations, editing existing text, OCR — in a real browser.
import { join } from 'node:path'

export async function runPhase4Tests({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const foreign = []
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))
  page.on('request', (r) => {
    const url = r.url()
    if (!url.startsWith(BASE) && !url.startsWith('blob:') && !url.startsWith('data:')) foreign.push(url)
  })
  // Leaving with unsaved edits asks for confirmation: accept it.
  page.on('dialog', (d) => d.accept())
  const open = async (file) => {
    await page.goto(BASE)
    await page.setInputFiles('[data-testid="file-input"]', join(FIX, file))
    await page.waitForSelector('[data-testid="editor"]')
    await page.waitForSelector('[data-page-index="0"][data-render-state="done"]')
  }

  // ══ Page management ═══════════════════════════════════════════════════════
  await open('mixed-pages.pdf')
  await setZoom(page, '100%')
  const initialOrder = await thumbOrder(page)
  check('Six thumbnails, one per page', initialOrder.length === 6)

  // Rotate page 1 right: picture and layer turn together.
  await page.click('[data-thumb="0"] button')
  await page.click('[data-testid="page-rotate-right"]')
  await page.waitForTimeout(250)
  const rot = await page.evaluate(() => {
    const h = document.querySelector('[data-page-index="0"]')
    const r = h.getBoundingClientRect()
    return { rotation: h.dataset.pageRotation, w: r.width, h: r.height }
  })
  check('Rotating a page turns its box (portrait → landscape)', rot.rotation === '90' && rot.w > rot.h, `${Math.round(rot.w)}×${Math.round(rot.h)}`)
  // The blue square drawn near the bottom-right must now be at the bottom-left, and the
  // red one (top-left) gone from there (it moved to the top-right, off-screen at 100 %).
  const A4 = { w: 595.28, h: 841.89 }
  const [px, pxOld] = await samplePixels(page, [await pageToClient(page, 0, 90, A4.w - 90), await pageToClient(page, 0, 90, 90)])
  check('Rotated page renders turned (blue mark moved to bottom-left)', px[2] > 200 && px[0] < 60 && pxOld.every((v) => v > 200), `${px} / ${pxOld}`)

  // A shape drawn on the turned page lands exactly where the pointer went.
  await page.click('[data-testid="tool-shapes"]')
  await page.click('[data-testid="shape-rect"]')
  const a = await pageToClient(page, 0, 300, 200)
  const b = await pageToClient(page, 0, 420, 280)
  await drag(page, a, b)
  const rectId = await page.getAttribute('[data-page-index="0"] [data-element-type="shape"]', 'data-element-id')
  const rr = await clientRect(page, `[data-element-id="${rectId}"]`)
  check(
    'Rectangle drawn on a rotated page matches the dragged area on screen',
    near(rr.left, a.x) && near(rr.top, a.y) && near(rr.right, b.x) && near(rr.bottom, b.y),
    `${fmt(rr)} vs ${Math.round(a.x)},${Math.round(a.y)}–${Math.round(b.x)},${Math.round(b.y)}`,
  )
  check('Shape tool returns to Select after drawing', (await page.getAttribute('[data-testid="tool-select"]', 'aria-pressed')) === 'true')
  // Dragging the shape on a turned page follows the pointer.
  const c0 = { x: Math.round(rr.left + rr.width / 4), y: Math.round(rr.top + 1) } // on the border, clear of the handles
  await drag(page, c0, { x: c0.x + 40, y: c0.y + 30 })
  const rr2 = await clientRect(page, `[data-element-id="${rectId}"]`)
  check('Dragging on a rotated page moves with the pointer', near(rr2.left - rr.left, 40) && near(rr2.top - rr.top, 30), `${(rr2.left - rr.left).toFixed(1)}, ${(rr2.top - rr.top).toFixed(1)}`)
  // Arrow keys move it the way the screen shows.
  await page.keyboard.press('Shift+ArrowRight')
  const rr3 = await clientRect(page, `[data-element-id="${rectId}"]`)
  check('Arrow keys nudge along the screen direction on a rotated page', near(rr3.left - rr2.left, 10 * (96 / 72), 1) && near(rr3.top, rr2.top))
  const thumbRatio = await page.waitForFunction(() => {
    const img = document.querySelector('[data-thumb="0"] img')
    return img && img.complete && img.naturalWidth > 0 && img.naturalWidth / img.naturalHeight
  })
  check('Thumbnail is re-rendered turned', (await thumbRatio.jsonValue()) > 1.3)
  await page.screenshot({ path: join(SHOTS, '30-rotated-page.png') })

  // Move page 6 up one place via the button.
  await page.click('[data-thumb="5"] button')
  await page.click('[data-testid="page-move-up"]')
  let order = await thumbOrder(page)
  check('Move up reorders pages', order[4] === initialOrder[5] && order[5] === initialOrder[4])
  // Drag page 1 below page 3 in the thumbnail list.
  const t2 = await clientRect(page, '[data-thumb="2"]')
  await page.dragAndDrop('[data-thumb="0"]', '[data-thumb="2"]', { targetPosition: { x: t2.width / 2, y: t2.height - 6 } })
  order = await thumbOrder(page)
  check('Dragging a thumbnail reorders pages', order[2] === initialOrder[0] && order[0] === initialOrder[1], order.map((id) => initialOrder.indexOf(id) + 1).join(','))

  // Duplicate page (now at position 3) with its rectangle.
  await page.click('[data-thumb="2"] button')
  await page.waitForSelector('[data-page-index="2"][data-render-state="done"]')
  const host3 = await page.evaluate((id) => document.querySelector(`[data-page-index][data-page-id="${id}"]`)?.dataset.pageIndex, initialOrder[0])
  const travel = await page.evaluate((rid) => ({ hosts: [...document.querySelectorAll('[data-page-index]')].map((h) => `${h.dataset.pageIndex}:${h.dataset.pageId}:${h.querySelectorAll('[data-element-id]').length}`), where: document.querySelector(`[data-element-id="${rid}"]`)?.closest('[data-page-index]')?.dataset.pageIndex }), rectId)
  check('Elements travel with their page', host3 === '2' && travel.where === '2', `${host3} ${JSON.stringify(travel)}`)
  await page.click('[data-testid="page-duplicate"]')
  order = await thumbOrder(page)
  check('Duplicate adds a copy right after the page', order.length === 7 && (await page.textContent('[data-testid="page-count"]')).includes('7'))
  await page.click('[data-thumb="3"] button')
  await page.waitForSelector('[data-page-index="3"] [data-element-type="shape"]')
  const dupRot = await page.getAttribute('[data-page-index="3"]', 'data-page-rotation')
  check('Duplicated page keeps rotation and elements', dupRot === '90')

  // Delete it, then undo.
  await page.click('[data-testid="page-delete"]')
  check('Delete removes the page', (await thumbOrder(page)).length === 6)
  await page.keyboard.press('Control+z')
  check('Undo restores the deleted page with its elements', (await thumbOrder(page)).length === 7 && (await page.$('[data-page-index="3"] [data-element-type="shape"]')) !== null)

  // Selecting all pages disables delete.
  await page.click('[data-thumb="0"] button')
  await page.click('[data-thumb="6"] button', { modifiers: ['Shift'] })
  check('Shift-click selects a range', (await page.textContent('[data-testid="page-actions"]')).includes('7 selected'))
  check('Every page selected: delete is disabled', await page.isDisabled('[data-testid="page-delete"]'))

  // Insert pages from another PDF after the current page.
  await page.click('[data-thumb="0"] button')
  await page.waitForTimeout(200)
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="insert-pdf"]')])
  await chooser.setFiles(join(FIX, 'insert.pdf'))
  await page.waitForFunction(() => document.querySelectorAll('[data-thumb]').length === 9)
  await page.waitForSelector('[data-page-index="1"][data-render-state="done"]')
  const ins = await page.evaluate(() => [1, 2].map((i) => document.querySelector(`[data-page-index="${i}"]`)?.getBoundingClientRect().width))
  const green = await pageToClient(page, 1, 90, 90)
  const [g] = await samplePixels(page, [green])
  check('Inserted PDF pages appear after the current page and render', ins[0] > ins[1] && g[1] > 150 && g[0] < 60, `page 2 pixel ${g}`)
  await page.screenshot({ path: join(SHOTS, '31-pages-managed.png') })
  // Undo the whole series back to the start.
  for (let i = 0; i < 12; i++) await page.keyboard.press('Control+z')
  order = await thumbOrder(page)
  check('Undo walks all page operations back to the original order', order.join() === initialOrder.join() && (await page.getAttribute('[data-page-index="0"]', 'data-page-rotation')) === '0')

  // ══ Annotations ═══════════════════════════════════════════════════════════
  await open('text.pdf')
  await setZoom(page, '100%')
  const count = (type) => page.evaluate((t) => document.querySelectorAll(`[data-page-index="0"] [data-element-type="${t}"]`).length, type)

  // Inserted images land in the middle of the visible part of the current page.
  const [imgChooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await imgChooser.setFiles(join(FIX, 'signature.png'))
  const imgEl = await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]')
  const centre = await page.evaluate(() => {
    const p = document.querySelector('[data-page-index="0"]').getBoundingClientRect()
    const v = document.querySelector('[data-testid="document-viewport"]').getBoundingClientRect()
    return { x: (Math.max(p.left, v.left) + Math.min(p.right, v.right)) / 2, y: (Math.max(p.top, v.top) + Math.min(p.bottom, v.bottom)) / 2 }
  })
  const ib = await imgEl.boundingBox()
  check('Inserted image is centred in the visible part of the page', near(ib.x + ib.width / 2, centre.x, 2) && near(ib.y + ib.height / 2, centre.y, 2), `${(ib.x + ib.width / 2).toFixed(0)},${(ib.y + ib.height / 2).toFixed(0)} vs ${centre.x.toFixed(0)},${centre.y.toFixed(0)}`)
  await page.keyboard.press('Delete')

  // Freehand pen.
  await page.click('[data-testid="tool-draw"]')
  check('Tool options bar shows for the pen', await page.isVisible('[data-testid="tool-options"]'))
  const pts = [[100, 420], [140, 400], [180, 440], [220, 410], [260, 430]]
  const cpts = await Promise.all(pts.map(([u, v]) => pageToClient(page, 0, u, v)))
  await page.mouse.move(cpts[0].x, cpts[0].y)
  await page.mouse.down()
  for (const p of cpts.slice(1)) await page.mouse.move(p.x, p.y, { steps: 6 })
  await page.mouse.up()
  check('Pen draws an ink element and stays active', (await count('ink')) === 1 && (await page.getAttribute('[data-testid="tool-draw"]', 'aria-pressed')) === 'true')
  // The smoothed curve passes through segment midpoints (corners are rounded off).
  const [ink] = await samplePixels(page, [await pageToClient(page, 0, 160, 420)])
  check('Ink is drawn in the pen colour', ink[2] > 120 && ink[0] < 90, `${ink}`)

  // Highlighter over the black title: multiply keeps the text dark.
  await page.click('[data-testid="draw-highlighter"]')
  const h0 = await pageToClient(page, 0, 70, 92)
  const h1 = await pageToClient(page, 0, 330, 92)
  await drag(page, h0, h1)
  const glyph = await darkestPointIn(page, 0, { x: 72, y: 87, w: 190, h: 10 })
  const [onText, onPaper] = await samplePixels(page, [glyph, await pageToClient(page, 0, 315, 92)])
  check('Highlighter multiplies: text stays dark, paper turns yellow', onText[0] < 90 && onText[2] < 90 && onPaper[0] > 230 && onPaper[2] < 150, `text ${onText} paper ${onPaper}`)
  await page.keyboard.press('Escape')
  check('Escape returns to Select', (await page.getAttribute('[data-testid="tool-select"]', 'aria-pressed')) === 'true')

  // Ellipse, line and arrow.
  await page.click('[data-testid="tool-shapes"]')
  await page.click('[data-testid="shape-ellipse"]')
  await drag(page, await pageToClient(page, 0, 350, 380), await pageToClient(page, 0, 450, 440))
  await page.click('[data-testid="tool-shapes"]')
  await page.click('[data-testid="shape-arrow"]')
  const l0 = await pageToClient(page, 0, 350, 480)
  const l1 = await pageToClient(page, 0, 470, 486)
  await page.mouse.move(l0.x, l0.y)
  await page.mouse.down()
  await page.keyboard.down('Shift')
  await page.mouse.move(l1.x, l1.y, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const line = await page.evaluate(() => {
    const el = document.querySelector('[data-element-type="line"]')
    const s = el.querySelector('line')
    return { y1: +s.getAttribute('y1'), y2: +s.getAttribute('y2'), arrow: !!el.querySelector('polygon') }
  })
  check('Shift snaps the arrow to horizontal; it has a head', Math.abs(line.y1 - line.y2) < 0.01 && line.arrow)
  check('Arrow shows endpoint handles', (await page.$$('[data-handle="p1"], [data-handle="p2"]')).length === 2)
  const p2 = await clientRect(page, '[data-handle="p2"]')
  await drag(page, { x: p2.left + p2.width / 2, y: p2.top + p2.height / 2 }, { x: p2.left + p2.width / 2, y: p2.top + 60 })
  const line2 = await page.evaluate(() => +document.querySelector('[data-element-type="line"] line').getAttribute('y2'))
  check('Dragging an endpoint changes the line', line2 > line.y2 + 30)
  check('Ellipse and arrow exist', (await count('shape')) === 1 && (await count('line')) === 1)

  // Whiteout over CODE-42 — clearly labelled as a cover, not redaction.
  await page.click('[data-testid="tool-whiteout"]')
  check('Whiteout hint says it is not redaction', /not redaction/.test(await page.textContent('[data-testid="tool-hint"]')))
  const code = await darkestPointIn(page, 0, { x: 72, y: 310, w: 60, h: 12 })
  await drag(page, await pageToClient(page, 0, 68, 306), await pageToClient(page, 0, 140, 326))
  check('Whiteout properties warn it is not redaction', /not redaction/.test(await page.textContent('[data-testid="cover-notice"]')))
  const [covered] = await samplePixels(page, [code])
  check('Whiteout hides the text visually', covered.every((v) => v > 245), `${covered}`)

  // Sticky note.
  await page.click('[data-testid="tool-note"]')
  const np = await pageToClient(page, 0, 500, 120)
  await page.mouse.click(np.x, np.y)
  await page.waitForSelector('[data-testid="note-text"]')
  await page.keyboard.type('Check the figures')
  const noteTitle = await page.getAttribute('[data-element-type="note"] > div', 'title')
  check('Note is placed and its text is typed in place', noteTitle === 'Check the figures')
  await page.keyboard.press('Escape')

  // Text markup: drag across "Invoice total".
  await page.click('[data-testid="tool-markup"]')
  await page.waitForSelector('[data-testid="tool-options"]')
  await page.waitForSelector('[data-page-index="0"] [data-text-state="ready"]')
  const m0 = await pageToClient(page, 0, 85, 246)
  const m1 = await pageToClient(page, 0, 160, 246)
  await drag(page, m0, m1)
  const mk = await page.evaluate(() => {
    const el = document.querySelector('[data-element-type="markup"]')
    return el && { top: parseFloat(el.style.top), height: parseFloat(el.style.height), width: parseFloat(el.style.width), left: parseFloat(el.style.left) }
  })
  const s100 = 96 / 72
  check(
    'Highlight covers the text line it was dragged across',
    mk && Math.abs(mk.top / s100 - (250 - 14 * 0.72)) < 4 && Math.abs(mk.left / s100 - 84) < 3 && mk.width / s100 > 60,
    mk ? `top ${(mk.top / s100).toFixed(1)} left ${(mk.left / s100).toFixed(1)} w ${(mk.width / s100).toFixed(1)}` : 'none',
  )
  await page.click('[data-testid="markup-strikeout"]')
  await drag(page, await pageToClient(page, 0, 75, 150 - 4), await pageToClient(page, 0, 300, 165 - 4))
  const strikes = await page.$$eval('[data-element-type="markup"]', (els) => els.map((e) => e.children.length))
  check('Strikethrough across two lines makes one markup with two rectangles', strikes.length === 2 && strikes[1] === 2, JSON.stringify(strikes))
  await page.mouse.click((await pageToClient(page, 0, 400, 700)).x, (await pageToClient(page, 0, 400, 700)).y)
  check('Pressing away from text with the markup tool creates nothing', (await count('markup')) === 2)

  // Undo is one step per annotation.
  const before = await page.$$eval('[data-page-index="0"] [data-element-id]', (e) => e.length)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  const after = await page.$$eval('[data-page-index="0"] [data-element-id]', (e) => e.length)
  check('Each annotation is one undo step', after === before - 1, `${before} → ${after}`)
  await page.keyboard.press('Control+Shift+Z')
  await page.screenshot({ path: join(SHOTS, '32-annotations.png') })

  // ══ Editing existing text ═════════════════════════════════════════════════
  await open('text.pdf')
  await setZoom(page, '100%')
  await page.click('[data-testid="tool-edit-text"]')
  await page.waitForSelector('[data-testid="text-blocks"] [data-block-key]')
  const blocks = await page.$$eval('[data-block-key]', (els) => els.map((e) => ({ text: e.dataset.textBlock, title: e.title })))
  check(
    'Text blocks are detected (title, paragraph, invoice line, code)',
    blocks.some((b) => b.text === 'Quarterly Report') &&
      blocks.some((b) => b.text.startsWith('The committee') && b.text.endsWith('before July.')) &&
      blocks.some((b) => b.text === 'Invoice total: 1,250.00') &&
      blocks.some((b) => b.text === 'CODE-42'),
    blocks.map((b) => b.text).join(' | '),
  )
  check('Font match is reported (Helvetica-Bold → same-width font)', /Helvetica-Bold → same-width font/.test(blocks.find((b) => b.text === 'Quarterly Report').title))

  // Measure the original title, then replace it.
  const titleBefore = await inkExtent(page, 0, { x: 66, y: 70, w: 260, h: 40 })
  await page.click('[data-text-block="Quarterly Report"]')
  await page.waitForSelector('[data-testid="text-editor"]')
  const editorValue = await page.inputValue('[data-testid="text-editor"]')
  check('Clicking a block opens it with the original words', editorValue === 'Quarterly Report')
  check('Properties say the original is covered, not deleted', /covered, not deleted/.test(await page.textContent('[data-testid="replacement-notice"]')))
  check('Matched font and style are applied', (await page.inputValue('[data-testid="font-family"]')) === 'helvetica' && (await page.getAttribute('[data-testid="bold"]', 'aria-pressed')) === 'true')
  check('Font size taken from the PDF', (await page.inputValue('[data-testid="font-size"]')) === '24')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Quarterly Results')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape') // deselect, so no frame is drawn
  await page.waitForTimeout(150)
  const titleAfter = await inkExtent(page, 0, { x: 66, y: 70, w: 260, h: 40 })
  check(
    'Replacement sits on the original baseline and left edge',
    Math.abs(titleAfter.top - titleBefore.top) <= 1.5 && Math.abs(titleAfter.left - titleBefore.left) <= 1.5,
    `cap top ${titleBefore.top}→${titleAfter.top}, left ${titleBefore.left}→${titleAfter.left}`,
  )
  check('Cover + replacement text were added', (await count('shape')) === 1 && (await count('text')) === 1)

  // Colour sampling: blue paragraph and yellow background.
  await page.click('[data-text-block^="The committee"]')
  await page.waitForSelector('[data-testid="text-editor"]')
  const paraColor = await page.inputValue('[data-testid="text-color"]')
  const paraLines = (await page.inputValue('[data-testid="text-editor"]')).split('\n').length
  check('Paragraph keeps its lines and its blue colour', paraLines === 3 && colorDist(paraColor, '#1a3399') < 60, `${paraColor}, ${paraLines} lines`)
  await page.keyboard.press('Escape')
  check('Opening text and changing nothing adds nothing', (await count('text')) === 1)
  await page.click('[data-text-block="Invoice total: 1,250.00"]')
  await page.waitForSelector('[data-testid="text-editor"]')
  await page.keyboard.press('End')
  await page.keyboard.type(' EUR')
  await page.keyboard.press('Escape')
  const coverFill = await page.evaluate(() => {
    const covers = [...document.querySelectorAll('[data-element-role="text-cover"] rect')]
    return covers[covers.length - 1]?.getAttribute('fill')
  })
  check('Cover takes the background colour around the text (yellow box)', colorDist(coverFill, '#fff2b3') < 30, coverFill)
  await page.screenshot({ path: join(SHOTS, '33-edited-text.png') })

  // One undo removes both cover and text of the last edit.
  await page.keyboard.press('Control+z')
  check('Undo removes text and cover together', (await count('text')) === 1 && (await count('shape')) === 1)
  // Clicking an edited block edits the replacement again.
  await page.click('[data-testid="tool-edit-text"]')
  await page.click('[data-text-block="Quarterly Report"]')
  check('Clicking an edited block reopens the replacement', (await page.inputValue('[data-testid="text-editor"]')) === 'Quarterly Results' && (await count('text')) === 1)
  await page.keyboard.press('Escape')

  // ══ OCR on a scanned page ═════════════════════════════════════════════════
  await open('scan.pdf')
  await setZoom(page, '100%')
  await page.click('[data-testid="tool-edit-text"]')
  await page.waitForSelector('[data-testid="no-text"]')
  check('A page without text is detected and OCR is offered', await page.isVisible('[data-testid="run-ocr"]'))
  const ocrStart = Date.now()
  await page.click('[data-testid="run-ocr"]')
  await page.waitForSelector('[data-testid="ocr-done"]', { timeout: 180000 })
  const ocrBlocks = await page.$$eval('[data-block-key]', (els) => els.map((e) => e.dataset.textBlock))
  check(
    'OCR recognises the scanned text',
    ocrBlocks.some((t) => /Quarterly Report/.test(t)) && ocrBlocks.some((t) => /Invoice total/.test(t)),
    `${((Date.now() - ocrStart) / 1000).toFixed(1)} s; ${ocrBlocks.slice(0, 3).join(' | ')}`,
  )
  await page.click('[data-text-block*="Quarterly"]')
  await page.waitForSelector('[data-testid="text-editor"]')
  check('Recognised text can be edited like PDF text', /Quarterly/.test(await page.inputValue('[data-testid="text-editor"]')))
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(SHOTS, '34-ocr.png') })

  check('No request left this site during Phase 4 (OCR engine and models are self-hosted)', foreign.length === 0, foreign.slice(0, 3).join(', '))
  await context.close()
}

// ── helpers ───────────────────────────────────────────────────────────────────

const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol
const fmt = (r) => `${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`

function colorDist(a, b) {
  if (!a || !b) return Infinity
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [x, y] = [p(a), p(b)]
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2])
}

async function setZoom(page, label) {
  await page.click('[data-testid="zoom-value"]')
  await page.click(`[role="menuitemradio"] >> text=${label}`)
  await page.waitForTimeout(200)
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]')
}

async function thumbOrder(page) {
  return page.$$eval('[data-thumb]', (els) => els.map((e) => e.dataset.thumbPageId))
}

async function clientRect(page, selector) {
  return page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
  }, selector)
}

/** Displayed page point (points, after the page's rotation) → integer client point. */
async function pageToClient(page, pageIndex, u, v) {
  return page.evaluate(
    ({ pageIndex, u, v }) => {
      const host = document.querySelector(`[data-page-index="${pageIndex}"]`)
      const r = host.getBoundingClientRect()
      const s = r.width / parseFloat(host.dataset.pageWidth)
      return { x: Math.round(r.left + u * s), y: Math.round(r.top + v * s) }
    },
    { pageIndex, u, v },
  )
}

async function drag(page, a, b) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(50)
}

/** Screen pixels (RGB) at client points, read from a real screenshot. */
async function samplePixels(page, points) {
  const png = await page.screenshot()
  return page.evaluate(
    async ({ b64, points }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      ctx.drawImage(bmp, 0, 0)
      return points.map((p) => Array.from(ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data.slice(0, 3)))
    },
    { b64: png.toString('base64'), points },
  )
}

/** Top-most and left-most dark screen pixel inside a page-space rectangle. */
async function inkExtent(page, pageIndex, r) {
  const a = await pageToClient(page, pageIndex, r.x, r.y)
  const b = await pageToClient(page, pageIndex, r.x + r.w, r.y + r.h)
  const png = await page.screenshot({ clip: { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y } })
  return page.evaluate(
    async ({ b64 }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      ctx.drawImage(bmp, 0, 0)
      const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
      let top = Infinity
      let left = Infinity
      for (let y = 0; y < bmp.height; y++)
        for (let x = 0; x < bmp.width; x++) {
          const i = (y * bmp.width + x) * 4
          if (d[i] + d[i + 1] + d[i + 2] < 300) {
            top = Math.min(top, y)
            left = Math.min(left, x)
          }
        }
      return { top, left }
    },
    { b64: png.toString('base64') },
  )
}

/** Client point of the darkest pixel in a page-space rectangle (a point on a glyph). */
async function darkestPointIn(page, pageIndex, r) {
  const a = await pageToClient(page, pageIndex, r.x, r.y)
  const b = await pageToClient(page, pageIndex, r.x + r.w, r.y + r.h)
  const png = await page.screenshot({ clip: { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y } })
  const p = await page.evaluate(
    async ({ b64 }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      ctx.drawImage(bmp, 0, 0)
      const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
      let best = { x: 0, y: 0, v: Infinity }
      for (let y = 0; y < bmp.height; y++)
        for (let x = 0; x < bmp.width; x++) {
          const i = (y * bmp.width + x) * 4
          const v = d[i] + d[i + 1] + d[i + 2]
          if (v < best.v) best = { x, y, v }
        }
      return best
    },
    { b64: png.toString('base64') },
  )
  return { x: a.x + p.x, y: a.y + p.y }
}

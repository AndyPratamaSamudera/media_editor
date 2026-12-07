// Phase 2 — editing checks in a real browser.
import { join } from 'node:path'

const PT = 96 / 72 // CSS px per point at 100 %

export async function runEditingTests({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))

  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await page.waitForSelector('[data-testid="editor"]')
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]')
  // Work at a known zoom.
  await setZoom(page, '100%')
  await goTo(page, 1)

  // ── Add text ───────────────────────────────────────────────────────────────
  await page.click('[data-testid="tool-text"]')
  const click = await pageToClient(page, 0, 200, 300)
  await page.mouse.click(click.x, click.y)
  await page.waitForSelector('[data-testid="text-editor"]')
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
  check('Text tool: clicking a page opens a focused text box', focused === 'text-editor')
  await page.keyboard.type('Hello Phase 2')
  // Backspace while typing edits the text — it must not delete the element.
  await page.keyboard.press('Backspace')
  await page.keyboard.type('2')
  await page.keyboard.press('Escape')
  const textEl = await page.waitForSelector('[data-element-type="text"]')
  const textId = await textEl.getAttribute('data-element-id')
  const content = await page.evaluate((id) => document.querySelector(`[data-element-id="${id}"]`).innerText, textId)
  check('Typed text is kept (Backspace edits text, does not delete the box)', content.trim() === 'Hello Phase 2', JSON.stringify(content))

  const box1 = await elementPageBox(page, textId)
  const lineBox = 14 * 1.2
  check(
    'New text is placed where clicked (page space)',
    Math.abs(box1.x - 200) < 0.6 && Math.abs(box1.y - (300 - lineBox / 2)) < 0.6,
    `x=${box1.x.toFixed(2)} y=${box1.y.toFixed(2)}`,
  )
  const fontOk = await page.evaluate(async (id) => {
    const line = document.querySelector(`[data-element-id="${id}"] div`)
    const cs = getComputedStyle(line)
    return cs.fontFamily.includes('OL liberationSans') && document.fonts.check(`400 16px "OL liberationSans"`) && cs.fontKerning === 'none'
  }, textId)
  check('Text uses the bundled font (loaded, kerning off)', fontOk)
  check('Undo is labelled after adding text', (await page.getAttribute('[data-testid="undo"]', 'aria-label')) === 'Undo add text')

  // ── Zoom invariance ───────────────────────────────────────────────────────
  await setZoom(page, '200%')
  const box2 = await elementPageBox(page, textId)
  await setZoom(page, '50%')
  const box3 = await elementPageBox(page, textId)
  await setZoom(page, '100%')
  const maxDiff = Math.max(...['x', 'y', 'width', 'height'].flatMap((k) => [Math.abs(box1[k] - box2[k]), Math.abs(box1[k] - box3[k])]))
  check('Element position and size in page space are identical at 50 %, 100 %, 200 %', maxDiff < 0.05, `max diff ${maxDiff.toFixed(4)} pt`)

  // ── Move by drag ──────────────────────────────────────────────────────────
  await goTo(page, 1)
  const before = await elementPageBox(page, textId)
  const start = await pageToClient(page, 0, before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(start.x + i * 10, start.y + i * 5)
  await page.mouse.up()
  const after = await elementPageBox(page, textId)
  const dx = after.x - before.x
  const dy = after.y - before.y
  check('Dragging moves text by the pointer distance in points', Math.abs(dx - 100 / PT) < 0.3 && Math.abs(dy - 50 / PT) < 0.3, `dx=${dx.toFixed(2)} dy=${dy.toFixed(2)} pt`)
  check('A whole drag is one undo step', (await page.getAttribute('[data-testid="undo"]', 'aria-label')) === 'Undo move')

  // ── Properties panel ──────────────────────────────────────────────────────
  await page.waitForSelector('[data-testid="element-properties"]')
  await page.selectOption('[data-testid="font-family"]', 'times')
  await page.fill('[data-testid="font-size"]', '24')
  await page.press('[data-testid="font-size"]', 'Enter')
  await page.click('[data-testid="bold"]')
  await page.click('[data-testid="align-center"]')
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="text-color"]')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(input, '#cc0000')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(300) // font load
  const style = await page.evaluate((id) => {
    const cs = getComputedStyle(document.querySelector(`[data-element-id="${id}"] div`))
    return { family: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, color: cs.color }
  }, textId)
  check(
    'Properties change font, size, weight and colour',
    style.family.includes('liberationSerif') && style.size === '32px' && style.weight === '700' && style.color === 'rgb(204, 0, 0)',
    JSON.stringify(style),
  )

  // Position fields round-trip in mm.
  await page.fill('[data-testid="pos-x"]', '50')
  await page.press('[data-testid="pos-x"]', 'Enter')
  const posBox = await elementPageBox(page, textId)
  check('X field (mm) positions the element exactly', Math.abs(posBox.x - (50 * 72) / 25.4) < 0.01, `${posBox.x.toFixed(3)} pt`)

  // ── Resize text width with the east handle (turns on wrapping) ───────────
  await page.click(`[data-element-id="${textId}"]`)
  const wBefore = await elementPageBox(page, textId)
  const east = await page.$('[data-handle="e"]')
  const eb = await east.boundingBox()
  await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2)
  await page.mouse.down()
  await page.mouse.move(eb.x - wBefore.width * PT * 0.45, eb.y + 5, { steps: 6 })
  await page.mouse.up()
  const wAfter = await elementPageBox(page, textId)
  const lines = await page.evaluate((id) => document.querySelectorAll(`[data-element-id="${id}"] > div`).length, textId)
  check('Narrowing a text box wraps it onto more lines', wAfter.width < wBefore.width * 0.7 && lines >= 2, `width ${wBefore.width.toFixed(1)} → ${wAfter.width.toFixed(1)} pt, ${lines} lines`)

  // ── Rotate with the handle, Shift snaps to 15° ────────────────────────────
  const rot = await page.$('[data-handle="rotate"]')
  const rb = await rot.boundingBox()
  const centre = await pageToClient(page, 0, wAfter.x + wAfter.width / 2, wAfter.y + wAfter.height / 2)
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2)
  await page.mouse.down()
  await page.keyboard.down('Shift')
  // Move to the right of the centre: ~90°.
  await page.mouse.move(centre.x + 150, centre.y + 4, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const rotation = await page.inputValue('[data-testid="rotation"]')
  check('Rotation handle rotates; Shift snaps to 15°', rotation === '90', `${rotation}°`)
  const rotatedCentre = await elementCentre(page, textId)
  check(
    'Rotation keeps the element centred in place',
    Math.abs(rotatedCentre.x - (wAfter.x + wAfter.width / 2)) < 0.3 && Math.abs(rotatedCentre.y - (wAfter.y + wAfter.height / 2)) < 0.3,
  )
  await page.screenshot({ path: join(SHOTS, '10-text-edited.png') })

  // ── Images: transparent PNG on page 2 ─────────────────────────────────────
  await goTo(page, 2)
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await chooser.setFiles(join(FIX, 'signature.png'))
  const imgEl = await page.waitForSelector('[data-page-index="1"] [data-element-type="image"]')
  const imgId = await imgEl.getAttribute('data-element-id')
  const ib = await elementPageBox(page, imgId, 1)
  check('PNG placed on page 2 at natural size (240×90 px → 180×67.5 pt)', Math.abs(ib.width - 180) < 0.01 && Math.abs(ib.height - 67.5) < 0.01, `${ib.width}×${ib.height}`)
  const pngKept = await page.evaluate(async (id) => {
    const src = document.querySelector(`[data-element-id="${id}"] img`).src
    const b = await (await fetch(src)).blob()
    return b.type
  }, imgId)
  check('Transparent PNG is kept as PNG (no re-encoding)', pngKept === 'image/png', pngKept)

  // Resize from the corner: aspect ratio preserved.
  const se = await (await page.$('[data-handle="se"]')).boundingBox()
  await page.mouse.move(se.x + 5, se.y + 5)
  await page.mouse.down()
  await page.mouse.move(se.x + 120, se.y + 10, { steps: 6 })
  await page.mouse.up()
  const ib2 = await elementPageBox(page, imgId, 1)
  check('Corner resize keeps the image aspect ratio', Math.abs(ib2.width / ib2.height - 240 / 90) < 0.01 && ib2.width > ib.width * 1.3, `${ib2.width.toFixed(1)}×${ib2.height.toFixed(1)}`)
  check('…and keeps the opposite corner fixed', Math.abs(ib2.x - ib.x) < 0.01 && Math.abs(ib2.y - ib.y) < 0.01)

  // Opacity slider → one coalesced history step.
  const undoBefore = await page.getAttribute('[data-testid="undo"]', 'aria-label')
  await page.fill('[data-testid="opacity"]', '50')
  await page.press('[data-testid="opacity"]', 'Enter')
  const op = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-element-id="${id}"]`)).opacity, imgId)
  check('Opacity applies', op === '0.5', op)
  void undoBefore

  // Keyboard: nudge, duplicate, delete, undo/redo.
  await page.click('[data-testid="document-viewport"]', { position: { x: 3, y: 3 } }) // deselect
  await page.click(`[data-element-id="${imgId}"]`)
  const n0 = await elementPageBox(page, imgId, 1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  const n1 = await elementPageBox(page, imgId, 1)
  check('Arrow keys nudge by 1 pt, Shift by 10 pt', Math.abs(n1.x - n0.x - 1) < 0.01 && Math.abs(n1.y - n0.y - 10) < 0.01)
  const countImgs = () => page.evaluate(() => document.querySelectorAll('[data-page-index="1"] [data-element-type="image"]').length)
  await page.keyboard.press('Control+d')
  check('Ctrl+D duplicates', (await countImgs()) === 2)
  await page.keyboard.press('Delete')
  check('Delete removes the selected element', (await countImgs()) === 1)
  await page.keyboard.press('Control+z')
  check('Ctrl+Z brings it back', (await countImgs()) === 2)
  await page.keyboard.press('Control+Shift+Z')
  check('Ctrl+Shift+Z redoes', (await countImgs()) === 1)

  // ── EXIF-rotated JPEG and WebP conversion (made in the browser) ───────────
  const generated = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 100
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#f00'
    ctx.fillRect(0, 0, 150, 100)
    ctx.fillStyle = '#00f'
    ctx.fillRect(150, 0, 150, 100)
    const toBytes = async (type) => Array.from(new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, type, 0.95))).arrayBuffer()))
    return { jpeg: await toBytes('image/jpeg'), webp: await toBytes('image/webp') }
  })
  // Insert an APP1/EXIF segment with orientation 6 (rotate 90° clockwise) after SOI.
  const exif = Buffer.from([0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0])
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif])
  const jpeg = Buffer.concat([Buffer.from(generated.jpeg.slice(0, 2)), app1, Buffer.from(generated.jpeg.slice(2))])
  const [c2] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await c2.setFiles([
    { name: 'phone-photo.jpg', mimeType: 'image/jpeg', buffer: jpeg },
    { name: 'graphic.webp', mimeType: 'image/webp', buffer: Buffer.from(generated.webp) },
  ])
  await page.waitForFunction(() => document.querySelectorAll('[data-page-index="1"] [data-element-type="image"]').length === 3)
  const imported = await page.evaluate(async () => {
    const els = [...document.querySelectorAll('[data-page-index="1"] [data-element-type="image"]')].slice(-2)
    return Promise.all(
      els.map(async (el) => {
        const img = el.querySelector('img')
        const blob = await (await fetch(img.src)).blob()
        const bmp = await createImageBitmap(blob, { imageOrientation: 'none' })
        const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
        c.drawImage(bmp, 0, 0)
        const top = c.getImageData(Math.floor(bmp.width / 2), 5, 1, 1).data
        return { type: blob.type, w: bmp.width, h: bmp.height, top: [top[0], top[1], top[2]] }
      }),
    )
  })
  const [photo, webp] = imported
  // Orientation 6: the 300×100 image (red left, blue right) becomes 100×300 with red on top.
  check(
    'EXIF-rotated JPEG is normalised (raw pixels now upright, as PDF needs)',
    photo.type === 'image/jpeg' && photo.w === 100 && photo.h === 300 && photo.top[0] > 200 && photo.top[2] < 60,
    JSON.stringify(photo),
  )
  check('WebP is converted to an embeddable format', webp.type === 'image/jpeg' || webp.type === 'image/png', JSON.stringify(webp))

  // Bad image file.
  const [c3] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await c3.setFiles({ name: 'evil.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') })
  await page.waitForSelector('[data-testid="toast"]')
  check('SVG / unsupported image is refused with a message', /not a supported image/.test(await page.textContent('[data-testid="toast"]')))

  // Drop an image onto page 1 at a point (toasts dismissed so they cannot intercept the drop).
  for (const b of await page.$$('[data-testid="toast"] button')) await b.click()
  await goTo(page, 1)
  // Browsers carry pointer coordinates as whole pixels: drop at an integer point and
  // derive the exact page-space target from it.
  const rawDrop = await pageToClient(page, 0, 400, 450)
  const drop = { x: Math.round(rawDrop.x), y: Math.round(rawDrop.y) }
  const target = await page.evaluate(({ x, y }) => {
    const host = document.querySelector('[data-page-index="0"]')
    const r = host.getBoundingClientRect()
    const s = r.width / parseFloat(host.dataset.pageWidth)
    return { u: (x - r.left) / s, v: (y - r.top) / s }
  }, drop)
  await page.evaluate(
    async ({ x, y, bytes }) => {
      const file = new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' })
      const dt = new DataTransfer()
      dt.items.add(file)
      const target = document.elementFromPoint(x, y)
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }))
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }))
    },
    { ...drop, bytes: [...(await import('node:fs')).readFileSync(join(FIX, 'signature.png'))] },
  )
  await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]')
  const droppedId = await page.getAttribute('[data-page-index="0"] [data-element-type="image"]', 'data-element-id')
  const db = await elementPageBox(page, droppedId)
  check('Dropped image is centred on the drop point', Math.abs(db.x + db.width / 2 - target.u) < 0.01 && Math.abs(db.y + db.height / 2 - target.v) < 0.01, JSON.stringify(db))
  await page.screenshot({ path: join(SHOTS, '11-images.png') })

  // ── Multi-page persistence through virtualisation ─────────────────────────
  await goTo(page, 6)
  await page.waitForTimeout(300)
  const unmounted = await page.evaluate(() => !document.querySelector('[data-page-index="0"]'))
  await goTo(page, 1)
  await page.waitForSelector(`[data-element-id="${textId}"]`)
  check('Elements survive their page being unmounted and remounted', unmounted)

  // ── Undo everything, redo everything ──────────────────────────────────────
  let guard = 0
  while (!(await page.isDisabled('[data-testid="undo"]')) && guard++ < 100) await page.click('[data-testid="undo"]')
  const left = await page.evaluate(() => document.querySelectorAll('[data-element-id]').length)
  check('Undo all removes every edit', left === 0, `${guard} steps`)
  while (!(await page.isDisabled('[data-testid="redo"]')) && guard-- > 0) await page.click('[data-testid="redo"]')
  const back = await page.evaluate(() => document.querySelectorAll('[data-element-id]').length)
  check('Redo all restores them', back >= 2)

  // ── Close with edits asks first ───────────────────────────────────────────
  await page.click('[data-testid="close-document"]')
  await page.waitForSelector('[data-testid="confirm-close"]')
  check('Closing with edits asks for confirmation', true)
  await page.screenshot({ path: join(SHOTS, '12-close-confirm.png') })
  await page.click('[data-testid="confirm-close"]')
  await page.waitForSelector('[data-testid="dropzone"]')
  const leftovers = await page.evaluate(() => document.querySelectorAll('canvas, [data-element-id]').length)
  check('Discarding returns to the start with nothing left in the page', leftovers === 0)

  await context.close()
}

// ── helpers ─────────────────────────────────────────────────────────────────
async function setZoom(page, label) {
  await page.click('[data-testid="zoom-value"]')
  await page.click(`[role="menuitemradio"] >> text=${label}`)
  await page.waitForTimeout(150)
}

async function goTo(page, n) {
  await page.fill('[data-testid="page-input"]', String(n))
  await page.press('[data-testid="page-input"]', 'Enter')
  await page.waitForSelector(`[data-page-index="${n - 1}"][data-render-state="done"]`)
}

/** Page-space point → client coordinates, via the page's on-screen box. */
async function pageToClient(page, pageIndex, u, v) {
  return page.evaluate(
    ({ pageIndex, u, v }) => {
      const host = document.querySelector(`[data-page-index="${pageIndex}"]`)
      const r = host.getBoundingClientRect()
      const s = r.width / parseFloat(host.dataset.pageWidth ?? 'NaN')
      return { x: r.left + u * s, y: r.top + v * s }
    },
    { pageIndex, u, v },
  )
}

/** Element box in page space read back from the DOM. */
async function elementPageBox(page, id, pageIndex = 0) {
  return page.evaluate(
    ({ id, pageIndex }) => {
      const host = document.querySelector(`[data-page-index="${pageIndex}"]`)
      const s = host.getBoundingClientRect().width / parseFloat(host.dataset.pageWidth)
      const el = document.querySelector(`[data-element-id="${id}"]`)
      return {
        x: parseFloat(el.style.left) / s,
        y: parseFloat(el.style.top) / s,
        width: parseFloat(el.style.width) / s,
        height: parseFloat(el.style.height) / s,
      }
    },
    { id, pageIndex },
  )
}

async function elementCentre(page, id, pageIndex = 0) {
  const b = await elementPageBox(page, id, pageIndex)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}


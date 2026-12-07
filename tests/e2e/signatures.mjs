// Phase 3 — signatures and stamps in a real browser.
import { join } from 'node:path'

const PT = 96 / 72

export async function runSignatureTests({ browser, BASE, FIX, SHOTS, check, consoleErrors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))

  await page.goto(BASE)
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await page.waitForSelector('[data-testid="editor"]')
  await setZoom(page, '100%')
  await goTo(page, 2)

  // ── Draw a signature, place it on page 2 ──────────────────────────────────
  await page.click('[data-testid="tool-signature"]')
  await page.waitForSelector('[data-testid="mark-dialog"]')
  const notice = await page.textContent('[data-testid="mark-notice"]')
  check('Signature dialog states it is a visual, not a digital, signature', /not a certified digital signature/.test(notice) && /authorised/.test(notice))
  check('Add is disabled until something is drawn', await page.isDisabled('[data-testid="mark-confirm"]'))

  const pad = await (await page.$('[data-testid="signature-pad"]')).boundingBox()
  await drawScribble(page, pad)
  await page.click('[data-testid="mark-confirm"]')
  const sig = await page.waitForSelector('[data-page-index="1"] [data-element-role="signature"]')
  const sigId = await sig.getAttribute('data-element-id')
  const sb = await box(page, sigId, 1)
  check('Drawn signature lands on page 2 at signature size (150 pt wide)', Math.abs(sb.width - 150) < 0.01, `${sb.width.toFixed(1)} × ${sb.height.toFixed(1)} pt`)
  const drawn = await inspectImage(page, sigId, [[0.0, 0.0], [0.99, 0.99]])
  check(
    'Drawn signature is a high-resolution transparent PNG cropped to the ink',
    drawn.type === 'image/png' && drawn.width >= 600 && drawn.samples.every((s) => s[3] === 0) && drawn.opaqueFraction > 0.01,
    `${drawn.width}×${drawn.height}px, ink ${(drawn.opaqueFraction * 100).toFixed(1)}%`,
  )
  check('Properties identify it as a visual signature', (await page.textContent('aside[aria-label="Properties"] h2')) === 'Signature properties' && (await page.isVisible('[data-testid="role-notice"]')))

  // Move, resize, rotate, opacity — the shared image tools.
  const centre = await pageToClient(page, 1, sb.x + sb.width / 2, sb.y + sb.height / 2)
  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down()
  await page.mouse.move(centre.x + 120, centre.y + 60, { steps: 8 })
  await page.mouse.up()
  const moved = await box(page, sigId, 1)
  check('Signature moves by drag', Math.abs(moved.x - sb.x - 120 / PT) < 0.3 && Math.abs(moved.y - sb.y - 60 / PT) < 0.3)
  const se = await (await page.$('[data-handle="se"]')).boundingBox()
  await page.mouse.move(se.x + 5, se.y + 5)
  await page.mouse.down()
  await page.mouse.move(se.x + 60, se.y + 40, { steps: 5 })
  await page.mouse.up()
  const resized = await box(page, sigId, 1)
  check('Signature resizes keeping its aspect ratio', resized.width > moved.width && Math.abs(resized.width / resized.height - moved.width / moved.height) < 0.01)
  await fillField(page, 'rotation', '-8')
  await fillField(page, 'opacity', '85')
  const st = await page.evaluate((id) => {
    const el = document.querySelector(`[data-element-id="${id}"]`)
    return { transform: el.style.transform, opacity: getComputedStyle(el).opacity }
  }, sigId)
  check('Signature rotates and fades', st.transform === 'rotate(-8deg)' && st.opacity === '0.85', JSON.stringify(st))

  // ── Upload a phone photo of a signature on off-white paper ────────────────
  const scan = await page.evaluate(async () => {
    const c = new OffscreenCanvas(800, 300)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#efeee8'
    ctx.fillRect(0, 0, 800, 300)
    // Paper noise.
    for (let i = 0; i < 4000; i++) {
      const v = 225 + Math.floor(Math.random() * 20)
      ctx.fillStyle = `rgb(${v},${v},${v - 4})`
      ctx.fillRect(Math.random() * 800, Math.random() * 300, 2, 2)
    }
    ctx.strokeStyle = '#1c2f8a'
    ctx.lineWidth = 6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(200, 180)
    ctx.bezierCurveTo(260, 40, 330, 260, 400, 140)
    ctx.bezierCurveTo(450, 70, 520, 230, 600, 120)
    ctx.stroke()
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await page.click('[data-testid="tool-signature"]')
  await page.click('[data-testid="tab-upload"]')
  await page.setInputFiles('[data-testid="mark-file-input"]', { name: 'signature-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(scan) })
  await page.waitForSelector('[data-testid="mark-preview"]')
  await page.waitForFunction(() => !document.querySelector('[data-testid="mark-confirm"]').disabled)
  check('“Remove white background” is on for an image without transparency', await page.isChecked('[data-testid="remove-bg"]'))
  const preview = await inspectSrc(page, await page.getAttribute('[data-testid="mark-preview"]', 'src'), [[0.01, 0.02], [0.99, 0.98]])
  check(
    'Paper becomes transparent, ink stays opaque and blue, margins are trimmed',
    preview.samples.every((s) => s[3] === 0) && preview.width < 500 && preview.height < 250 && preview.inkBlue,
    `${preview.width}×${preview.height}px, corners ${JSON.stringify(preview.samples)}`,
  )
  await page.screenshot({ path: join(SHOTS, '13-signature-upload.png') })
  // Turning it off shows the original paper again.
  await page.click('[data-testid="remove-bg"]')
  await page.waitForFunction(() => !document.querySelector('[data-testid="mark-confirm"]').disabled)
  await page.waitForTimeout(150)
  const raw = await inspectSrc(page, await page.getAttribute('[data-testid="mark-preview"]', 'src'), [[0.01, 0.02]])
  check('Turning background removal off keeps the paper', raw.samples[0][3] === 255)
  await page.click('[data-testid="remove-bg"]')
  await page.waitForFunction(() => !document.querySelector('[data-testid="mark-confirm"]').disabled)
  await page.waitForTimeout(150)
  await page.click('[data-testid="mark-confirm"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-page-index="1"] [data-element-role="signature"]').length === 2)
  const workerUsed = await page.evaluate(() => performance.getEntriesByType('resource').some((e) => /imageProcessing\.worker/.test(e.name)))
  check('Image processing ran in a Web Worker', workerUsed)

  // ── Reuse from this session ───────────────────────────────────────────────
  await page.click('[data-testid="tool-signature"]')
  await page.waitForSelector('[data-testid="saved-mark"]')
  const savedCount = await page.$$eval('[data-testid="saved-mark"]', (els) => els.length)
  check('Both signatures are offered for reuse in this session', savedCount === 2)
  await page.click('[data-testid="saved-mark"] >> nth=0')
  await page.waitForFunction(() => document.querySelectorAll('[data-page-index="1"] [data-element-role="signature"]').length === 3)
  check('Choosing a saved signature places it', true)

  // ── Company stamp ─────────────────────────────────────────────────────────
  const stampBytes = await page.evaluate(async () => {
    const c = new OffscreenCanvas(400, 400)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 400, 400)
    ctx.strokeStyle = '#c81e1e'
    ctx.lineWidth = 14
    ctx.beginPath()
    ctx.arc(200, 200, 170, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = '#c81e1e'
    ctx.font = 'bold 48px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('ACME', 200, 215)
    const blob = await c.convertToBlob({ type: 'image/png' })
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await page.keyboard.press('Escape')
  await page.click('[data-testid="tool-stamp"]')
  await page.waitForSelector('[data-testid="mark-dialog"]')
  check('Stamp dialog warns it does not certify the document', /does not certify/.test(await page.textContent('[data-testid="mark-notice"]')))
  await page.setInputFiles('[data-testid="mark-file-input"]', { name: 'company-stamp.png', mimeType: 'image/png', buffer: Buffer.from(stampBytes) })
  await page.waitForFunction(() => !document.querySelector('[data-testid="mark-confirm"]')?.disabled)
  await page.waitForTimeout(150)
  await page.click('[data-testid="mark-confirm"]')
  const stamp = await page.waitForSelector('[data-page-index="1"] [data-element-role="stamp"]')
  const stampId = await stamp.getAttribute('data-element-id')
  const stb = await box(page, stampId, 1)
  check('Stamp placed at stamp size (113 pt ≈ 40 mm)', Math.abs(stb.width - 113) < 0.01 && Math.abs(stb.height - 113) < 0.01)
  const stampPx = await inspectImage(page, stampId, [[0.5, 0.3], [0.02, 0.02]])
  check('Stamp: white removed, red ink kept', stampPx.samples.every((s) => s[3] === 0) && stampPx.redInk, JSON.stringify(stampPx.samples))
  // Place it next to the first signature, half transparent.
  const sig1 = await box(page, sigId, 1)
  await fillField(page, 'pos-x', String(((sig1.x + sig1.width + 10) * 25.4) / 72))
  await fillField(page, 'pos-y', String(((sig1.y - 20) * 25.4) / 72))
  await fillField(page, 'opacity', '70')
  const stb2 = await box(page, stampId, 1)
  const stOp = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-element-id="${id}"]`)).opacity, stampId)
  check('Stamp positioned next to the signature and set to 70 % opacity', Math.abs(stb2.x - (sig1.x + sig1.width + 10)) < 0.05 && stOp === '0.7')
  check('Properties identify it as a stamp', (await page.textContent('aside[aria-label="Properties"] h2')) === 'Stamp properties')
  // Original page content is untouched: the page bitmap still has its markers.
  const markers = await page.evaluate(() => {
    const host = document.querySelector('[data-page-index="1"]')
    const canvas = host.querySelector('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const s = canvas.width / parseFloat(host.dataset.pageWidth)
    return [...ctx.getImageData(Math.floor(90 * s), Math.floor(90 * s), 1, 1).data.slice(0, 3)]
  })
  check('Original page content is intact under the overlays', markers[0] > 200 && markers[1] < 60, JSON.stringify(markers))
  await page.click('[data-testid="document-viewport"]', { position: { x: 3, y: 3 } })
  await page.screenshot({ path: join(SHOTS, '14-signature-and-stamp.png') })

  // ── Remove background on an ordinary image, undoable ──────────────────────
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await chooser.setFiles({ name: 'scan.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(scan) })
  const plain = await page.waitForSelector('[data-page-index="1"] [data-element-role="image"]')
  const plainId = await plain.getAttribute('data-element-id')
  const srcBefore = await page.getAttribute(`[data-element-id="${plainId}"] img`, 'src')
  await page.click('[data-testid="remove-bg-action"]')
  await page.waitForFunction(([id, s]) => document.querySelector(`[data-element-id="${id}"] img`).src !== s, [plainId, srcBefore])
  const cleaned = await inspectImage(page, plainId, [[0.01, 0.02]])
  check('“Remove white background” works on a placed image', cleaned.samples[0][3] === 0 && cleaned.type === 'image/png')
  await page.click('[data-testid="undo"]')
  check('…and is undoable', (await page.getAttribute(`[data-element-id="${plainId}"] img`, 'src')) === srcBefore)

  // A clean transparent PNG is left alone by default.
  await page.click('[data-testid="tool-signature"]')
  await page.click('[data-testid="tab-upload"]')
  await page.setInputFiles('[data-testid="mark-file-input"]', join(FIX, 'signature.png'))
  await page.waitForSelector('[data-testid="mark-preview"]')
  check('Transparent PNG: background removal is off by default', !(await page.isChecked('[data-testid="remove-bg"]')))
  await page.keyboard.press('Escape')

  // ── Session library is cleared when the document closes ───────────────────
  await page.click('[data-testid="close-document"]')
  await page.click('[data-testid="confirm-close"]')
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await page.waitForSelector('[data-testid="editor"]')
  await page.click('[data-testid="tool-signature"]')
  await page.waitForSelector('[data-testid="mark-dialog"]')
  check('Closing the document forgets saved signatures', (await page.$$('[data-testid="saved-mark"]')).length === 0)
  await page.keyboard.press('Escape')
  await context.close()

  // ── Mobile: insert menu reaches signatures ────────────────────────────────
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const m = await mobile.newPage()
  m.on('pageerror', (e) => consoleErrors.push(String(e)))
  await m.goto(BASE)
  await m.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await m.waitForSelector('[data-testid="editor"]')
  await m.click('[data-testid="mobile-add"]')
  await m.click('[role="menuitem"] >> text=Signature')
  await m.waitForSelector('[data-testid="signature-pad"]')
  const padM = await (await m.$('[data-testid="signature-pad"]')).boundingBox()
  check('Signature pad fits a phone screen', padM.width <= 390 && padM.width > 250, `${padM.width}px wide`)
  await m.waitForTimeout(400) // let the dialog's fade-in finish
  await m.screenshot({ path: join(SHOTS, '15-mobile-signature.png') })
  await mobile.close()
}

// ── helpers ─────────────────────────────────────────────────────────────────
async function drawScribble(page, pad) {
  const strokes = [
    [[0.15, 0.6], [0.22, 0.3], [0.3, 0.7], [0.38, 0.35], [0.46, 0.65], [0.55, 0.4]],
    [[0.6, 0.55], [0.68, 0.3], [0.75, 0.62], [0.85, 0.45]],
  ]
  for (const s of strokes) {
    await page.mouse.move(pad.x + s[0][0] * pad.width, pad.y + s[0][1] * pad.height)
    await page.mouse.down()
    for (const [u, v] of s.slice(1)) await page.mouse.move(pad.x + u * pad.width, pad.y + v * pad.height, { steps: 6 })
    await page.mouse.up()
  }
}

async function fillField(page, id, value) {
  await page.fill(`[data-testid="${id}"]`, value)
  await page.press(`[data-testid="${id}"]`, 'Enter')
}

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

async function pageToClient(page, pageIndex, u, v) {
  return page.evaluate(
    ({ pageIndex, u, v }) => {
      const host = document.querySelector(`[data-page-index="${pageIndex}"]`)
      const r = host.getBoundingClientRect()
      const s = r.width / parseFloat(host.dataset.pageWidth)
      return { x: r.left + u * s, y: r.top + v * s }
    },
    { pageIndex, u, v },
  )
}

async function box(page, id, pageIndex) {
  return page.evaluate(
    ({ id, pageIndex }) => {
      const host = document.querySelector(`[data-page-index="${pageIndex}"]`)
      const s = host.getBoundingClientRect().width / parseFloat(host.dataset.pageWidth)
      const el = document.querySelector(`[data-element-id="${id}"]`)
      return { x: parseFloat(el.style.left) / s, y: parseFloat(el.style.top) / s, width: parseFloat(el.style.width) / s, height: parseFloat(el.style.height) / s }
    },
    { id, pageIndex },
  )
}

async function inspectImage(page, elementId, points) {
  const src = await page.getAttribute(`[data-element-id="${elementId}"] img`, 'src')
  return inspectSrc(page, src, points)
}

/** Decodes an image URL and reports type, size, sampled RGBA and ink statistics. */
async function inspectSrc(page, src, points) {
  return page.evaluate(
    async ({ src, points }) => {
      const blob = await (await fetch(src)).blob()
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true })
      c.drawImage(bmp, 0, 0)
      const data = c.getImageData(0, 0, bmp.width, bmp.height).data
      let opaque = 0
      let blue = 0
      let red = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 200) {
          opaque++
          if (data[i + 2] > data[i] + 40) blue++
          if (data[i] > 150 && data[i + 1] < 90) red++
        }
      }
      const samples = points.map(([u, v]) => {
        const x = Math.min(bmp.width - 1, Math.floor(u * bmp.width))
        const y = Math.min(bmp.height - 1, Math.floor(v * bmp.height))
        return [...data.slice((y * bmp.width + x) * 4, (y * bmp.width + x) * 4 + 4)]
      })
      return {
        type: blob.type,
        width: bmp.width,
        height: bmp.height,
        samples,
        opaqueFraction: opaque / (data.length / 4),
        inkBlue: opaque > 0 && blue / opaque > 0.8,
        redInk: opaque > 0 && red / opaque > 0.8,
      }
    },
    { src, points },
  )
}

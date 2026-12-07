// End-to-end checks in a real Chrome against the production build.
// Usage: npm run build && npm run test:e2e
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { runEditingTests } from './editing.mjs'
import { runSignatureTests } from './signatures.mjs'
import { runPhase4Tests } from './phase4.mjs'
import { runPhase5Tests } from './phase5.mjs'
import { runPhase6Tests } from './phase6.mjs'
import { runAreaTests, runObjectTests } from './objects.mjs'

const ROOT = resolve(import.meta.dirname, '../..')
const FIX = join(ROOT, 'tests/fixtures')
const SHOTS = join(ROOT, 'test-results')
const PORT = 4317
const BASE = `http://localhost:${PORT}/`
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const LARGE_PDF = process.env.LARGE_PDF ?? '/usr/share/doc/virtualbox-7.2/UserManual.pdf'
const TEXT_PDF = process.env.TEXT_PDF ?? '/usr/share/doc/shared-mime-info/shared-mime-info-spec.pdf'

mkdirSync(SHOTS, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res())
  server.on('exit', (c) => rej(new Error(`preview exited ${c}`)))
  setTimeout(() => rej(new Error('preview did not start')), 15000)
})

const browser = await chromium.launch({ executablePath: CHROME, headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const consoleErrors = []
  const foreignRequests = []
  // Errors from blob: URLs are expected: the test fetches a revoked URL on purpose.
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('blob:') && consoleErrors.push(m.text()))
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('request', (r) => {
    const url = r.url()
    if (!url.startsWith(BASE) && !url.startsWith('blob:') && !url.startsWith('data:')) foreignRequests.push(url)
  })

  const upload = async (file) => page.setInputFiles('[data-testid="file-input"]', file)
  const waitEditor = () => page.waitForSelector('[data-testid="editor"]', { timeout: 30000 })
  const waitRendered = (n = 1) =>
    page.waitForFunction((n) => document.querySelectorAll('[data-render-state="done"]').length >= n, n, { timeout: 30000 })
  const closeDoc = async () => {
    await page.click('[data-testid="close-document"]')
    await page.waitForSelector('[data-testid="dropzone"]')
  }

  // ONLY=phase5 / ONLY=phase6 runs just those checks (handy while iterating).
  const only = process.env.ONLY
  if (!only || only === 'skip4') {
    // ── Landing ───────────────────────────────────────────────────────────────
    await page.goto(BASE)
    await page.waitForSelector('[data-testid="dropzone"]')
    check('Landing page renders with upload area', await page.isVisible('text=Drag & drop your PDF here'))
    const pdfjsLoadedEarly = await page.evaluate(() =>
      performance.getEntriesByType('resource').some((e) => /pdf\.worker|\/pdfjs-[^/]*\.js$/.test(e.name)),
    )
    check('pdf.js is not downloaded until a file is opened', !pdfjsLoadedEarly)
    await page.screenshot({ path: join(SHOTS, '01-landing.png'), fullPage: true })

    // ── Invalid files ─────────────────────────────────────────────────────────
    await upload(join(FIX, 'notes.txt'))
    check('Non-PDF file is rejected with a message', await page.isVisible('[role="alert"] >> text=is not a PDF'))
    await upload(join(FIX, 'not-a-pdf.pdf'))
    check('Renamed non-PDF is rejected by signature check', await page.isVisible('[role="alert"] >> text=does not contain PDF data'))
    await upload(join(FIX, 'truncated.pdf'))
    await page.waitForSelector('[role="alert"]', { timeout: 15000 })
    const truncMsg = await page.textContent('[role="alert"]')
    check('Corrupted PDF shows a friendly error', /could not be read|damaged/i.test(truncMsg ?? ''), truncMsg?.trim())
    await page.screenshot({ path: join(SHOTS, '02-error.png') })

    // ── Mixed page sizes / rotations, coordinate accuracy ─────────────────────
    await upload(join(FIX, 'mixed-pages.pdf'))
    await waitEditor()
    await waitRendered(1)
    check('Editor opens with file name', (await page.textContent('[data-testid="file-name"]')) === 'mixed-pages.pdf')
    check('Page count shown', (await page.textContent('[data-testid="page-count"]'))?.includes('6'))

    const markerCheck = async (zoomLabel) => {
      const failures = []
      for (let i = 0; i < 6; i++) {
        await page.fill('[data-testid="page-input"]', String(i + 1))
        await page.press('[data-testid="page-input"]', 'Enter')
        await page.waitForFunction((i) => document.querySelector(`[data-page-index="${i}"][data-render-state="done"] canvas`), i, { timeout: 15000 })
        await page.waitForTimeout(250) // let any zoom re-render settle
        const r = await page.evaluate((i) => {
          const host = document.querySelector(`[data-page-index="${i}"]`)
          return { boxW: parseFloat(host.style.width), boxH: parseFloat(host.style.height) }
        }, i)
        // Sample in the page: points -> canvas pixels via canvas.width / page width in points.
        const px = await page.evaluate(
          ({ i, pts }) => {
            const host = document.querySelector(`[data-page-index="${i}"]`)
            const canvas = host.querySelector('canvas')
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            return pts.map(([fu, fv, ptW, ptH]) => {
              // fu/fv in points; convert with the canvas-to-points ratio on each axis.
              const x = Math.floor((fu / ptW) * canvas.width)
              const y = Math.floor((fv / ptH) * canvas.height)
              return Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
            })
          },
          { i, pts: pagePoints(i) },
        )
        const [red, blue, white] = px
        const isRed = red[0] > 200 && red[1] < 60 && red[2] < 60
        const isBlue = blue[2] > 200 && blue[0] < 60 && blue[1] < 60
        const isWhite = white.every((c) => c > 240)
        const expectedRatio = PAGE_SIZES[i][0] / PAGE_SIZES[i][1]
        const ratioOk = Math.abs(r.boxW / r.boxH - expectedRatio) < 0.01
        if (!(isRed && isBlue && isWhite && ratioOk)) failures.push(`p${i + 1} red=${red} blue=${blue} white=${white} ratio=${(r.boxW / r.boxH).toFixed(3)}/${expectedRatio.toFixed(3)}`)
      }
      check(`Markers land at the expected page-space positions on all 6 pages (${zoomLabel})`, failures.length === 0, failures.join('; '))
    }

    // Displayed page sizes in points (rotation + crop applied).
    const PAGE_SIZES = [
      [595.28, 841.89],
      [792, 612],
      [792, 612],
      [350, 430], // pdf-lib setCropBox(x, y, width, height)
      [430, 350],
      [419.53, 595.28],
    ]
    function pagePoints(i) {
      const [w, h] = PAGE_SIZES[i]
      return [
        [90, 90, w, h], // centre of red marker
        [w - 90, h - 90, w, h], // centre of blue marker
        [w - 90, 90, w, h], // top-right: must be empty (catches mirrored / rotated rendering)
      ]
    }

    await markerCheck('initial zoom')
    await page.screenshot({ path: join(SHOTS, '03-editor-mixed.png') })

    // Zoom in via shortcut, verify re-render and accuracy.
    const z0 = await page.textContent('[data-testid="zoom-value"]')
    await page.click('[data-testid="document-viewport"]', { position: { x: 5, y: 5 } })
    await page.keyboard.press('Control+=')
    await page.keyboard.press('Control+=')
    const z1 = await page.textContent('[data-testid="zoom-value"]')
    check('Ctrl+= zooms in', z0 !== z1, `${z0} → ${z1}`)
    await markerCheck(`zoom ${z1}`)

    // Zoom via menu to 300 % and check canvas density + accuracy.
    await page.click('[data-testid="zoom-value"]')
    await page.click('[role="menuitemradio"] >> text=300%')
    await markerCheck('zoom 300%')
    await page.click('[data-testid="zoom-value"]')
    await page.click('[role="menuitemradio"] >> text=Fit page')
    await markerCheck('fit page')
    await page.screenshot({ path: join(SHOTS, '04-fit-page.png') })

    // Ctrl+wheel keeps the point under the cursor fixed.
    await page.click('[data-testid="zoom-value"]')
    await page.click('[role="menuitemradio"] >> text=100%')
    await page.fill('[data-testid="page-input"]', '1')
    await page.press('[data-testid="page-input"]', 'Enter')
    await page.waitForTimeout(200)
    const vp = await page.$('[data-testid="document-viewport"]')
    const vpBox = await vp.boundingBox()
    // Browsers report pointer positions as whole pixels, so use an integer cursor
    // position and track the document point under it (in page points).
    const cursor = await page.evaluate(() => {
      const host = document.querySelector('[data-page-index="0"]').getBoundingClientRect()
      const s = host.width / 595.28
      const x = Math.round(host.left + 90 * s)
      const y = Math.round(host.top + 90 * s)
      return { x, y, u: (x - host.left) / s, v: (y - host.top) / s }
    })
    await page.mouse.move(cursor.x, cursor.y)
    const drifts = []
    for (let k = 0; k < 4; k++) {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, -100)
      await page.keyboard.up('Control')
      await page.waitForTimeout(50)
      drifts.push(
        await page.evaluate(({ x, y, u, v }) => {
          const host = document.querySelector('[data-page-index="0"]').getBoundingClientRect()
          const s = host.width / 595.28
          return { d: Math.hypot(host.left + u * s - x, host.top + v * s - y), zoom: s / (96 / 72) }
        }, cursor),
      )
    }
    const worst = Math.max(...drifts.map((d) => d.d))
    const finalZoom = drifts.at(-1).zoom
    check(
      'Ctrl+wheel zoom keeps the point under the cursor fixed',
      worst < 1.5 && finalZoom > 1.2,
      `max drift ${worst.toFixed(2)}px over 4 steps, ending at ${(finalZoom * 100).toFixed(0)}%`,
    )
    void vpBox

    // Thumbnails and navigation.
    await page.waitForFunction(() => document.querySelectorAll('[data-thumb] img').length >= 6, null, { timeout: 15000 })
    check('Thumbnails render for all pages', true)
    await page.click('button[aria-label="Go to page 5"]')
    await page.waitForTimeout(200)
    check('Clicking a thumbnail navigates', (await page.inputValue('[data-testid="page-input"]')) === '5')
    const thumbUrl = await page.getAttribute('[data-thumb="0"] img', 'src')

    // Close: resources released.
    await closeDoc()
    const after = await page.evaluate(async (url) => {
      let revoked = false
      try {
        await fetch(url)
      } catch {
        revoked = true
      }
      return { canvases: document.querySelectorAll('canvas').length, revoked }
    }, thumbUrl)
    check('Closing releases canvases and revokes object URLs', after.canvases === 0 && after.revoked, JSON.stringify(after))

    // ── Password-protected ────────────────────────────────────────────────────
    await upload(join(FIX, 'encrypted.pdf'))
    await page.waitForSelector('[data-testid="password-input"]', { timeout: 15000 })
    await page.fill('[data-testid="password-input"]', 'wrong')
    await page.press('[data-testid="password-input"]', 'Enter')
    await page.waitForSelector('#password-error', { timeout: 15000 })
    check('Wrong password shows an error', true, await page.textContent('#password-error'))
    await page.screenshot({ path: join(SHOTS, '05-password.png') })
    await page.fill('[data-testid="password-input"]', 'secret')
    await page.press('[data-testid="password-input"]', 'Enter')
    await waitEditor()
    await waitRendered(1)
    check('Correct password opens the document', (await page.textContent('[data-testid="page-count"]'))?.includes('6'))
    await closeDoc()

    // ── Real-world documents ──────────────────────────────────────────────────
    if (existsSync(TEXT_PDF)) {
      await upload(TEXT_PDF)
      await waitEditor()
      await waitRendered(1)
      const count = await page.textContent('[data-testid="page-count"]')
      check('Real text PDF opens and renders', true, `${TEXT_PDF.split('/').pop()} ${count}`)
      await page.screenshot({ path: join(SHOTS, '06-real-text-pdf.png') })
      await closeDoc()
    }

    if (existsSync(LARGE_PDF)) {
      const t0 = Date.now()
      await upload(LARGE_PDF)
      await waitEditor()
      await waitRendered(1)
      const openMs = Date.now() - t0
      const count = Number((await page.textContent('[data-testid="page-count"]')).replace(/\D/g, ''))
      check('Large PDF opens', count > 100, `${count} pages, first page visible in ${openMs} ms`)
      // Jump to the end, then the middle; mounted pages must stay bounded.
      for (const target of [count, Math.floor(count / 2)]) {
        await page.fill('[data-testid="page-input"]', String(target))
        await page.press('[data-testid="page-input"]', 'Enter')
        await page.waitForFunction((t) => document.querySelector(`[data-page-index="${t - 1}"][data-render-state="done"]`), target, { timeout: 20000 })
      }
      // Scroll rapidly through a stretch of pages.
      for (let k = 0; k < 30; k++) {
        await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2)
        await page.mouse.wheel(0, 900)
        await page.waitForTimeout(16)
      }
      await page.waitForTimeout(800)
      const mounted = await page.evaluate(() => ({
        pages: document.querySelectorAll('[data-page-index]').length,
        canvases: document.querySelectorAll('canvas').length,
      }))
      check('Virtualisation keeps mounted pages bounded', mounted.pages < 12 && mounted.canvases < 12, JSON.stringify(mounted))
      const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize)
      check('JS heap after browsing the large PDF', true, heap ? `${(heap / 1048576).toFixed(0)} MB` : 'n/a')
      await page.screenshot({ path: join(SHOTS, '07-large-pdf.png') })
      await closeDoc()
    }

    // ── Editing (Phase 2) ─────────────────────────────────────────────────────
    await runEditingTests({ browser, BASE, FIX, SHOTS, check, consoleErrors })

    // ── Signatures & stamps (Phase 3) ─────────────────────────────────────────
    await runSignatureTests({ browser, BASE, FIX, SHOTS, check, consoleErrors })

    // ── Pages, annotations, existing text, OCR (Phase 4) ─────────────────────
    if (process.env.ONLY !== 'skip4') await runPhase4Tests({ browser, BASE, FIX, SHOTS, check, consoleErrors })

    // ── Mobile layout ─────────────────────────────────────────────────────────
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    const m = await mobile.newPage()
    m.on('pageerror', (e) => consoleErrors.push(String(e)))
    await m.goto(BASE)
    await m.screenshot({ path: join(SHOTS, '08-mobile-landing.png') })
    await m.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
    await m.waitForSelector('[data-testid="editor"]')
    await m.waitForFunction(() => document.querySelector('[data-render-state="done"]'))
    const overflow = await m.evaluate(() => {
      const vp = document.querySelector('[data-testid="document-viewport"]')
      return document.documentElement.scrollWidth > window.innerWidth || vp.scrollWidth > vp.clientWidth + 1
    })
    const pageFits = await m.evaluate(() => document.querySelector('[data-page-index="0"]').getBoundingClientRect().width <= window.innerWidth)
    check('Mobile editor fits the screen', !overflow && pageFits)
    await m.screenshot({ path: join(SHOTS, '09-mobile-editor.png') })
    await mobile.close()

  }

  // ── Export (Phase 5) ──────────────────────────────────────────────────────
  if (!only || only === 'skip4' || only === 'phase5') await runPhase5Tests({ browser, BASE, FIX, SHOTS, check, consoleErrors, TEXT_PDF, LARGE_PDF })

  // ── Consistency, large files, mobile (Phase 6) ────────────────────────────
  if (!only || only === 'skip4' || only === 'phase6') await runPhase6Tests({ browser, BASE, FIX, SHOTS, check, consoleErrors, LARGE_PDF })

  // ── Layers and images of the original PDF ─────────────────────────────────
  if (!only || only === 'skip4' || only === 'objects') {
    await runObjectTests({ browser, BASE, FIX, SHOTS, check, consoleErrors })
    await runAreaTests({ browser, BASE, FIX, SHOTS, check, consoleErrors })
  }

  // ── Global ────────────────────────────────────────────────────────────────
  check('No requests to third-party origins', foreignRequests.length === 0, foreignRequests.slice(0, 3).join(', '))
  check('No console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} catch (error) {
  check('E2E run completed', false, String(error?.stack ?? error))
} finally {
  await browser.close()
  server.kill()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`)
process.exit(failed.length ? 1 : 0)

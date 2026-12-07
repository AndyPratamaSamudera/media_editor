// Cross-browser smoke test: the core flow in Chromium, Firefox and WebKit
// (Playwright's builds of each engine). Open → render → edit → export → check
// the downloaded file, plus a password-protected file and a phone viewport.
//
// Usage: npm run build && npx playwright-core install firefox webkit
//        node tests/e2e/smoke.mjs            (all three)
//        BROWSERS=webkit node tests/e2e/smoke.mjs
import { chromium, firefox, webkit } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const ROOT = resolve(import.meta.dirname, '../..')
const FIX = join(ROOT, 'tests/fixtures')
const SHOTS = join(ROOT, 'test-results/smoke')
const PORT = 4322
const BASE = `http://localhost:${PORT}/`
const ENGINES = { chromium, firefox, webkit }
const wanted = (process.env.BROWSERS ?? 'chromium,firefox,webkit').split(',')
mkdirSync(SHOTS, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res())
  setTimeout(() => rej(new Error('preview did not start')), 15000)
})

try {
  for (const name of wanted) {
    const type = ENGINES[name]
    let browser
    try {
      // Chromium: the installed Chrome, as in the main suite.
      browser = await type.launch(name === 'chromium' ? { executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' } : {})
    } catch (e) {
      check(`[${name}] browser starts`, false, String(e).split('\n')[0])
      continue
    }
    const tag = `[${name} ${browser.version()}]`
    try {
      await desktop(browser, tag, name)
      await phone(browser, tag, name)
    } catch (e) {
      check(`${tag} run completed`, false, String(e?.stack ?? e).split('\n').slice(0, 4).join(' | '))
    } finally {
      await browser.close()
    }
  }
} finally {
  server.kill()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed.`)
process.exit(failed.length ? 1 : 0)

async function desktop(browser, tag, name) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  const errors = watch(page)
  await page.goto(BASE)
  await page.waitForSelector('[data-testid="dropzone"]')

  // Open and render.
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  await page.waitForFunction(() => document.querySelectorAll('[data-thumb] img').length >= 3, null, { timeout: 30000 })
  const painted = await page.evaluate(() => {
    const c = document.querySelector('[data-page-index="0"] canvas')
    const s = c.width / 595.28
    const px = c.getContext('2d').getImageData(Math.floor(90 * s), Math.floor(90 * s), 1, 1).data
    return px[0] > 200 && px[1] < 60 && px[2] < 60 // the red marker of page 1
  })
  check(`${tag} opens a PDF, renders pages and thumbnails`, painted)

  // Text with a different font, an image and a shape.
  await page.click('[data-testid="tool-text"]')
  const host = await (await page.$('[data-page-index="0"]')).boundingBox()
  const s = host.width / 595.28
  await page.mouse.click(host.x + 200 * s, host.y + 300 * s)
  await page.waitForSelector('[data-testid="text-editor"]')
  await page.keyboard.type('Smoke test ünïcode')
  await page.keyboard.press('Escape')
  await page.selectOption('[data-testid="font-family"]', 'times')
  await page.fill('[data-testid="font-size"]', '22')
  await page.press('[data-testid="font-size"]', 'Enter')
  await page.keyboard.press('Escape')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="tool-image"]')])
  await chooser.setFiles(join(FIX, 'signature.png'))
  await page.waitForSelector('[data-page-index="0"] [data-element-type="image"]')
  await page.keyboard.press('Escape')
  await page.click('[data-testid="tool-shapes"]')
  await page.mouse.move(host.x + 100 * s, host.y + 500 * s)
  await page.mouse.down()
  await page.mouse.move(host.x + 250 * s, host.y + 600 * s, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.press('Escape')
  const counts = await page.evaluate(() => ['text', 'image', 'shape'].map((t) => document.querySelectorAll(`[data-page-index="0"] [data-element-type="${t}"]`).length))
  check(`${tag} adds text, image and shape`, counts.every((n) => n === 1), counts.join('/'))
  await page.waitForSelector('[data-thumb="0"] [data-thumb-edits="3"]')

  // Export, preview and download.
  await page.click('[data-testid="download"]')
  await page.click('[data-testid="export-create"]')
  await page.waitForSelector('[data-testid="export-preview"]', { timeout: 60000 })
  await page.waitForSelector('[data-preview-page="1"]', { timeout: 30000 })
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="export-download"]')])
  const path = join(SHOTS, `${name}.pdf`)
  await download.saveAs(path)
  const file = await readPdf(readFileSync(path))
  check(
    `${tag} exports a PDF with the edits (text, image, shape, all pages)`,
    file.pages === 6 && file.text.includes('Smoke test ünïcode') && file.images >= 1,
    `${file.pages} pages, ${file.images} image(s), name ${download.suggestedFilename()}`,
  )
  await page.screenshot({ path: join(SHOTS, `${name}-export.png`) })
  await page.keyboard.press('Escape')

  // Password-protected file.
  page.on('dialog', (d) => d.accept())
  await page.click('[data-testid="close-document"]')
  await page.waitForSelector('[data-testid="dropzone"]')
  await page.setInputFiles('[data-testid="file-input"]', join(FIX, 'encrypted.pdf'))
  await page.fill('[data-testid="password-input"]', 'secret')
  await page.press('[data-testid="password-input"]', 'Enter')
  await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  check(`${tag} opens a password-protected PDF`, true)
  check(`${tag} no errors in the console`, errors.length === 0, errors.slice(0, 2).join(' | '))
  await context.close()
}

async function phone(browser, tag, name) {
  // Firefox does not support Playwright's isMobile emulation.
  const mobile = name === 'firefox' ? {} : { isMobile: true }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...mobile })
  const m = await context.newPage()
  const errors = watch(m)
  await m.goto(BASE)
  await m.setInputFiles('[data-testid="file-input"]', join(FIX, 'mixed-pages.pdf'))
  await m.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 30000 })
  const fits = await m.evaluate(() => {
    const vp = document.querySelector('[data-testid="document-viewport"]')
    return document.documentElement.scrollWidth <= window.innerWidth && vp.scrollWidth <= vp.clientWidth + 1
  })
  await m.tap('[data-testid="mobile-add"]')
  await m.tap('[role="menuitem"]:text-is("Text")')
  const host = await (await m.$('[data-page-index="0"]')).boundingBox()
  await m.touchscreen.tap(host.x + host.width * 0.3, host.y + host.height * 0.4)
  await m.waitForSelector('[data-testid="text-editor"]')
  await m.keyboard.type('Tap')
  await m.screenshot({ path: join(SHOTS, `${name}-phone.png`) })
  check(`${tag} phone: layout fits and text can be added by tapping`, fits)
  check(`${tag} phone: no errors in the console`, errors.length === 0, errors.slice(0, 2).join(' | '))
  await context.close()
}

function watch(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (msg) => msg.type() === 'error' && !msg.location().url.startsWith('blob:') && errors.push(msg.text()))
  return errors
}

async function readPdf(buf) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0 }).promise
  let text = ''
  let images = 0
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    text += (await p.getTextContent()).items.map((it) => it.str).join(' ') + '\n'
    const ops = await p.getOperatorList()
    images += ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject).length
  }
  const pages = doc.numPages
  await doc.destroy()
  return { pages, text, images }
}

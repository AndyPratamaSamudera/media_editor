// Performance measurements in real Chrome: open time, main-thread blocking
// (long tasks) while opening, scrolling and exporting, and memory.
// Usage: npm run build && node tests/e2e/perf.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { existsSync, statSync } from 'node:fs'

const ROOT = resolve(import.meta.dirname, '../..')
const PORT = 4318
const BASE = `http://localhost:${PORT}/`
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const FILES = [
  process.env.TEXT_PDF ?? '/usr/share/doc/shared-mime-info/shared-mime-info-spec.pdf',
  process.env.LARGE_PDF ?? '/usr/share/doc/virtualbox-7.2/UserManual.pdf',
].filter(existsSync)

const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res())
  setTimeout(() => rej(new Error('preview did not start')), 15000)
})
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--enable-precise-memory-info'] })
const rows = []
try {
  for (const file of FILES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await page.evaluate(() => {
      window.__long = []
      new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: true })
    })
    const stats = () =>
      page.evaluate(() => {
        const l = window.__long.splice(0)
        return { n: l.length, max: Math.round(Math.max(0, ...l)), total: Math.round(l.reduce((a, b) => a + b, 0)) }
      })
    await stats()
    const t0 = Date.now()
    await page.setInputFiles('[data-testid="file-input"]', file)
    await page.waitForSelector('[data-page-index="0"][data-render-state="done"]', { timeout: 60000 })
    const openMs = Date.now() - t0
    await page.waitForTimeout(1500)
    const openLong = await stats()

    // Scroll quickly through 40 viewport heights.
    const vp = await page.$('[data-testid="document-viewport"]')
    const b = await vp.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    for (let k = 0; k < 40; k++) {
      await page.mouse.wheel(0, 900)
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(1500)
    const scrollLong = await stats()

    // Export with one edit.
    await page.fill('[data-testid="page-input"]', '1')
    await page.press('[data-testid="page-input"]', 'Enter')
    await page.waitForSelector('[data-page-index="0"][data-render-state="done"]')
    await page.waitForTimeout(300)
    await page.click('[data-testid="tool-text"]')
    const host = await (await page.$('[data-page-index="0"]')).boundingBox()
    await page.mouse.click(host.x + 100, host.y + 100)
    await page.waitForSelector('[data-testid="text-editor"]')
    await page.keyboard.type('Perf')
    await page.keyboard.press('Escape')
    await page.click('[data-testid="download"]')
    await page.waitForSelector('[data-testid="export-create"]')
    await stats()
    const s = Date.now()
    await page.click('[data-testid="export-create"]')
    await page.waitForSelector('[data-testid="export-preview"]', { timeout: 240000 })
    const exportMs = Date.now() - s
    const exportLong = await stats()
    const heap = await page.evaluate(() => performance.memory.usedJSHeapSize / 1048576)
    rows.push({
      file: file.split('/').pop(),
      MB: (statSync(file).size / 1048576).toFixed(1),
      pages: (await page.textContent('[data-testid="page-count"]')).replace(/\D/g, ''),
      openMs,
      openLong: `${openLong.n}× max ${openLong.max}`,
      scrollLong: `${scrollLong.n}× max ${scrollLong.max}`,
      exportMs,
      exportLong: `${exportLong.n}× max ${exportLong.max} total ${exportLong.total}`,
      heapMB: heap.toFixed(0),
    })
    await ctx.close()
  }
} finally {
  await browser.close()
  server.kill()
}
console.table(rows)

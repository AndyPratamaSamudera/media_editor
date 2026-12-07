import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { releaseCanvas } from '../../modules/pdf-renderer/renderPage'
import { Spinner } from '../common/Spinner'

const PREVIEW_WIDTH = 560

/** Shows the pages of the generated file itself (not the editor), so what you see is what you download. */
export function ExportPreview({ bytes }: { bytes: Uint8Array }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    let opened: PDFDocumentProxy | null = null
    let task: { destroy(): Promise<void> } | null = null
    // pdf.js is loaded on demand (it is not part of the landing page bundle).
    import('../../modules/pdf-renderer/pdfjs')
      .then(({ openPdfBytes }) => {
        const t = openPdfBytes(bytes)
        task = t
        return t.promise
      })
      .then(
      async (d) => {
        opened = d
        const s: { w: number; h: number }[] = []
        for (let i = 1; i <= d.numPages; i++) {
          const vp = (await d.getPage(i)).getViewport({ scale: 1 })
          s.push({ w: vp.width, h: vp.height })
        }
        if (!alive) return
        setSizes(s)
        setDoc(d)
      },
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
      void (opened ? opened.destroy() : task?.destroy())
    }
  }, [bytes])

  if (failed) return <p className="p-4 text-sm text-danger">The preview could not be shown, but the file was created.</p>
  if (!doc) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-muted">
        <Spinner /> <span className="ml-2">Loading preview…</span>
      </div>
    )
  }
  return (
    <ol className="flex flex-col items-center gap-4" aria-label="Preview of the PDF to download" data-testid="export-preview">
      {sizes.map((s, i) => (
        <PreviewPage key={i} doc={doc} index={i} width={Math.min(PREVIEW_WIDTH, s.w * (96 / 72))} ratio={s.h / s.w} />
      ))}
    </ol>
  )
}

function PreviewPage({ doc, index, width, ratio }: { doc: PDFDocumentProxy; index: number; width: number; ratio: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'idle' | 'done'>('idle')

  useEffect(() => {
    const el = holder.current
    if (!el) return
    let cancelled = false
    let canvas: HTMLCanvasElement | null = null
    let task: { cancel(): void } | null = null
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting || task || cancelled) return
        io.disconnect()
        const page = await doc.getPage(index + 1)
        if (cancelled) return
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const vp = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * dpr })
        canvas = document.createElement('canvas')
        canvas.width = Math.round(vp.width)
        canvas.height = Math.round(vp.height)
        canvas.style.width = '100%'
        canvas.style.height = '100%'
        canvas.dataset.previewPage = String(index + 1)
        const render = page.render({ canvas, viewport: vp, background: '#ffffff' })
        task = render
        try {
          await render.promise
          if (cancelled) return
          el.replaceChildren(canvas)
          setState('done')
        } catch {
          /* cancelled */
        }
      },
      { rootMargin: '600px 0px' },
    )
    io.observe(el)
    return () => {
      cancelled = true
      io.disconnect()
      task?.cancel()
      releaseCanvas(canvas)
    }
  }, [doc, index, width])

  return (
    <li className="flex flex-col items-center gap-1">
      <div
        ref={holder}
        data-preview-state={state}
        className="overflow-hidden rounded-sm bg-white shadow-page"
        style={{ width, height: width * ratio }}
      />
      <span className="text-xs text-muted">{index + 1}</span>
    </li>
  )
}

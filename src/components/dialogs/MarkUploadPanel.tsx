import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { Spinner } from '../common/Spinner'
import { ACCEPTED_IMAGE_TYPES, ImageImportError, prepareImage, type PreparedImage } from '../../modules/image/imageImport'
import { processImage } from '../../modules/image/imageProcessor'
import { createTrackedObjectUrl, revokeTrackedObjectUrl } from '../../modules/privacy/resourceRegistry'
import { cn } from '../../utils/cn'

export interface UploadResult {
  image: PreparedImage
}

interface Processed {
  image: PreparedImage
  url: string
  hasContent: boolean
  /** Which source/options produced it; a mismatch means processing is under way. */
  key: string
}

/**
 * Upload with optional clean-up: remove the white paper behind a scanned
 * signature or stamp, and trim empty margins. Preview on a checkerboard so
 * transparency is visible. All processing is local (Web Worker).
 */
export function MarkUploadPanel({ kind, onReady }: { kind: 'signature' | 'stamp'; onReady: (r: UploadResult | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<PreparedImage | null>(null)
  const [removeBg, setRemoveBg] = useState(true)
  const [trim, setTrim] = useState(true)
  const [result, setResult] = useState<Processed | null>(null)
  const [loading, setLoading] = useState(false)
  const [sourceId, setSourceId] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const load = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setLoading(true)
    try {
      const prepared = await prepareImage(file)
      // Already transparent (e.g. a clean PNG)? Then there is no paper to remove.
      const probe = await processImage({ blob: prepared.blob, removeBackground: false, trim: false })
      setRemoveBg(!probe.sourceHadTransparency)
      setSource(prepared)
      setSourceId((n) => n + 1)
    } catch (e) {
      setError(e instanceof ImageImportError ? e.message : `"${file.name}" could not be opened.`)
    } finally {
      setLoading(false)
    }
  }

  const key = `${sourceId}:${removeBg}:${trim}`
  const busy = loading || (source !== null && result?.key !== key && !error)

  // Re-process whenever the source or options change.
  useEffect(() => {
    if (!source) return
    let cancelled = false
    const run = async (): Promise<{ image: PreparedImage; hasContent: boolean }> => {
      if (!removeBg && !trim) return { image: source, hasContent: true } // untouched: keep the original bytes
      const r = await processImage({ blob: source.blob, removeBackground: removeBg, trim })
      return { image: { blob: r.blob, mime: 'image/png', width: r.width, height: r.height, name: source.name }, hasContent: r.hasContent }
    }
    run()
      .then(({ image, hasContent }) => {
        if (cancelled) return
        setResult((prev) => {
          if (prev) revokeTrackedObjectUrl(prev.url)
          return { image, url: createTrackedObjectUrl(image.blob), hasContent, key }
        })
      })
      .catch(() => !cancelled && setError('The image could not be processed.'))
    return () => {
      cancelled = true
    }
  }, [source, removeBg, trim, key])

  useEffect(() => {
    onReady(result && result.hasContent && !busy ? { image: result.image } : null)
  }, [result, busy, onReady])

  // Release the preview URL when the panel closes.
  useEffect(() => () => setResult((prev) => (prev && revokeTrackedObjectUrl(prev.url), null)), [])

  const label = kind === 'signature' ? 'signature' : 'stamp or seal'

  if (!source) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void load(e.dataTransfer.files[0])
        }}
        className={cn(
          'flex h-52 flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-colors',
          dragging ? 'border-accent bg-accent-soft/60' : 'border-slate-200 bg-slate-50/60',
        )}
      >
        {busy ? (
          <Spinner className="h-6 w-6 text-accent" />
        ) : (
          <>
            <FileUp className="h-7 w-7 text-accent" />
            <p className="mt-3 text-sm font-medium">Drop an image of your {label}</p>
            <button type="button" onClick={() => inputRef.current?.click()} className="mt-2 text-sm font-medium text-accent hover:underline">
              or browse files
            </button>
            <p className="mt-3 text-xs text-muted">PNG, JPG or WebP. A transparent PNG works best; a photo or scan on white paper is fine too.</p>
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          className="sr-only"
          data-testid="mark-file-input"
          onChange={(e) => {
            void load(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
    )
  }

  return (
    <div>
      <div className="checkerboard relative flex h-52 items-center justify-center overflow-hidden rounded-xl border border-line p-4">
        {result && <img src={result.url} alt="Preview" data-testid="mark-preview" className="max-h-full max-w-full object-contain" />}
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center bg-white/50">
            <Spinner className="h-6 w-6 text-accent" />
          </span>
        )}
      </div>
      {result && !result.hasContent && (
        <p role="alert" className="mt-2 text-sm text-amber-800">
          Nothing is left after removing the background. Turn off “Remove white background”, or use a darker image.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" data-testid="remove-bg" className="h-4 w-4 accent-accent" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} />
          Remove white background
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-accent" checked={trim} onChange={(e) => setTrim(e.target.checked)} />
          Trim empty edges
        </label>
        <button
          type="button"
          className="ml-auto text-sm font-medium text-accent hover:underline"
          onClick={() => {
            setSource(null)
            setError(null)
            setResult((prev) => (prev && revokeTrackedObjectUrl(prev.url), null))
          }}
        >
          Choose another image
        </button>
      </div>
      {result && (
        <p className="mt-2 text-xs text-muted">
          {result.image.width} × {result.image.height} px · processed on this device
        </p>
      )}
    </div>
  )
}

import { useRef, useState, type DragEvent } from 'react'
import { AlertCircle, FileUp, Lock } from 'lucide-react'
import { Button } from '../common/Button'
import { Spinner } from '../common/Spinner'
import { cn } from '../../utils/cn'
import { formatBytes } from '../../utils/format'
import { MAX_FILE_SIZE_BYTES } from '../../config'
import { useDocumentStore } from '../../stores/documentStore'
import { dismissError, openFile } from '../../modules/upload/documentSession'

export function UploadDropzone() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const status = useDocumentStore((s) => s.status)
  const progress = useDocumentStore((s) => s.progress)
  const error = useDocumentStore((s) => s.error)
  const loading = status === 'loading'

  const pick = (files: FileList | null) => {
    const file = files?.[0]
    if (file) void openFile(file)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (!loading) pick(e.dataTransfer.files)
  }

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={onDrop}
      data-testid="dropzone"
      className={cn(
        'relative rounded-3xl border bg-surface p-2 shadow-page transition-all',
        dragging ? 'border-accent ring-4 ring-accent/15' : 'border-line',
      )}
    >
      <div
        className={cn(
          'flex flex-col items-center justify-center rounded-[20px] border-2 border-dashed px-6 py-12 text-center transition-colors sm:py-16',
          dragging ? 'border-accent bg-accent-soft/60' : 'border-slate-200 bg-slate-50/60',
        )}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-4" aria-live="polite">
            <Spinner className="h-8 w-8 text-accent" />
            <p className="font-medium">Opening your document…</p>
            {progress !== null && progress < 1 && (
              <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <FileUp className="h-7 w-7" />
            </div>
            <p className="text-lg font-semibold">{dragging ? 'Drop your PDF to open it' : 'Drag & drop your PDF here'}</p>
            <p className="mt-1 text-sm text-muted">or</p>
            <Button variant="primary" size="lg" className="mt-4 min-w-44 justify-center" onClick={() => inputRef.current?.click()}>
              Browse files
            </Button>
            <p className="mt-5 flex items-center gap-1.5 text-xs text-muted">
              <Lock className="h-3.5 w-3.5" />
              Opened on your device — never uploaded. PDF up to {formatBytes(MAX_FILE_SIZE_BYTES)}.
            </p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a PDF file"
          data-testid="file-input"
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
      </div>

      {status === 'error' && error && (
        <div
          role="alert"
          className="mx-2 mt-2 mb-1 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="flex-1">{error.message}</p>
          <button type="button" onClick={dismissError} className="font-medium text-red-900 underline-offset-2 hover:underline">
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}

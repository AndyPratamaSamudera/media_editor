import { useCallback, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ShieldAlert, X } from 'lucide-react'
import { Dialog } from '../common/Dialog'
import { Button } from '../common/Button'
import { SignaturePad, type SignaturePadHandle } from './SignaturePad'
import { MarkUploadPanel, type UploadResult } from './MarkUploadPanel'
import { closeMarkDialog, useMarkDialog } from '../../stores/markDialogStore'
import { signatureLibrary, useSignatureLibrary, type MarkKind } from '../../modules/signature/signatureLibrary'
import { addAsset, getAsset } from '../../modules/image/assetStore'
import { placeMark } from '../../modules/signature/placement'
import { toast } from '../../stores/toastStore'
import { cn } from '../../utils/cn'

const COPY: Record<MarkKind, { title: string; notice: string }> = {
  signature: {
    title: 'Add a signature',
    notice:
      'Only add a signature that is your own or that you are authorised to use. It is placed as a picture — a visual signature. It is not a certified digital signature and does not prove who signed.',
  },
  stamp: {
    title: 'Add a company stamp',
    notice:
      'Only use stamps, seals and logos your organisation has authorised you to use. A stamp image does not certify or authenticate the document.',
  },
}

export function MarkDialog() {
  const kind = useMarkDialog((s) => s.kind)
  return (
    <Dialog
      open={kind !== null}
      onClose={closeMarkDialog}
      title={kind ? COPY[kind].title : ''}
      className="max-w-2xl"
    >
      {/* Remount per opening so drawings and uploads never leak between uses. */}
      {kind && <MarkDialogBody key={kind} kind={kind} />}
    </Dialog>
  )
}

function MarkDialogBody({ kind }: { kind: MarkKind }) {
  const [tab, setTab] = useState<'draw' | 'upload'>(kind === 'signature' ? 'draw' : 'upload')
  const [padEmpty, setPadEmpty] = useState(true)
  const [upload, setUpload] = useState<UploadResult | null>(null)
  const [busy, setBusy] = useState(false)
  const pad = useRef<SignaturePadHandle>(null)
  // useShallow: filter() returns a new array each time, which would re-render forever.
  const saved = useSignatureLibrary(useShallow((s) => s.items.filter((i) => i.kind === kind)))
  const onReady = useCallback((r: UploadResult | null) => setUpload(r), [])

  const place = (assetId: string) => {
    const asset = getAsset(assetId)
    if (!asset) return
    placeMark(asset, kind)
    closeMarkDialog()
  }

  const confirm = async () => {
    setBusy(true)
    try {
      if (tab === 'draw') {
        const png = await pad.current?.exportPng()
        if (!png) return
        const asset = addAsset({ blob: png.blob, mime: 'image/png', width: png.width, height: png.height, name: 'Drawn signature' })
        signatureLibrary.add({ assetId: asset.id, kind })
        place(asset.id)
      } else if (upload) {
        const asset = addAsset(upload.image)
        signatureLibrary.add({ assetId: asset.id, kind })
        place(asset.id)
      }
    } catch {
      toast('The image could not be added.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const canConfirm = tab === 'draw' ? !padEmpty : upload !== null

  return (
    <div className="space-y-5" data-testid="mark-dialog">
      {saved.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Use again · this session</h3>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {saved.map((item) => {
              const asset = getAsset(item.assetId)
              if (!asset) return null
              return (
                <li key={item.assetId} className="group relative shrink-0">
                  <button
                    type="button"
                    data-testid="saved-mark"
                    onClick={() => place(item.assetId)}
                    className="checkerboard flex h-16 w-32 items-center justify-center rounded-lg border border-line p-2 hover:border-accent hover:ring-2 hover:ring-accent/20"
                    aria-label={`Place ${kind} ${asset.name}`}
                  >
                    <img src={asset.url} alt="" className="max-h-full max-w-full object-contain" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove from this list"
                    onClick={() => signatureLibrary.remove(item.assetId)}
                    className="absolute -top-1.5 -right-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-sm group-hover:flex hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {kind === 'signature' && (
        <div role="tablist" className="flex gap-1 border-b border-line">
          {(['draw', 'upload'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              data-testid={`tab-${t}`}
              onClick={() => setTab(t)}
              className={cn(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
                tab === t ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {t === 'draw' ? 'Draw' : 'Upload image'}
            </button>
          ))}
        </div>
      )}

      {tab === 'draw' ? <SignaturePad ref={pad} onChange={setPadEmpty} /> : <MarkUploadPanel kind={kind} onReady={onReady} />}

      <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900" data-testid="mark-notice">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        {COPY[kind].notice}
      </p>

      <div className="flex justify-end gap-2">
        <Button onClick={closeMarkDialog}>Cancel</Button>
        <Button variant="primary" disabled={!canConfirm || busy} onClick={confirm} data-testid="mark-confirm">
          {kind === 'signature' ? 'Add signature' : 'Add stamp'}
        </Button>
      </div>
    </div>
  )
}

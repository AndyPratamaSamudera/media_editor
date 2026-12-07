import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  ChevronDown,
  ChevronUp,
  Copy,
  Italic,
  Trash2,
  TriangleAlert,
  ShieldAlert,
  Eraser,
  Layers,
  Underline,
} from 'lucide-react'
import type { EditorElement, ImageCrop, ImageElement, InkElement, LineElement, MarkupElement, NoteElement, ShapeElement, TextAlign, TextElement } from '../../types/elements'
import { editorActions } from '../../stores/editorStore'
import { useViewStore, type LengthUnit } from '../../stores/viewStore'
import { elementBox } from '../../modules/pdf-editor/elementBox'
import { normalizeRotation, resizeKeepingTopLeft } from '../../modules/pdf-editor/geometry'
import { frameOf, toBaseBox, toDisplayBox } from '../../modules/pdf-editor/displayGeometry'
import { useDisplayPages } from '../../stores/pages'
import { FONT_BY_ID, FONT_FAMILIES, unsupportedCharacters } from '../../modules/fonts/fontCatalog'
import { ensureFontLoaded } from '../../modules/fonts/fontLoader'
import { addAsset, getAsset } from '../../modules/image/assetStore'
import { processImage } from '../../modules/image/imageProcessor'
import { cropOf, cropPatch, isCropped, MIN_VISIBLE, NO_CROP } from '../../modules/image/crop'
import { toast } from '../../stores/toastStore'
import { useState } from 'react'
import { ColorInput, Field, NumberInput, Segmented, Slider, Toggle } from './fields'
import { fromUnit, toUnit, unitDecimals } from '../../utils/units'
import { Button } from '../common/Button'

export function ElementProperties({ el }: { el: EditorElement }) {
  return (
    <div className="space-y-0" data-testid="element-properties">
      {el.type === 'text' && <TextSection el={el} />}
      {el.type === 'image' && <ImageSection el={el} />}
      {el.type === 'shape' && <ShapeSection el={el} />}
      {el.type === 'line' && <LineSection el={el} />}
      {el.type === 'ink' && <InkSection el={el} />}
      {el.type === 'markup' && <MarkupSection el={el} />}
      {el.type === 'note' && <NoteSection el={el} />}
      {el.type === 'markup' || el.type === 'note' || el.type === 'line' ? <OpacitySection el={el} /> : <GeometrySection el={el} />}
      <ArrangeSection el={el} />
    </div>
  )
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-4 first:border-t-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
        {aside}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

function TextSection({ el }: { el: TextElement }) {
  const update = (patch: Partial<TextElement>, label: string, coalesce?: string) => {
    const style = { ...el, ...patch }
    // Load the font first so the layout is measured with the right metrics.
    void ensureFontLoaded(style.fontFamily, style.bold, style.italic)
    editorActions.update<TextElement>(el.id, patch, label, coalesce)
  }
  const font = FONT_BY_ID[el.fontFamily]
  const missing = unsupportedCharacters(el.text, el.fontFamily, el.bold, el.italic)

  return (
    <Section title="Text">
      {el.replaces && <ReplacementNotice el={el} />}
      <Field label="Font">
        <span className="relative block">
          <select
            data-testid="font-family"
            value={el.fontFamily}
            onChange={(e) => update({ fontFamily: e.target.value as TextElement['fontFamily'] }, 'Change font')}
            className="h-8 w-full appearance-none rounded-md border border-line bg-surface pr-8 pl-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-4 w-4 -translate-y-1/2 text-muted" />
        </span>
        {font.substituteNote && <span className="mt-1 block text-[11px] leading-snug text-muted">{font.substituteNote}</span>}
      </Field>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Field label="Size">
          <NumberInput
            testId="font-size"
            ariaLabel="Font size"
            value={el.fontSize}
            min={1}
            max={400}
            step={1}
            suffix="pt"
            onCommit={(v, c) => update({ fontSize: v }, 'Font size', c ? 'font-size' : undefined)}
          />
        </Field>
        <Field label="Style">
          <span className="flex gap-1">
            <Toggle testId="bold" label="Bold" pressed={el.bold} onChange={(v) => update({ bold: v }, 'Bold')}>
              <Bold className="h-4 w-4" />
            </Toggle>
            <Toggle testId="italic" label="Italic" pressed={el.italic} onChange={(v) => update({ italic: v }, 'Italic')}>
              <Italic className="h-4 w-4" />
            </Toggle>
            <Toggle testId="underline" label="Underline" pressed={el.underline} onChange={(v) => update({ underline: v }, 'Underline')}>
              <Underline className="h-4 w-4" />
            </Toggle>
          </span>
        </Field>
      </div>

      <Field label="Alignment">
        <Segmented<TextAlign>
          ariaLabel="Text alignment"
          value={el.align}
          onChange={(align) => update({ align }, 'Alignment')}
          options={[
            { value: 'left', label: 'Align left', icon: <AlignLeft className="h-4 w-4" /> },
            { value: 'center', label: 'Align centre', icon: <AlignCenter className="h-4 w-4" />, testId: 'align-center' },
            { value: 'right', label: 'Align right', icon: <AlignRight className="h-4 w-4" /> },
          ]}
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Colour">
          <ColorInput testId="text-color" ariaLabel="Text colour" value={el.color} onChange={(color) => update({ color }, 'Text colour', 'color')} />
        </Field>
        <Field label="Background">
          {el.backgroundColor ? (
            <span className="flex gap-1">
              <ColorInput ariaLabel="Background colour" value={el.backgroundColor} onChange={(c) => update({ backgroundColor: c }, 'Background', 'bg')} />
              <button
                type="button"
                title="No background"
                aria-label="Remove background"
                onClick={() => update({ backgroundColor: null }, 'Background')}
                className="shrink-0 rounded-md border border-line px-1.5 text-xs text-muted hover:bg-slate-50"
              >
                ✕
              </button>
            </span>
          ) : (
            <Button size="sm" className="h-8 w-full justify-center text-muted" onClick={() => update({ backgroundColor: '#ffffff' }, 'Background')}>
              None — add
            </Button>
          )}
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={el.autoWidth}
          onChange={(e) => {
            const box = elementBox(el)
            update(e.target.checked ? { autoWidth: true } : { autoWidth: false, width: box.width }, 'Auto width')
          }}
          className="h-4 w-4 accent-accent"
        />
        Auto width <span className="text-xs text-muted">(no wrapping)</span>
      </label>

      {missing.length > 0 && (
        <p role="alert" className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs leading-snug text-amber-900">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span>
            {font.label} cannot display {missing.slice(0, 8).map((c) => `“${c}”`).join(' ')}
            {missing.length > 8 ? '…' : ''}. These characters would be missing from the downloaded PDF. Try another font.
          </span>
        </p>
      )}
    </Section>
  )
}

function ImageSection({ el }: { el: ImageElement }) {
  const asset = getAsset(el.assetId)
  const crop = cropOf(el)
  const [busy, setBusy] = useState(false)
  const removeBackground = async () => {
    if (!asset) return
    setBusy(true)
    try {
      const r = await processImage({ blob: asset.blob, removeBackground: true, trim: false })
      if (!r.hasContent) {
        toast('Nothing would be left after removing the white background, so the image was kept as it is.', 'error')
        return
      }
      const next = addAsset({ blob: r.blob, mime: 'image/png', width: r.width, height: r.height, name: asset.name })
      editorActions.update<ImageElement>(el.id, { assetId: next.id }, 'Remove background')
    } catch {
      toast('The background could not be removed.', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section title={el.role === 'signature' ? 'Signature' : el.role === 'stamp' ? 'Stamp' : 'Image'}>
      {el.role !== 'image' && (
        <p className="flex gap-2 rounded-md bg-amber-50 p-2.5 text-xs leading-snug text-amber-900" data-testid="role-notice">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {el.role === 'signature'
            ? 'Visual signature (an image). It is not a certified digital signature.'
            : 'Stamp image. It does not certify or authenticate the document.'}
        </p>
      )}
      {el.origin && (
        <p className="rounded-md bg-sky-50 p-2.5 text-xs leading-snug text-sky-950" data-testid="origin-notice">
          Taken from the PDF. It is moved in the file, not copied: it is no longer drawn at its old place, and deleting it removes it from the
          page.
        </p>
      )}
      {el.area && (
        <p className="rounded-md bg-amber-50 p-2.5 text-xs leading-snug text-amber-900" data-testid="area-notice">
          A <strong>picture</strong> of this area of the page. Text in it can no longer be selected or searched. The original is still in the file
          under a white cover at the old place — tick “Remove the original under edited text and whiteout” when downloading to delete it. Deleting this picture puts the area
          back.
        </p>
      )}
      {asset && (
        <p className="truncate text-sm" title={asset.name}>
          {asset.name}
          <span className="block text-xs text-muted">
            {asset.width} × {asset.height} px · {Math.round((asset.width * (1 - crop.left - crop.right)) / (el.width / 72) || 0)} dpi at this size
          </span>
        </p>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          data-testid="keep-aspect"
          checked={el.keepAspectRatio}
          onChange={(e) => editorActions.update<ImageElement>(el.id, { keepAspectRatio: e.target.checked }, 'Keep aspect ratio')}
          className="h-4 w-4 accent-accent"
        />
        Keep aspect ratio
      </label>
      <Button size="sm" className="w-full justify-center" disabled={busy || !asset} onClick={removeBackground} data-testid="remove-bg-action">
        <Eraser className="h-4 w-4" /> {busy ? 'Removing…' : 'Remove white background'}
      </Button>
      <CropFields el={el} />
    </Section>
  )
}

const CROP_SIDES = [
  ['left', 'Left', 'right'],
  ['right', 'Right', 'left'],
  ['top', 'Top', 'bottom'],
  ['bottom', 'Bottom', 'top'],
] as const

/** Crop as a percentage of the image on each side; the image stays where it is, only the visible part changes. */
function CropFields({ el }: { el: ImageElement }) {
  const crop = cropOf(el)
  const set = (side: keyof ImageCrop) => (v: number, c: boolean) =>
    editorActions.update<ImageElement>(el.id, cropPatch(el, { ...crop, [side]: v / 100 }), 'Crop', c ? 'crop' : undefined)
  return (
    <div className="space-y-2" data-testid="crop">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">Crop (% of the image)</span>
        {isCropped(el) && (
          <button
            type="button"
            className="text-xs text-accent hover:underline"
            onClick={() => editorActions.update<ImageElement>(el.id, cropPatch(el, NO_CROP), 'Reset crop')}
            data-testid="crop-reset"
          >
            Reset
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {CROP_SIDES.map(([side, label, opposite]) => (
          <Field key={side} label={label}>
            <NumberInput
              testId={`crop-${side}`}
              ariaLabel={`Crop ${label.toLowerCase()}`}
              value={crop[side] * 100}
              min={0}
              // The side being edited gives way: some of the image always stays visible.
              max={(1 - MIN_VISIBLE - crop[opposite]) * 100}
              step={1}
              decimals={1}
              suffix="%"
              onCommit={set(side)}
            />
          </Field>
        ))}
      </div>
      <p className="text-xs leading-snug text-muted">The hidden parts are not shown or printed, but stay in the file inside the image.</p>
    </div>
  )
}

function ReplacementNotice({ el }: { el: TextElement }) {
  const r = el.replaces!
  return (
    <div className="space-y-1.5 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs leading-snug text-sky-950" data-testid="replacement-notice">
      <p>
        Replaces text from the PDF. The original words are <strong>covered, not deleted</strong>: they remain in the file underneath and
        can still be found by copying or searching.
      </p>
      <p className="text-sky-800">
        Original font: {r.originalFont} → {FONT_BY_ID[el.fontFamily].label}
      </p>
    </div>
  )
}

const ColorOrNone = ({ label, value, onChange, testId, fallback }: { label: string; value: string | null; onChange: (v: string | null) => void; testId?: string; fallback: string }) =>
  value ? (
    <span className="flex gap-1">
      <ColorInput testId={testId} ariaLabel={label} value={value} onChange={(c) => onChange(c)} />
      <button
        type="button"
        title="None"
        aria-label={`No ${label.toLowerCase()}`}
        onClick={() => onChange(null)}
        className="shrink-0 rounded-md border border-line px-1.5 text-xs text-muted hover:bg-slate-50"
      >
        ✕
      </button>
    </span>
  ) : (
    <Button size="sm" className="h-8 w-full justify-center text-muted" onClick={() => onChange(fallback)} data-testid={testId ? `${testId}-add` : undefined}>
      None — add
    </Button>
  )

function ShapeSection({ el }: { el: ShapeElement }) {
  const set = (patch: Partial<ShapeElement>, label: string, coalesce?: string) => editorActions.update<ShapeElement>(el.id, patch, label, coalesce)
  if (el.role === 'redaction') {
    return (
      <Section title="Redaction">
        <p className="flex gap-2 rounded-md bg-red-50 p-2.5 text-xs leading-snug text-red-900" data-testid="redaction-notice">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Marked for <strong>redaction</strong>. When you download, everything under this box — text, images, drawings — is
            permanently removed, and the page is saved as an image (its text can no longer be selected or searched). Things you
            added stay on top. Check the result in the preview.
          </span>
        </p>
        <Field label="Fill colour">
          <ColorInput testId="redaction-color" ariaLabel="Redaction fill colour" value={el.fillColor ?? '#000000'} onChange={(c) => set({ fillColor: c }, 'Redaction colour', 'fill')} />
        </Field>
      </Section>
    )
  }
  if (el.role !== 'shape') {
    return (
      <Section title={el.role === 'whiteout' ? 'Whiteout' : 'Text cover'}>
        <p className="flex gap-2 rounded-md bg-amber-50 p-2.5 text-xs leading-snug text-amber-900" data-testid="cover-notice">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            This only <strong>covers</strong> what is underneath. It is <strong>not redaction</strong>: the hidden text and images stay in the
            file and can be recovered. Do not use it to remove confidential information.
          </span>
        </p>
        <Field label="Colour">
          <ColorInput testId="cover-color" ariaLabel="Cover colour" value={el.fillColor ?? '#ffffff'} onChange={(c) => set({ fillColor: c }, 'Cover colour', 'fill')} />
        </Field>
        {el.role === 'whiteout' && (
          <Button size="sm" className="mt-2 w-full justify-center" onClick={() => set({ role: 'redaction' }, 'Make redaction')} data-testid="make-redaction">
            Make this a secure redaction
          </Button>
        )}
      </Section>
    )
  }
  return (
    <Section title={el.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Border">
          <ColorOrNone label="Border colour" testId="stroke-color" value={el.strokeColor} fallback="#d92d20" onChange={(c) => set({ strokeColor: c }, 'Border colour', 'stroke')} />
        </Field>
        <Field label="Fill">
          <ColorOrNone label="Fill colour" testId="fill-color" value={el.fillColor} fallback="#ffffff" onChange={(c) => set({ fillColor: c }, 'Fill colour', 'fill')} />
        </Field>
      </div>
      {el.strokeColor && (
        <Field label="Border width">
          <NumberInput testId="stroke-width" ariaLabel="Border width" value={el.strokeWidth} min={0.25} max={40} step={0.5} suffix="pt" onCommit={(v, c) => set({ strokeWidth: v }, 'Border width', c ? 'sw' : undefined)} />
        </Field>
      )}
    </Section>
  )
}

function LineSection({ el }: { el: LineElement }) {
  const set = (patch: Partial<LineElement>, label: string, coalesce?: string) => editorActions.update<LineElement>(el.id, patch, label, coalesce)
  return (
    <Section title={el.arrowEnd || el.arrowStart ? 'Arrow' : 'Line'}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Colour">
          <ColorInput testId="line-color" ariaLabel="Line colour" value={el.color} onChange={(c) => set({ color: c }, 'Line colour', 'color')} />
        </Field>
        <Field label="Width">
          <NumberInput testId="stroke-width" ariaLabel="Line width" value={el.strokeWidth} min={0.25} max={40} step={0.5} suffix="pt" onCommit={(v, c) => set({ strokeWidth: v }, 'Line width', c ? 'sw' : undefined)} />
        </Field>
      </div>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={el.arrowStart} onChange={(e) => set({ arrowStart: e.target.checked }, 'Arrow')} className="h-4 w-4 accent-accent" /> Start arrow
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" data-testid="arrow-end" checked={el.arrowEnd} onChange={(e) => set({ arrowEnd: e.target.checked }, 'Arrow')} className="h-4 w-4 accent-accent" /> End arrow
        </label>
      </div>
    </Section>
  )
}

function InkSection({ el }: { el: InkElement }) {
  const set = (patch: Partial<InkElement>, label: string, coalesce?: string) => editorActions.update<InkElement>(el.id, patch, label, coalesce)
  return (
    <Section title={el.highlighter ? 'Highlighter' : 'Drawing'}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Colour">
          <ColorInput testId="ink-color" ariaLabel="Ink colour" value={el.color} onChange={(c) => set({ color: c }, 'Ink colour', 'color')} />
        </Field>
        <Field label="Width">
          <NumberInput testId="stroke-width" ariaLabel="Line width" value={el.strokeWidth} min={0.25} max={60} step={0.5} suffix="pt" onCommit={(v, c) => set({ strokeWidth: v }, 'Line width', c ? 'sw' : undefined)} />
        </Field>
      </div>
    </Section>
  )
}

function MarkupSection({ el }: { el: MarkupElement }) {
  const set = (patch: Partial<MarkupElement>, label: string, coalesce?: string) => editorActions.update<MarkupElement>(el.id, patch, label, coalesce)
  return (
    <Section title="Text markup">
      <Field label="Type">
        <Segmented<MarkupElement['kind']>
          ariaLabel="Markup type"
          value={el.kind}
          onChange={(kind) => set({ kind }, 'Markup type')}
          options={[
            { value: 'highlight', label: 'Highlight', icon: <span className="text-xs font-medium">Highlight</span> },
            { value: 'underline', label: 'Underline', icon: <Underline className="h-4 w-4" /> },
            { value: 'strikeout', label: 'Strikethrough', icon: <span className="text-sm line-through">S</span> },
          ]}
        />
      </Field>
      <Field label="Colour">
        <ColorInput testId="markup-color" ariaLabel="Markup colour" value={el.color} onChange={(c) => set({ color: c }, 'Markup colour', 'color')} />
      </Field>
    </Section>
  )
}

function NoteSection({ el }: { el: NoteElement }) {
  return (
    <Section title="Note">
      <Field label="Text">
        <textarea
          aria-label="Note text"
          value={el.text}
          onChange={(e) => editorActions.update<NoteElement>(el.id, { text: e.target.value }, 'Edit note', 'note-text')}
          className="h-28 w-full resize-y rounded-md border border-line p-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
      </Field>
      <Field label="Colour">
        <ColorInput ariaLabel="Note colour" value={el.color} onChange={(c) => editorActions.update<NoteElement>(el.id, { color: c }, 'Note colour', 'color')} />
      </Field>
    </Section>
  )
}

function OpacitySection({ el }: { el: EditorElement }) {
  return (
    <Section title="Opacity">
      <Slider
        ariaLabel="Opacity slider"
        testId="opacity-slider"
        min={0}
        max={100}
        step={1}
        value={Math.round(el.opacity * 100)}
        onChange={(v) => editorActions.update(el.id, { opacity: v / 100 }, 'Opacity', 'opacity')}
      />
    </Section>
  )
}

function GeometrySection({ el }: { el: EditorElement }) {
  const unit = useViewStore((s) => s.unit)
  const page = useDisplayPages().find((p) => p.ref.id === el.pageId)
  const box = elementBox(el)
  // Position and rotation as seen: on a page the user turned, X runs along the turned page.
  const frame = page ? frameOf(page) : { baseWidth: 0, baseHeight: 0, rotation: 0 as const }
  const shown = toDisplayBox(box, frame)
  const dec = unitDecimals(unit)
  const step = unit === 'in' ? 0.05 : 1
  const len = (pt: number) => toUnit(pt, unit)
  const setLen = (key: 'x' | 'y', label: string) => (v: number, c: boolean) => {
    const b = toBaseBox({ ...shown, [key]: fromUnit(v, unit) }, frame)
    editorActions.update(el.id, { x: b.x, y: b.y }, label, c ? 'move' : undefined)
  }

  const setSize = (dim: 'width' | 'height') => (v: number, c: boolean) => {
    const pt = Math.max(1, fromUnit(v, unit))
    if (el.type === 'text') {
      editorActions.update<TextElement>(el.id, { autoWidth: false, width: pt }, 'Resize', c ? 'size' : undefined)
    } else {
      const keep = el.type === 'image' && el.keepAspectRatio
      const ratio = el.width / el.height
      const width = dim === 'width' ? pt : keep ? pt * ratio : el.width
      const height = dim === 'height' ? pt : keep ? pt / ratio : el.height
      const b = resizeKeepingTopLeft(box, width, height)
      editorActions.update(el.id, { width, height, x: b.x, y: b.y }, 'Resize', c ? 'size' : undefined)
    }
  }

  return (
    <Section
      title="Position & size"
      aside={
        <select
          aria-label="Units"
          value={unit}
          onChange={(e) => useViewStore.setState({ unit: e.target.value as LengthUnit })}
          className="rounded border-0 bg-transparent text-xs text-muted outline-none hover:text-ink"
        >
          <option value="mm">mm</option>
          <option value="pt">pt</option>
          <option value="in">in</option>
        </select>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="X">
          <NumberInput testId="pos-x" ariaLabel="X" value={len(shown.x)} decimals={dec} step={step} suffix={unit} onCommit={setLen('x', 'Move')} />
        </Field>
        <Field label="Y">
          <NumberInput testId="pos-y" ariaLabel="Y" value={len(shown.y)} decimals={dec} step={step} suffix={unit} onCommit={setLen('y', 'Move')} />
        </Field>
        <Field label="Width">
          <NumberInput testId="size-w" ariaLabel="Width" value={len(box.width)} decimals={dec} step={step} min={0} suffix={unit} onCommit={setSize('width')} />
        </Field>
        <Field label="Height">
          {el.type !== 'text' ? (
            <NumberInput testId="size-h" ariaLabel="Height" value={len(box.height)} decimals={dec} step={step} min={0} suffix={unit} onCommit={setSize('height')} />
          ) : (
            <span className="flex h-8 items-center px-2 text-sm text-muted tabular-nums" title="Text height follows its content">
              {len(box.height).toFixed(dec)} {unit}
            </span>
          )}
        </Field>
        <Field label="Rotation">
          <NumberInput
            testId="rotation"
            ariaLabel="Rotation"
            value={shown.rotation}
            min={-180}
            max={180}
            step={1}
            suffix="°"
            onCommit={(v, c) => editorActions.update(el.id, { rotation: normalizeRotation(v - frame.rotation) }, 'Rotate', c ? 'rotation' : undefined)}
          />
        </Field>
        <Field label="Opacity">
          <NumberInput
            testId="opacity"
            ariaLabel="Opacity"
            value={Math.round(el.opacity * 100)}
            min={0}
            max={100}
            step={5}
            decimals={0}
            suffix="%"
            onCommit={(v, c) => editorActions.update(el.id, { opacity: v / 100 }, 'Opacity', c ? 'opacity' : undefined)}
          />
        </Field>
      </div>
      <Slider
        ariaLabel="Opacity slider"
        testId="opacity-slider"
        min={0}
        max={100}
        step={1}
        value={Math.round(el.opacity * 100)}
        onChange={(v) => editorActions.update(el.id, { opacity: v / 100 }, 'Opacity', 'opacity')}
      />
    </Section>
  )
}

function ArrangeSection({ el }: { el: EditorElement }) {
  return (
    <Section title="Arrange">
      <div className="grid grid-cols-4 gap-1">
        <ArrangeButton label="Bring to front" onClick={() => editorActions.reorder(el.id, 'front')} icon={<ArrowUpToLine className="h-4 w-4" />} />
        <ArrangeButton label="Bring forward" onClick={() => editorActions.reorder(el.id, 'forward')} icon={<ChevronUp className="h-4 w-4" />} />
        <ArrangeButton label="Send backward" onClick={() => editorActions.reorder(el.id, 'backward')} icon={<ChevronDown className="h-4 w-4" />} />
        <ArrangeButton label="Send to back" onClick={() => editorActions.reorder(el.id, 'back')} icon={<ArrowDownToLine className="h-4 w-4" />} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" className="justify-center" onClick={() => editorActions.duplicate(el.id)} data-testid="duplicate">
          <Copy className="h-4 w-4" /> Duplicate
        </Button>
        <Button size="sm" className="justify-center text-danger hover:bg-red-50" onClick={() => editorActions.remove(el.id)} data-testid="delete">
          <Trash2 className="h-4 w-4" /> Delete
        </Button>
      </div>
      <Button
        size="sm"
        className="hidden w-full justify-center md:inline-flex"
        onClick={() => useViewStore.setState({ pagesPanelOpen: true, sidebarTab: 'layers' })}
        data-testid="show-layers"
      >
        <Layers className="h-4 w-4" /> Show all layers of this page
      </Button>
    </Section>
  )
}

function ArrangeButton({ label, onClick, icon }: { label: string; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-8 items-center justify-center rounded-md border border-line bg-surface text-slate-600 hover:bg-slate-50 hover:text-ink"
    >
      {icon}
    </button>
  )
}

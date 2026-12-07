import { useRef, useState, type ReactNode } from 'react'
import { cn } from '../../utils/cn'

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  )
}

interface NumberInputProps {
  value: number
  onCommit: (value: number, coalesce: boolean) => void
  min?: number
  max?: number
  step?: number
  decimals?: number
  suffix?: string
  ariaLabel?: string
  testId?: string
}

/**
 * Numeric input that commits on Enter/blur (not on every keystroke, so a
 * half-typed "1" never moves an element) and steps with the arrow keys.
 */
export function NumberInput({ value, onCommit, min = -Infinity, max = Infinity, step = 1, decimals = 1, suffix, ariaLabel, testId }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? formatNumber(value, decimals)
  const clamp = (n: number) => Math.min(max, Math.max(min, n))

  // Blur is the single place a typed value is committed: Enter blurs, Escape
  // blurs after marking the draft as discarded. (Committing in the key handler
  // too would commit twice — the blur handler still sees the old draft.)
  const discard = useRef(false)
  const commit = () => {
    const cancelled = discard.current
    discard.current = false
    if (draft === null) return
    setDraft(null)
    if (cancelled) return
    const n = Number.parseFloat(draft.replace(',', '.'))
    if (Number.isFinite(n)) onCommit(clamp(n), false)
  }

  return (
    <span className="relative flex">
      <input
        aria-label={ariaLabel}
        data-testid={testId}
        inputMode="decimal"
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            discard.current = true
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
            setDraft(null)
            onCommit(clamp(Number((value + delta).toFixed(4))), true)
          }
        }}
        className={cn(
          'h-8 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm tabular-nums outline-none focus:border-accent focus:ring-2 focus:ring-accent/20',
          suffix && 'pr-8',
        )}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-muted">{suffix}</span>}
    </span>
  )
}

function formatNumber(n: number, decimals: number) {
  const f = Number(n.toFixed(decimals))
  return Object.is(f, -0) ? '0' : String(f)
}

export function ColorInput({
  value,
  onChange,
  ariaLabel,
  testId,
}: {
  value: string
  onChange: (hex: string) => void
  ariaLabel: string
  testId?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commitHex = () => {
    if (draft === null) return
    const v = draft.trim().replace(/^#?/, '#')
    setDraft(null)
    if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v.toLowerCase())
    else if (/^#[0-9a-f]{3}$/i.test(v)) onChange(`#${[...v.slice(1)].map((c) => c + c).join('')}`.toLowerCase())
  }
  return (
    <span className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface pr-2 pl-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20">
      <input
        type="color"
        aria-label={ariaLabel}
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-line [&::-webkit-color-swatch-wrapper]:p-0"
      />
      <input
        aria-label={`${ariaLabel} hex`}
        value={draft ?? value.toUpperCase()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitHex}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="w-full min-w-0 bg-transparent text-sm uppercase tabular-nums outline-none"
      />
    </span>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T | null
  options: { value: T; label: string; icon?: ReactNode; testId?: string }[]
  onChange: (v: T) => void
  ariaLabel: string
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex rounded-md border border-line bg-slate-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.label}
          aria-label={o.label}
          aria-pressed={value === o.value}
          data-testid={o.testId}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex h-7 flex-1 items-center justify-center rounded text-sm text-slate-600 hover:text-ink',
            value === o.value && 'bg-surface text-ink shadow-sm',
          )}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ pressed, onChange, label, children, testId }: { pressed: boolean; onChange: (v: boolean) => void; label: string; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      data-testid={testId}
      onClick={() => onChange(!pressed)}
      className={cn(
        'flex h-8 w-8 items-center justify-center rounded-md border text-slate-600',
        pressed ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface hover:bg-slate-50 hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

export function Slider({ value, onChange, min, max, step, ariaLabel, testId }: { value: number; onChange: (v: number) => void; min: number; max: number; step: number; ariaLabel: string; testId?: string }) {
  return (
    <input
      type="range"
      aria-label={ariaLabel}
      data-testid={testId}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-8 w-full cursor-pointer accent-accent"
    />
  )
}

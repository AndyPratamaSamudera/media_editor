import { APP_NAME } from '../../config'
import { cn } from '../../utils/cn'

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('h-8 w-8', className)} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#6366f1" />
      <path d="M10 7h8l5 5v13a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" fill="#fff" />
      <path d="M18 7v5h5" fill="#c7d2fe" />
      <path d="M12.5 21.5c2-4 4-6 7-7" stroke="#6366f1" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-tight text-ink', className)}>
      <LogoMark />
      {!compact && <span className="text-[15px]">{APP_NAME}</span>}
    </span>
  )
}

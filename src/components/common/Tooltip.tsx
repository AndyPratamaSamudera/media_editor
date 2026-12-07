import type { ReactNode } from 'react'
import { cn } from '../../utils/cn'

interface TooltipProps {
  label: ReactNode
  shortcut?: string
  side?: 'top' | 'bottom' | 'right' | 'left'
  children: ReactNode
  className?: string
}

const sides = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
}

/** Lightweight CSS tooltip; appears on hover and on keyboard focus. */
export function Tooltip({ label, shortcut, side = 'bottom', children, className }: TooltipProps) {
  return (
    <span className={cn('group/tip relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-white shadow-pop',
          'group-hover/tip:block group-focus-within/tip:block',
          sides[side],
        )}
      >
        {label}
        {shortcut && <kbd className="ml-2 font-sans text-white/60">{shortcut}</kbd>}
      </span>
    </span>
  )
}

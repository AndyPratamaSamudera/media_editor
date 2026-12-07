import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react'
import { dismissToast, useToastStore } from '../../stores/toastStore'
import { cn } from '../../utils/cn'

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts)
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-16 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6">
      {toasts.map((t) => {
        const Icon = t.tone === 'error' ? CircleAlert : t.tone === 'success' ? CheckCircle2 : Info
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            data-testid="toast"
            className="animate-pop pointer-events-auto flex max-w-md items-start gap-3 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-pop"
          >
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', t.tone === 'error' ? 'text-red-300' : t.tone === 'success' ? 'text-emerald-300' : 'text-indigo-200')} />
            <p className="flex-1">{t.message}</p>
            <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="text-white/60 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

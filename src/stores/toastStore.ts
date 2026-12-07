import { create } from 'zustand'

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error' | 'success'
}

export const useToastStore = create<{ toasts: Toast[] }>(() => ({ toasts: [] }))
let next = 0

export function toast(message: string, tone: Toast['tone'] = 'info', ms = 4000) {
  const id = ++next
  useToastStore.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }))
  window.setTimeout(() => dismissToast(id), ms)
}

export function dismissToast(id: number) {
  useToastStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

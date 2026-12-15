// Toast service (UC-X-05/07 feedback pattern). Singleton module state; the
// composable owns auto-dismiss timers so behaviour is deterministic — ToastHost
// renders whatever is in the list.
import { signal } from '@angular/core'

export type ToastVariant = 'success' | 'error' | 'info'

/**
 * An action button on a toast: a label plus what pressing it does.
 *
 * ⚠ NO PRODUCT SCREEN IN `src/` PASSES ONE TODAY — deliberately, not by neglect. Its
 * only real consumer was UC-X-08's undo on the six delete flows, and the product ruling
 * of 2026-08-21 ("no undo for delete", resolving UC-INF-24) withdrew that use case. The
 * one remaining call site is the dev-only kit gallery (views/kit-view.ts), which
 * demonstrates the primitive rather than using it.
 *
 * The capability is KEPT because it is a kit primitive with its own tests (see
 * tests/Toast.spec.ts): `useToast` owns the timer and `ToastHost` owns the render, so
 * nothing about this seam was ever delete-specific, and re-adding it later would cost
 * more than leaving it. Do not delete it as dead code.
 *
 * `onAction` returns `void`: the host cannot await it, and nothing here makes a second
 * invocation a no-op — any consumer that must fire once needs its own latch.
 */
export interface ToastAction {
  label: string
  onAction: () => void
}

export interface ToastOptions {
  variant?: ToastVariant
  /** Auto-dismiss delay in ms; 0 disables auto-dismiss. */
  duration?: number
  /** Optional action button. No PRODUCT screen passes one today — see `ToastAction`. */
  action?: ToastAction
}

export interface ToastItem {
  id: number
  message: string
  variant: ToastVariant
  action?: ToastAction
}

const DEFAULT_DURATION_MS = 5000

const toasts = signal<readonly ToastItem[]>([])
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let nextId = 0

function dismiss(id: number) {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
  toasts.update((list) => list.filter((toast) => toast.id !== id))
}

function show(message: string, options: ToastOptions = {}): number {
  const id = ++nextId
  toasts.update((list) => [
    ...list,
    { id, message, variant: options.variant ?? 'info', action: options.action },
  ])
  const duration = options.duration ?? DEFAULT_DURATION_MS
  if (duration > 0) {
    timers.set(
      id,
      setTimeout(() => dismiss(id), duration),
    )
  }
  return id
}

export function useToast() {
  return {
    toasts: toasts.asReadonly(),
    show,
    dismiss,
    success: (message: string, options: Omit<ToastOptions, 'variant'> = {}) =>
      show(message, { ...options, variant: 'success' }),
    error: (message: string, options: Omit<ToastOptions, 'variant'> = {}) =>
      show(message, { ...options, variant: 'error' }),
    info: (message: string, options: Omit<ToastOptions, 'variant'> = {}) =>
      show(message, { ...options, variant: 'info' }),
  }
}

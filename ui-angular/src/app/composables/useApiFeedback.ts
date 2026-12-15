// Standard error presentation (UC-X-05): the ONE way every screen surfaces an
// API failure. Screens call `presentError(err)` in their catch blocks instead of
// hand-rolling their own error toasts, so failure feedback is uniform.
//
// i18n choice: this module uses the GLOBAL translator `t` from `@/i18n`, which
// needs no injection context: error handling runs from async callbacks, route
// guards and other paths outside any component, so the plain function keeps
// `presentError` callable everywhere. (The locale still switches globally, so
// copy stays localised.)

import { t } from '@/i18n'
import { ApiError, ApiTimeoutError } from '@/api'
import { useToast } from '@/components/kit/useToast'

/**
 * Field-routing seam for UC-X-01. A map of field name → human-readable message;
 * `_form` is the conventional key for a form-level (non-field) error. The ingest
 * `Error` contract carries no structured per-field info, so `presentError` only
 * produces a best-effort `{ _form: message }` — real per-field mapping is added
 * by UC-X-01 inside the `onFieldErrors` callback, which owns the parsing.
 */
export type FieldErrors = Record<string, string>

export interface PresentErrorOptions {
  /** Overrides the generic i18n copy when no server message is available. */
  fallbackMessage?: string
  /**
   * UC-X-01 seam: called for a 400 with a best-effort `{ _form: message }`. If it
   * returns `true`, the toast is suppressed (the form rendered the error inline);
   * returning `false` (or omitting the callback) still shows the toast. Not
   * invoked for non-400 errors.
   */
  onFieldErrors?: (errors: FieldErrors) => boolean
}

/**
 * Present any thrown value as the standard error toast (UC-X-05). Never throws,
 * whatever the shape of `error` (ApiError, TypeError, string, null, undefined…).
 */
export function presentError(error: unknown, options: PresentErrorOptions = {}): void {
  const toast = useToast()
  const generic = options.fallbackMessage ?? t('errors.generic')

  // UC-INF-26: a request our own deadline aborted. It has no status and no server
  // message — nothing ever came back — so unlike every other branch the copy can only
  // come from here. It is NOT overridable via `fallbackMessage`: naming the actual
  // failure mode is strictly more actionable than a caller's per-screen generic.
  if (error instanceof ApiTimeoutError) {
    // Diagnostics only, and no payload — same rule as below (REQ-UX-09). The request
    // path is not logged either: it can itself carry an entity id.
    console.error(`ApiTimeoutError method=${error.method} timeoutMs=${error.timeoutMs}`)

    // ⚠ A timed-out READ changed nothing, so "try again" is safe advice. A timed-out
    // WRITE is AMBIGUOUS: aborting the request does not roll the server back, so the
    // change may already have been applied. Its copy must therefore claim NEITHER
    // outcome, and must not invite a blind retry that could apply the same write a
    // second time — telling a user their delete failed when the entity is in fact gone
    // is the exact class of error this project treats as a defect. Every non-GET
    // method, including any we do not recognise, gets the cautious wording; erring
    // toward ambiguity is the only safe direction when the outcome is unknown.
    toast.error(error.method === 'GET' ? t('errors.timeout') : t('errors.timeoutWrite'))
    return
  }

  if (error instanceof ApiError) {
    // Diagnostics only: log the code + HTTP status. NEVER log the parsed body or
    // any request/response payload — it may contain civicNo / other sensitive
    // data (REQ-UX-09).
    console.error(`ApiError code=${error.code ?? 'none'} status=${error.status}`)

    // UC-X-01 seam: route a 400 to the form; suppress the toast if it handled it.
    if (error.status === 400 && options.onFieldErrors) {
      const handled = options.onFieldErrors({ _form: error.body?.message ?? generic })
      if (handled) return
    }

    // Prefer the server's human-readable message; otherwise a generic message
    // that names the HTTP status.
    const message = error.body?.message ?? t('errors.withStatus', { status: error.status })
    toast.error(message)
    return
  }

  // Non-ApiError throw (network TypeError, a plain string, null/undefined, …):
  // no status/code to log, so record a generic diagnostic and show generic copy.
  console.error('Non-API error during request')
  toast.error(generic)
}

/**
 * Immediate-then-confirm UI update (REQ-UX-02). `apply()` runs before the write so
 * the change is visible instantly; `revert()` undoes it if the write fails.
 */
export interface OptimisticUpdate {
  apply: () => void
  revert: () => void
}

export interface PerformWriteOptions {
  /** The API write call (POST/PUT/DELETE). */
  action: () => Promise<unknown>
  /**
   * Copy for the success toast. Callers pass ALREADY-TRANSLATED text (this module
   * has no per-write generic key — the message is inherently caller-specific).
   */
  successMessage: string
  /**
   * Optional optimistic update: `apply()` runs BEFORE `action` (immediate UI
   * update); on failure `revert()` runs before the error is presented.
   */
  optimistic?: OptimisticUpdate
  /** Passed through to `presentError` on failure (e.g. the UC-X-01 `onFieldErrors` seam). */
  errorOptions?: PresentErrorOptions
}

/**
 * The ONE write pattern (UC-X-07): success toast + optimistic update with rollback.
 * Every write use-case reuses this instead of hand-rolling success feedback.
 *
 * Returns `true` on success, `false` on failure. NEVER throws — a failed write is
 * fully handled here (revert the optimistic change, then `presentError`).
 */
export async function performWrite(options: PerformWriteOptions): Promise<boolean> {
  options.optimistic?.apply()

  try {
    await options.action()
    const toast = useToast()
    // NO duration opinion, deliberately: every success toast this module raises only
    // REPORTS, so `useToast`'s own `DEFAULT_DURATION_MS` is the right lifetime. The
    // per-call override existed solely so a toast carrying an undo action could stay
    // up long enough to be reached; with undo withdrawn there is nothing to reach.
    toast.success(options.successMessage)
    return true
  } catch (error) {
    // Roll back the optimistic change first. If `revert` itself throws, log it
    // (per the UC-X-05 rule: no payloads) but do NOT let it mask the original
    // error — the user still gets the real failure via `presentError`.
    try {
      options.optimistic?.revert()
    } catch {
      console.error('Optimistic revert failed during write rollback')
    }
    presentError(error, options.errorOptions)
    return false
  }
}

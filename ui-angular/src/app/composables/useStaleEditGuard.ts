// Stale-edit protection (UC-X-04). The ONE pre-save concurrency check, shared by
// all five entity edit views instead of five hand-rolled copies (the drift that
// produced UC-INF-11 / UC-INF-16).
//
// ── WHAT THIS IS, EXACTLY ────────────────────────────────────────────────────
// Before the PUT, re-`GET` the record and compare the server's `meta.modified`
// against the version the form was loaded from. If they differ, someone else
// saved in the meantime, so WARN instead of writing.
//
// ⚠ THIS NARROWS THE RACE; IT DOES NOT CLOSE IT. Another client can still write
// in the window between our GET and our PUT. That window is milliseconds instead
// of however long the user had the form open, which is the whole value on offer —
// but it is a smaller window, not a lock.
//
// It cannot be more than that: the ingest contract
// (`src/main/resources/openapi/ingest/openapi/openapi.yml`) offers NO conditional
// write — no `ETag`, no `If-Match`, no `If-Unmodified-Since`, no precondition
// parameter anywhere in the file — and `PUT /{entity}` is an upsert keyed by `id`
// with no server-side locking. A client-side check immediately before the write is
// therefore the strongest thing available, not a lazy substitute for a better one.
// Do not delete this on discovering the residual gap; the gap is inherent, and
// closing it needs a server-side precondition that the contract does not have.

import { signal, type WritableSignal } from '@angular/core'
import type { Meta } from '@/api'
import { presentError } from './useApiFeedback'

/** Anything with the readOnly `meta` block — every one of the five entities. */
type HasMeta = { meta?: Meta }

export interface StaleEditGuardOptions<T extends HasMeta> {
  /** Re-fetch the record from the server (`GET /{entity}/{id}`) — the check. */
  refetch: () => Promise<T>
  /**
   * Build the payload and PUT it. Receives back the SAME record `submit` was
   * called with, so the body is provably built from the version that was compared
   * (and it saves each view a second null-narrowing of its `loaded` ref).
   */
  save: (loaded: T) => Promise<void>
  /** Re-run the view's `load()`, replacing the user's edits with the server's state. */
  reload: () => void | Promise<void>
}

export interface StaleEditGuard<T extends HasMeta> {
  /** The guarded save. Call from the form's submit handler AFTER validation. */
  submit: (loaded: T) => Promise<void>
  /**
   * True only while the pre-save GET is in flight. OR it into the SaveBar's
   * `loading` so Save spins (and is disabled) for that one round-trip.
   */
  checking: WritableSignal<boolean>
  /** `[(open)]` for the view's StaleEditDialog. */
  dialogOpen: WritableSignal<boolean>
  /** Wire to StaleEditDialog @save-anyway — PUTs the user's edits, overwriting. */
  onSaveAnyway: () => Promise<void>
  /** Wire to StaleEditDialog @reload — reloads from the server, sending nothing. */
  onReload: () => Promise<void>
}

export function useStaleEditGuard<T extends HasMeta>(
  options: StaleEditGuardOptions<T>,
): StaleEditGuard<T> {
  const checking = signal(false)
  const dialogOpen = signal(false)

  // The record `submit` was called with, held while the warning is open so
  // "save anyway" writes the exact version the check compared. Not reactive —
  // nothing renders it.
  let pending: T | null = null

  async function submit(loaded: T): Promise<void> {
    // A form can still submit via Enter while Save is disabled by `checking`, so
    // the re-entrancy guard lives here rather than only in the button's state.
    if (checking()) return

    checking.set(true)
    try {
      const fresh = await options.refetch()

      // ── THE COMPARISON, AND THE ABSENT-TIMESTAMP DECISION ──────────────────
      // `meta` is optional on all five entities, so `modified` may be undefined
      // on either side. This one comparison covers every case, treating "absent"
      // as a value that equals only itself:
      //
      //   both present, equal      → not stale (the normal path)
      //   both present, different  → STALE — someone else saved
      //   one present, one absent  → STALE — the record's metadata itself changed
      //   both absent              → not stale, and we save with NO protection
      //
      // That last line is the honest cost. The safe direction for a feature whose
      // purpose is preventing silent overwrites would be to treat "no timestamp"
      // as always-stale — but the server, not the user, decides whether `meta`
      // comes back, so that would warn on EVERY save of such a record forever: a
      // 100%-false-positive prompt, which teaches the user to click through the
      // dialog and so destroys the warning for the cases where it is real. A
      // check that is silently absent beats a warning that is reliably wrong.
      //
      // This edge is defensive rather than expected: the contract's `Meta` schema
      // requires BOTH `created` and `modified`, so the only shape that reaches the
      // "both absent" line is a record whose `meta` object is missing entirely
      // (`meta` is not in any entity's `required` list) — which the running gateway
      // does populate, and which the list/detail screens already render as '—'.
      if (loaded.meta?.modified !== fresh.meta?.modified) {
        pending = loaded
        dialogOpen.set(true)
        return
      }
    } catch (error) {
      // THE CHECK IS A PRECONDITION OF THE SAVE, so a failed check aborts the
      // save — it never falls through to the PUT. Saving anyway would be exactly
      // the silent overwrite this exists to prevent, and doing it on the strength
      // of a request that just failed is the worst moment to guess. The user keeps
      // their edits and gets the standard error toast (UC-X-05, `presentError` —
      // deliberately the same failure surface as any other API error on the
      // screen, not a second bespoke one), so pressing Save again retries.
      presentError(error)
      return
    } finally {
      checking.set(false)
    }

    await options.save(loaded)
  }

  async function onSaveAnyway(): Promise<void> {
    dialogOpen.set(false)
    const loaded = pending
    pending = null
    // Non-null whenever the dialog is open; the guard is for the type only.
    if (loaded) await options.save(loaded)
  }

  async function onReload(): Promise<void> {
    dialogOpen.set(false)
    pending = null
    await options.reload()
  }

  // NO cancel handler, on purpose. "Keep editing" IS the absence of an action:
  // AppDialog closes itself on cancel and on Escape/overlay-click, and there is
  // nothing to undo — no PUT was sent and the form still holds the user's edits.
  // (Unlike useLeaveGuard, no held navigation promise is dangling.) `pending`
  // survives a cancel harmlessly: it is only reachable from onSaveAnyway while
  // the dialog is open, and the next `submit` overwrites it with the same record.
  return { submit, checking, dialogOpen, onSaveAnyway, onReload }
}

// Dirty-state navigation guard (REQ-UX-11). Extracted from the canonical
// OrganisationCreateView so a second form (OrganisationEditView, UC-ORG-03) can
// reuse the exact same behaviour instead of re-implementing it. Every entity
// create/edit form uses this one guard.
//
// It holds a navigation away from a form with unsaved changes until the user
// confirms via AppDialog, and treats an Escape/overlay close as "stay". `isDirty`
// is a getter so the guard always reads the caller's live dirty state.
//
// Angular: vue-router's `onBeforeRouteLeave` becomes `canLeave`, which the route's
// `canDeactivate: [leaveGuard]` (@/leave-guard) calls through the view. Like the Vue
// guard, it sees in-app navigation only (no `beforeunload`).

import { effect, signal, type WritableSignal } from '@angular/core'
import type { LeaveGuarded } from '@/leave-guard'

export interface LeaveGuard extends LeaveGuarded {
  /** [(open)] for the confirm AppDialog. */
  dialogOpen: WritableSignal<boolean>
  /** Wire to AppDialog (confirm) — releases the held navigation (leave). */
  onConfirm: () => void
  /** Wire to AppDialog (cancel) — aborts the held navigation (stay). */
  onCancel: () => void
  /** Call after a successful save so the post-save navigation is not guarded. */
  markSaved: () => void
  /** The view's `canLeave` (LeaveGuarded): `canLeave = () => this.leave.canLeave()`. */
  canLeave: () => boolean | Promise<boolean>
}

/**
 * @param isDirty getter returning whether the form has unsaved changes.
 * Injection context (the dialog-close `effect`): call from a field initializer or constructor.
 */
export function useLeaveGuard(isDirty: () => boolean): LeaveGuard {
  const dialogOpen = signal(false)

  // Set once a save succeeds so the leave-guard does not prompt on the
  // programmatic post-save navigation (e.g. to the detail page).
  let saved = false

  // Holds the guard's resolve while the confirm dialog is open: confirm → true
  // (leave), cancel/Escape → false (stay).
  let pendingResolve: ((value: boolean) => void) | null = null

  function canLeave(): boolean | Promise<boolean> {
    if (!isDirty() || saved) return true
    // Hold the navigation and ask for confirmation via AppDialog.
    return new Promise<boolean>((resolve) => {
      pendingResolve = resolve
      dialogOpen.set(true)
    })
  }

  function onConfirm() {
    dialogOpen.set(false)
    pendingResolve?.(true)
    pendingResolve = null
  }

  function onCancel() {
    dialogOpen.set(false)
    pendingResolve?.(false)
    pendingResolve = null
  }

  // AppDialog can close WITHOUT emitting cancel: Escape and overlay-click only
  // set [(open)] = false. Treat ANY close that was not an explicit confirm as
  // "stay": if the dialog closed while the guard is still pending, resolve(false)
  // so the held navigation is released (aborted) instead of dangling. No
  // double-resolve: onConfirm/onCancel resolve and clear `pendingResolve`
  // synchronously, before this effect runs (it runs later, like Vue's default
  // `flush: 'pre'` watch it replaces).
  effect(() => {
    if (!dialogOpen() && pendingResolve) {
      pendingResolve(false)
      pendingResolve = null
    }
  })

  function markSaved() {
    saved = true
  }

  return { dialogOpen, onConfirm, onCancel, markSaved, canLeave }
}

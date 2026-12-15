import type { CanDeactivateFn } from '@angular/router'

/**
 * A routed view that can hold an in-app navigation (unsaved changes). Replaces vue-router's
 * `onBeforeRouteLeave` inside useLeaveGuard: the view exposes `canLeave` and its route
 * declares `canDeactivate: [leaveGuard]`. Like the Vue guard, it sees in-app navigation only
 * (no `beforeunload`).
 */
export interface LeaveGuarded {
  canLeave(): boolean | Promise<boolean>
}

export const leaveGuard: CanDeactivateFn<LeaveGuarded> = (component) => component.canLeave()

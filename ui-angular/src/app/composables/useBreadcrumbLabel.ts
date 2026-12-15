// Dynamic breadcrumb label for detail routes (REQ-UX-10). The static breadcrumb
// convention (route `meta.breadcrumb` = an i18n key) can't name a record fetched
// at runtime (e.g. "Organisationer › Vasa skola"). A detail view sets the current
// record's name here; `AppBreadcrumbs` reads it for any matched route whose meta
// opts in via `meta.dynamicBreadcrumb: true`. Kept as ONE shared reactive holder
// so it stays the single canonical pattern the other four detail views reuse.

import { DestroyRef, inject, signal } from '@angular/core'

const label = signal<string | null>(null)

/** The current dynamic breadcrumb label (or null). Read by AppBreadcrumbs. */
export function dynamicBreadcrumbLabel() {
  return label
}

/**
 * Used by a detail view to publish its record's name as the last crumb. Clears
 * automatically on unmount so a stale name never leaks to another page.
 * Injection context: call from a field initializer or constructor.
 */
export function useBreadcrumbLabel() {
  inject(DestroyRef).onDestroy(() => {
    label.set(null)
  })
  return {
    set(value: string | null) {
      label.set(value)
    },
  }
}

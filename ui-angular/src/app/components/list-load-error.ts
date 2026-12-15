// UC-INF-29 — the missing THIRD state of REQ-UX-06 (loading / empty / error) for a list view,
// shared by the seven lists. Takes no strings: the failure is a property of the REQUEST, so
// the copy is shared (`lists.*`). Distinct from EmptyState in the DOM (`.list-load-error`)
// so a failure can never be read as an empty result. Retry is `secondary` (REQ-UX-18).
import { Component, output } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { AppButton } from '@/components/kit'
import { t } from '@/i18n'

@Component({
  selector: 'app-list-load-error',
  imports: [AppButton, LucideDynamicIcon],
  templateUrl: './list-load-error.html',
  styleUrl: './list-load-error.css',
})
export class ListLoadError {
  protected readonly icons = icons
  /** The host runs its own `load()`; this component fetches nothing. */
  readonly retry = output<void>()

  protected readonly t = t
}

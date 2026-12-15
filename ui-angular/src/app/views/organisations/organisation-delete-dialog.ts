// UC-ORG-04 — typed-confirmation delete dialog (REQ-UX-08: non-destructive by
// default). The organisation is the ROOT entity, so this is the strictest
// confirm: the danger action stays disabled until the user types the exact
// `displayName` (case-sensitive). The body warns about dangling references.
//
// Thin wrapper over the shared TypedDeleteDialog gate (REQ-UX-15): it only maps
// the organisation-specific i18n copy + `matchText` onto the shared gate. The
// parent view owns the write + toast + navigation.
import { Component, booleanAttribute, computed, input, model, output } from '@angular/core'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import type { Organisation } from '@/api'
import { t } from '@/i18n'

@Component({
  selector: 'app-organisation-delete-dialog',
  imports: [TypedDeleteDialog],
  templateUrl: './organisation-delete-dialog.html',
  styleUrl: './organisation-delete-dialog.css',
})
export class OrganisationDeleteDialog {
  readonly open = model(false)
  readonly organisation = input.required<Organisation>()
  /** In-flight delete: confirm shows a spinner and cancel is disabled. */
  readonly loading = input(false, { transform: booleanAttribute })
  readonly confirm = output<void>()

  protected readonly t = t

  /**
   * What the user must type to arm the delete — the name, or the `schoolUnitCode` when the
   * record has none.
   *
   * ⚠ `||`, NOT `?? ''`: `displayName` is optional (and may be `""`) in
   * src/main/resources/schema/organisation.schema.json, and TypedDeleteDialog gates the danger
   * action on `confirmation !== matchText` — an empty `matchText` would arrive already armed,
   * silently removing the typed-confirmation gate (REQ-UX-08) for the hardest record to
   * identify. Do not "simplify" it to match its siblings.
   *
   * ASSUMPTION STATED: this leans on `schoolUnitCode` being non-empty (schema-required, but
   * with no `minLength`).
   */
  protected readonly confirmName = computed(
    () => this.organisation().displayName || this.organisation().schoolUnitCode,
  )
}

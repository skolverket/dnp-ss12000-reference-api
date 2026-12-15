// UC-DUT-01 (detail) — mirrors the CANONICAL organisation/person/group detail screen
// (REQ-UX-18: calm layout leading with identity, then quiet metadata), plus UC-DUT-05's
// taught-activities panel.
//
// REQ-UX-18: "Redigera" (UC-DUT-03) is this screen's ONE filled button in every state —
// the UC-DUT-04 delete beside it is a quiet secondary, the skeleton carries no buttons
// and the not-found fallback's "back" is a secondary.
//
// A duty has no name of its own, so `person` and `dutyAt` are resolved by the SAME batch
// lookups the list uses (useDutyReferences). For a single duty that is AT MOST one call per
// entity type: 2 for an assigned duty, 1 when `person` is absent. Never a per-reference GET.
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import { AppButton, AppSkeleton, EmptyState, EmptyStateAction } from '@/components/kit'
import { RelatedEntitiesPanel } from '@/components/related-entities-panel'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import { activities, duties } from '@/api'
import type { Duty } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useDutyReferences,
  useRelationRows,
  useRequestGuard,
} from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

@Component({
  selector: 'app-duty-detail-view',
  imports: [
    AppButton,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    RelatedEntitiesPanel,
    RelatedLogsPanel,
    TypedDeleteDialog,
    RouterLink,
  ],
  templateUrl: './duty-detail-view.html',
  styleUrls: ['../detail-view.css', './duty-detail-view.css'],
})
export class DutyDetailView {
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly formatDateTime = formatDateTime

  protected readonly duty = signal<Duty | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  private readonly breadcrumb = useBreadcrumbLabel()

  protected readonly references = useDutyReferences()

  // UC-INF-45: `dutyRole` is typed `DutyRole` but duty.schema.json declares it as a plain
  // string with no enum, so this VALUE is unbounded. `enumLabel` falls back to the raw
  // value, which is why this <h1> can no longer read `duties.dutyRole.<value>`.
  protected readonly dutyRoleLabel = computed(() => {
    const duty = this.duty()
    return duty ? enumLabel({ t, te }, 'duties.dutyRole', duty.dutyRole) : ''
  })

  // --- UC-DUT-05: the activities this duty teaches (the SHARED row projection). ---
  protected readonly relationRows = useRelationRows()

  /**
   * The panel's ONE call: `GET /activities?teacher={dutyId}` (REQ-API-04). `teacher` takes
   * the DUTY's id (`Activity.teachers` references duties). The panel supplies the `limit`,
   * never a `pageToken`, and no `sortkey`. The panel refetches when its `recordId` changes,
   * not when this function does. It renders only inside the loaded branch.
   */
  protected readonly fetchTaughtActivities = (limit: number) =>
    activities.list({ teacher: this.duty()!.id, limit })

  // UC-INF-06 / REQ-UX-05: the SHARED stale-response guard (composables/useRequestGuard.ts).
  private readonly request = useRequestGuard()

  constructor() {
    // Vue: onMounted(load) + watch(route.params.id). The component is REUSED when navigating
    // between detail pages, so the input changes in place; one effect covers both.
    effect(() => {
      const id = this.id()
      untracked(() => void this.load(id))
    })
  }

  private async load(id: string) {
    const requestId = this.request.nextRequestId()
    this.loading.set(true)
    this.failed.set(false)
    this.duty.set(null)
    this.breadcrumb.set(null)
    try {
      const d = await duties.get(id)
      // A superseded response is DISCARDED silently: neither the record NOR the breadcrumb
      // may describe a duty the user has navigated away from. The `return` also skips the
      // reference lookups — a superseded fetch must not start a second read.
      if (!this.request.isCurrent(requestId)) return
      this.duty.set(d)
      // A Duty has NO displayName, so the crumb is its dutyRole LABEL (Tjänstgöringar ›
      // Lärare), via `enumLabel` for the same reason as the h1 (UC-INF-45).
      this.breadcrumb.set(enumLabel({ t, te }, 'duties.dutyRole', d.dutyRole))
    } catch (error) {
      // A superseded rejection sets no failure, raises no toast and starts no lookup.
      if (!this.request.isCurrent(requestId)) return
      this.failed.set(true)
      presentError(error)
    } finally {
      // Only the current request owns the spinner.
      if (this.request.isCurrent(requestId)) this.loading.set(false)
    }

    // The duty is RENDERED at this point — the reference lookups are a second, independent
    // read that names it. A duty that failed to load resolves to zero ids: ZERO calls.
    const duty = this.duty()
    await this.references.resolve(duty ? [duty] : [])
  }

  protected goBack() {
    void this.router.navigate(['/duties'])
  }

  protected goToEdit() {
    void this.router.navigate(['/duties', this.id(), 'edit'])
  }

  // --- UC-DUT-04: delete (typed confirmation → DELETE → 202). ---
  // A Duty has NO displayName, so the gate matches `dutyRoleLabel` — the identity this
  // screen leads with (h1 and breadcrumb), derived from the REQUIRED `dutyRole`, so it is
  // always present and needs NO lookup. The role is not unique across duties: the gate
  // buys deliberateness, identifying the record is the dialog BODY's job.
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  /**
   * The dialog body: the person and the organisation exactly as this page resolved them
   * (lookup result → embedded `displayName` → raw id), plus the role. No extra fetch; an
   * unassigned duty gets its own sentence.
   */
  protected readonly deleteBody = computed(() => {
    const d = this.duty()
    if (!d) return ''
    const organisation = this.references.organisationLabel(d.dutyAt)
    return d.person
      ? t('duties.deleteConfirm.body', {
          role: this.dutyRoleLabel(),
          person: this.references.personLabel(d.person),
          organisation,
        })
      : t('duties.deleteConfirm.bodyNoPerson', { role: this.dutyRoleLabel(), organisation })
  })

  protected async onDeleteConfirm() {
    // The loaded record in a plain const: the null guard (a concurrent `load` may null it).
    const target = this.duty()
    if (!target) return
    this.deleting.set(true)
    const ok = await performWrite({
      // DELETE /duties with an ObjectReference only ({ id }). Resolves on 202.
      action: () => duties.remove([{ id: target.id }]),
      successMessage: t('duties.deleteConfirm.deleted'),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      // No optimistic update: we leave the page and the list refetches on mount.
      void this.router.navigate(['/duties'])
    }
    // On failure performWrite already toasted; the dialog stays open with the typed
    // confirmation preserved so the user can retry.
  }
}

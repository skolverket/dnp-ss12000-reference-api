// UC-ORG-01 (detail) — the CANONICAL entity-detail screen (REQ-UX-18: calm
// layout leading with identity + primary data; REQ-UX-22: replicated by the
// other four entities). Fetches one organisation by route param.
//
// UC-ORG-05 adds the relation panels — groups, duties, activities and (later) the persons
// ENROLLED here — all the SAME shared RelatedEntitiesPanel, so this file contributes only
// what differs per panel: which filter to send, what a row says (useRelationRows) and the
// heading/empty wording. Inventing a query param is forbidden (REQ-API-00); staff are
// reached through the duties panel.
import { Component, effect, inject, input, signal, untracked } from '@angular/core'
import { Router } from '@angular/router'
import { AppButton, AppSkeleton, EmptyState, EmptyStateAction } from '@/components/kit'
import { RelatedEntitiesPanel } from '@/components/related-entities-panel'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { activities, duties, groups, organisations, persons } from '@/api'
import type { Duty, Organisation } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useDutyReferences,
  useRelationRows,
  useRequestGuard,
} from '@/composables'
import { formatDateTime } from '@/utils/format'
import { t } from '@/i18n'
import { OrganisationDeleteDialog } from './organisation-delete-dialog'

@Component({
  selector: 'app-organisation-detail-view',
  imports: [
    AppButton,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    RelatedEntitiesPanel,
    RelatedLogsPanel,
    OrganisationDeleteDialog,
  ],
  templateUrl: './organisation-detail-view.html',
  styleUrls: ['../detail-view.css', './organisation-detail-view.css'],
})
export class OrganisationDetailView {
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly formatDateTime = formatDateTime

  protected readonly organisation = signal<Organisation | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  private readonly breadcrumb = useBreadcrumbLabel()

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
    this.organisation.set(null)
    this.breadcrumb.set(null)
    try {
      const org = await organisations.get(id)
      // A superseded response is DISCARDED silently: neither the record NOR the
      // breadcrumb may describe a record the user has navigated away from.
      if (!this.request.isCurrent(requestId)) return
      this.organisation.set(org)
      // Organisationer › {displayName}. `?? null` for a nameless record (optional per
      // organisation.schema.json): AppBreadcrumbs gates the dynamic crumb on a truthy label.
      this.breadcrumb.set(org.displayName ?? null)
    } catch (error) {
      // A superseded rejection says nothing about the record now on screen, so it
      // sets no failure and raises no toast.
      if (!this.request.isCurrent(requestId)) return
      this.failed.set(true)
      presentError(error)
    } finally {
      // Only the current request owns the spinner.
      if (this.request.isCurrent(requestId)) this.loading.set(false)
    }
  }

  protected goBack() {
    void this.router.navigate(['/organisations'])
  }

  protected goToEdit() {
    void this.router.navigate(['/organisations', this.id(), 'edit'])
  }

  // --- UC-ORG-05: the relation panels. ---
  //
  // `organisation` is a DECLARED filter on /groups, /duties and /activities (openapi.yml), so
  // each panel is one standard filtered call. It is a REPEATED ARRAY param on /groups and a
  // SINGLE value on /duties and /activities — hence the array literal for /groups only. The
  // panel supplies the `limit`, never a `pageToken` (C1) and no `sortkey` (C2).
  //
  // The panels refetch when their `recordId` changes, not when these functions do.
  protected readonly relationRows = useRelationRows()

  protected readonly fetchGroups = (limit: number) =>
    groups.list({ organisation: [this.id()], limit })

  protected readonly fetchDuties = (limit: number) =>
    duties.list({ organisation: this.id(), limit })

  protected readonly fetchActivities = (limit: number) =>
    activities.list({ organisation: this.id(), limit })

  /**
   * The persons ENROLLED at this school unit — the standard's `relationship.*` filter on
   * /persons, implemented for the `enrolment` entity type only. The two params always travel
   * together (the gateway 400s `relationship.organisation` without the type). The row's
   * qualifier is the enrolment at THIS unit, so the projection reads the route id lazily.
   */
  protected readonly fetchEnrolledPersons = (limit: number) =>
    persons.list({
      'relationship.entity.type': 'enrolment',
      'relationship.organisation': this.id(),
      limit,
    })
  protected readonly enrolledPersonRow = this.relationRows.enrolledPersonRow(() => this.id())

  /**
   * The duties panel's row names. A `Duty` has no `displayName`, so its rows are labelled by
   * the person holding the duty, resolved with ONE batch lookup (REQ-REL-02). `resolvePersons`
   * only: every row's `dutyAt` IS this organisation. Runs off the panel's `loaded` event, after
   * the rows are on screen; a failed lookup never rejects (it sets `dutyNamesFailed`).
   */
  private readonly dutyReferences = useDutyReferences()
  protected readonly dutyRow = this.relationRows.dutyRow(this.dutyReferences)
  protected readonly dutyNamesFailed = this.dutyReferences.failed

  protected async onDutiesLoaded(rows: Duty[]) {
    await this.dutyReferences.resolvePersons(rows)
  }

  // --- UC-ORG-04: delete (typed confirmation → DELETE → 202). ---
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  protected async onDeleteConfirm() {
    // The loaded record in a plain const: the null guard (a concurrent `load` may null it).
    const target = this.organisation()
    if (!target) return
    this.deleting.set(true)
    const ok = await performWrite({
      // DELETE /organisations with an ObjectReference only ({ id }). Resolves on 202.
      action: () => organisations.remove([{ id: target.id }]),
      successMessage: t('organisations.deleteConfirm.deleted'),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      // No optimistic update: we leave the page and the list refetches on mount.
      void this.router.navigate(['/organisations'])
    }
    // On failure performWrite already toasted; the dialog stays open with the typed
    // confirmation preserved so the user can retry.
  }
}

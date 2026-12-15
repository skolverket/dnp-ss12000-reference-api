// UC-ACT-01 (detail) — mirrors the CANONICAL organisation/person/group/duty detail
// screen (REQ-UX-18: calm layout leading with identity, then quiet metadata).
//
// UC-ACT-03 needs NO section of its own: the Skolverket DNP binding is `parentActivity`,
// an identifier defined in Skolverket's system — NOT a pointer to another activity in this
// database — and this page renders it as text, never as a link, with Skolverket's own code
// beside it when their open-data list has the id.
//
// REQ-UX-18: "Redigera" (UC-ACT-04) is this screen's ONE filled button in every state; the
// UC-ACT-05 delete beside it is a quiet secondary, the skeleton carries no buttons and the
// not-found "back" is a secondary.
//
// THE ACCEPTANCE CRITERION lives here: opening an activity shows its `groups`, `teachers`
// and `organisation`, for a FIXED number of batch calls however many references there are:
// ONE organisations/groups/duties lookup each (in parallel), then ONE persons lookup —
// SEQUENTIAL by nature, as a teacher is a reference to a DUTY.
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import { AppButton, AppSkeleton, EmptyState, EmptyStateAction } from '@/components/kit'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import { activities } from '@/api'
import type { Activity, DutyAssignment } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useActivityReferences,
  useRequestGuard,
  useSkolverketActivities,
} from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

@Component({
  selector: 'app-activity-detail-view',
  imports: [
    AppButton,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    RouterLink,
    RelatedLogsPanel,
    TypedDeleteDialog,
  ],
  templateUrl: './activity-detail-view.html',
  styleUrls: ['../detail-view.css', './activity-detail-view.css'],
})
export class ActivityDetailView {
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly formatDateTime = formatDateTime

  protected readonly activity = signal<Activity | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  private readonly breadcrumb = useBreadcrumbLabel()

  protected readonly references = useActivityReferences()
  // Skolverket's live open-data list, only to NAME the `parentActivity` id. Never fatal.
  protected readonly skolverket = useSkolverketActivities()

  /**
   * `activityType` is OPTIONAL (§5). Via `enumLabel` because the value came off the WIRE
   * (UC-INF-45): an unlisted type must read as itself, never as a key path.
   */
  protected readonly activityTypeLabel = computed(() => {
    const type = this.activity()?.activityType
    return type ? enumLabel({ t, te }, 'activities.activityType', type) : ''
  })

  protected readonly groupCount = computed(() => this.activity()?.groups.length ?? 0)
  protected readonly teacherCount = computed(() => this.activity()?.teachers?.length ?? 0)

  // UC-INF-06 / REQ-UX-05: the SHARED stale-response guard. The component is reused on
  // `/activities/a → /activities/b` (and UC-MON-05's inbox deep-links record → record).
  private readonly request = useRequestGuard()

  constructor() {
    // Vue: onMounted(load) + watch(route.params.id). One effect covers both.
    effect(() => {
      const id = this.id()
      untracked(() => void this.load(id))
    })
  }

  private async load(id: string) {
    const requestId = this.request.nextRequestId()
    this.loading.set(true)
    this.failed.set(false)
    this.activity.set(null)
    this.breadcrumb.set(null)
    try {
      const found = await activities.get(id)
      // A superseded response is DISCARDED silently — record, breadcrumb AND the reference
      // lookups below (the `return` skips them).
      if (!this.request.isCurrent(requestId)) return
      this.activity.set(found)
      // An Activity HAS a displayName: the crumb is correct from the first render.
      this.breadcrumb.set(found.displayName)
    } catch (error) {
      // A superseded rejection sets no failure, raises no toast and starts no lookup.
      if (!this.request.isCurrent(requestId)) return
      this.failed.set(true)
      presentError(error)
    } finally {
      // Only the current request owns the spinner.
      if (this.request.isCurrent(requestId)) this.loading.set(false)
    }

    // The activity is RENDERED here; the lookups are a second, independent read. An
    // activity that failed to load resolves to zero ids and therefore ZERO calls.
    const loaded = this.activity()
    await this.references.resolveAll(loaded ? [loaded] : [])
  }

  protected goBack() {
    void this.router.navigate(['/activities'])
  }

  protected goToEdit() {
    void this.router.navigate(['/activities', this.id(), 'edit'])
  }

  /**
   * The marker beside a teacher chip, or '' when the chip shows a real name: a dangling
   * duty, a duty with no incumbent and a person record that is gone are different claims.
   */
  protected teacherMarker(assignment: DutyAssignment): string {
    const issue = this.references.teacherIssue(assignment)
    if (issue === 'duty') return t('activities.detail.teachers.missingDuty')
    if (issue === 'noPerson') return t('activities.detail.teachers.noPerson')
    if (issue === 'person') return t('activities.detail.teachers.missingPerson')
    return ''
  }

  // --- UC-ACT-05: delete (typed confirmation → DELETE → 202). The gate matches the record's
  // own displayName, typeable even while every reference lookup is in flight or has failed.
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  /**
   * The dialog body: the activity's name plus the organisation exactly as this page resolved
   * it (lookup → embedded name → raw id), so opening the dialog issues NO extra request.
   */
  protected readonly deleteBody = computed(() => {
    const activity = this.activity()
    return activity
      ? t('activities.deleteConfirm.body', {
          name: activity.displayName,
          organisation: this.references.organisationLabel(activity.organisation),
        })
      : ''
  })

  protected async onDeleteConfirm() {
    // The loaded record in a plain const: the null guard (a concurrent `load` may null it).
    const target = this.activity()
    if (!target) return
    this.deleting.set(true)
    const ok = await performWrite({
      // DELETE /activities with an ObjectReference only ({ id }). Resolves on 202.
      action: () => activities.remove([{ id: target.id }]),
      successMessage: t('activities.deleteConfirm.deleted'),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      // No optimistic update: we leave the page and the list refetches on mount.
      void this.router.navigate(['/activities'])
    }
    // On failure performWrite already toasted; the dialog stays open with the typed
    // confirmation preserved so the user can retry.
  }
}

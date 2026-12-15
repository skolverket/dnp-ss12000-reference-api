// UC-PER-02 (view person detail) — mirrors the CANONICAL organisation detail
// screen (REQ-UX-18: calm layout leading with identity + primary data; quiet
// sections; progressive disclosure). Adds the civicNo reveal POLICY (hard rules,
// §6 UC-PER-02 business_rules):
//   1. protected identity (securityMarking !== 'Ingen') → NO reveal control at
//      all, fully-masked value only, a prominent securityMarking notice.
//   2. 'Ingen' → masked by default with an explicit quiet "Visa" button; reveal
//      is per-session/temporary and re-masks on navigation (destroy) AND blur.
//   3. REMOVED by product ruling 2026-08-17 (UC-INF-35) — was "every reveal is
//      audited". See `onReveal` for why the audit is gone.
//   4. the full civicNo is never logged anywhere.
//
// The full rationale for every rule below lives in the Vue original
// (ui-old/src/views/persons/PersonDetailView.vue); the comments here keep the load-bearing parts.
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppBadge,
  AppButton,
  AppDialog,
  AppSkeleton,
  EmptyState,
  EmptyStateAction,
} from '@/components/kit'
import * as icons from '@/icons'
import { RelatedEntitiesPanel } from '@/components/related-entities-panel'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { StaleEditDialog } from '@/components/stale-edit-dialog'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import { activities, duties, groups, persons } from '@/api'
import type { Activity, Duty, Email, Enrolment, Group, Person } from '@/api'
import type { RelatedPage } from '@/composables'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useDutyReferences,
  useOrganisationNames,
  useRelationRows,
  useRequestGuard,
  useStaleEditGuard,
} from '@/composables'
import { maskCivicNo, personFullName } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

/** What ONE page of /groups told us about this person's memberships. */
interface MembershipScan {
  /** The groups on that page whose `groupMemberships[]` name this person. */
  groups: Group[]
  /** How many groups were EXAMINED to find them — the panel's honest scope number. */
  examined: number
  /** The page carried a token, so groups we never looked at exist. */
  bounded: boolean
}

@Component({
  selector: 'app-person-detail-view',
  imports: [
    RouterLink,
    LucideDynamicIcon,
    AppBadge,
    AppButton,
    AppDialog,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    RelatedEntitiesPanel,
    RelatedLogsPanel,
    StaleEditDialog,
    TypedDeleteDialog,
  ],
  templateUrl: './person-detail-view.html',
  styleUrls: ['../detail-view.css', './person-detail-view.css'],
  // POLICY rule 2: leaving the browser window (blur) drops the reveal. The listener goes
  // with the component, and so does `revealed`: a fresh instance always starts masked.
  host: { '(window:blur)': 'reMask()' },
})
export class PersonDetailView {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t

  protected readonly person = signal<Person | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  private readonly breadcrumb = useBreadcrumbLabel()

  // Reveal is per-session/temporary state (POLICY rule 2): starts masked, is only
  // ever true for the 'Ingen' branch, and is re-masked on any navigation or blur.
  protected readonly revealed = signal(false)

  // Protected identity (POLICY rule 1): any marking other than 'Ingen'.
  protected readonly isProtected = computed(() => {
    const marking = this.person()?.securityMarking
    return Boolean(marking && marking !== 'Ingen')
  })

  // UC-INF-45: an unlisted marking renders the RAW WIRE VALUE, never a dotted key path.
  protected readonly securityMarkingLabel = computed(() => {
    const marking = this.person()?.securityMarking
    return marking ? enumLabel({ t, te }, 'persons.securityMarking', marking) : ''
  })

  /**
   * UC-INF-45 / UC-INF-59: an unknown email type renders verbatim; an ABSENT one (null,
   * missing or '') renders a neutral word from OUTSIDE the `persons.emailType` namespace.
   */
  protected emailTypeLabel(type: Email['type']): string {
    if (!type) return t('persons.detail.emails.typeUnknown')
    return enumLabel({ t, te }, 'persons.emailType', type)
  }

  protected readonly fullName = computed(() => {
    const p = this.person()
    if (!p) return ''
    return personFullName(p)
  })

  // The ONLY path that renders the full value: an explicit reveal, never for a protected identity.
  protected readonly civicNoDisplay = computed(() => {
    const p = this.person()
    if (!p) return ''
    if (this.revealed() && !this.isProtected()) return p.civicNo.value
    return maskCivicNo(p.civicNo?.value, p.securityMarking)
  })

  protected reMask() {
    this.revealed.set(false)
  }

  // UC-INF-06 / REQ-UX-05: the SHARED stale-response guard. On THIS screen it is also a
  // POLICY guard: person A landing under person B's active reveal would show A's full civicNo.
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
    this.person.set(null)
    // Always start masked for a freshly loaded record, BEFORE the await (POLICY rule 2).
    this.reMask()
    this.breadcrumb.set(null)
    try {
      const p = await persons.get(id)
      // A superseded response is DISCARDED silently — a REVEAL-POLICY rule here.
      if (!this.request.isCurrent(requestId)) return
      this.person.set(p)
      // Personer › {full name}.
      this.breadcrumb.set(personFullName(p))
    } catch (error) {
      // A superseded rejection sets no failure and raises no toast.
      if (!this.request.isCurrent(requestId)) return
      this.failed.set(true)
      // presentError never receives the civicNo (POLICY rule 4).
      presentError(error)
    } finally {
      if (this.request.isCurrent(requestId)) this.loading.set(false)
    }

    // UC-INF-48: ONE lookup names every enrolment's school unit, after the record renders.
    // Zero ids (no enrolments, or a failed load) → zero calls. It never rejects.
    await this.organisationNames.resolve(
      (this.person()?.enrolments ?? []).map((enrolment) => enrolment.enroledAt),
    )
  }

  protected onReveal() {
    // Never reveal a protected identity, even if called defensively (POLICY rule 1).
    if (this.isProtected() || !this.person()) return
    this.revealed.set(true)
    // ⚠ DELIBERATELY NOT AUDITED (product ruling 2026-08-17, UC-INF-35). Do not re-add one.
  }

  protected goBack() {
    void this.router.navigate(['/persons'])
  }

  protected goToEdit() {
    void this.router.navigate(['/persons', this.id(), 'edit'])
  }

  // --- UC-PER-06: delete (typed confirmation → DELETE → 202). ---
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  protected async onDeleteConfirm() {
    // The loaded record in a plain const: the null guard (a concurrent `load` may null it).
    const target = this.person()
    if (!target) return
    this.deleting.set(true)
    const ok = await performWrite({
      // DELETE /persons with an ObjectReference only ({ id }). Resolves on 202.
      action: () => persons.remove([{ id: target.id }]),
      successMessage: t('persons.detail.deleteConfirm.deleted'),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      void this.router.navigate(['/persons'])
    }
    // On failure performWrite already toasted; the dialog stays open for a retry.
  }

  // UC-INF-48: the enrolments' `enroledAt` names (lookup result → embedded displayName → id).
  // A second instance beside the duties panel's `dutyReferences`: different entry points,
  // different timing, so sharing would save no request.
  protected readonly organisationNames = useOrganisationNames()
  // D27: the enrolment section's degraded-lookup notice.
  protected readonly enrolmentNamesFailed = this.organisationNames.failed

  // --- UC-PER-08: cancel an enrolment (cancelled = true via PUT /persons). ---
  protected readonly cancelOpen = signal(false)
  protected readonly cancelling = signal(false)
  // The target enrolment is an ARRAY INDEX, never object equality (two can be equal).
  private readonly cancelIndex = signal<number | null>(null)

  // The confirm names the unit exactly as its row does (UC-INF-48 precedence).
  protected readonly cancelTargetLabel = computed(() => {
    const idx = this.cancelIndex()
    if (idx == null) return ''
    const enrolment = this.person()?.enrolments?.[idx]
    return enrolment ? this.organisationNames.organisationLabel(enrolment.enroledAt) : ''
  })

  protected openCancel(index: number) {
    this.cancelIndex.set(index)
    this.cancelOpen.set(true)
  }

  // UC-INF-37: the cancel is a PUT of the whole person, so it gets the SHARED pre-save check.
  // `checking` covers the pre-save GET; `cancelling` the PUT plus its confirming read, and is
  // raised INSIDE `writeCancellation` (on the stale path `save` is never called).
  protected readonly cancelGuard = useStaleEditGuard<Person>({
    refetch: () => persons.get(this.id()),
    save: (loaded) => this.writeCancellation(loaded),
    reload: () => this.reloadFromServer(),
  })

  protected async onCancelConfirm() {
    const p = this.person()
    if (!p || this.cancelIndex() == null || !p.enrolments) return
    await this.cancelGuard.submit(p)
  }

  /**
   * The cancellation write. `loadedPerson` is the record the guard COMPARED; on "save anyway"
   * it is the STALE one and spreading it overwrites the other editor's changes — that is what
   * "save anyway" means on every seam. The index is read against that same record.
   */
  private async writeCancellation(loadedPerson: Person) {
    const index = this.cancelIndex()
    if (index == null || !loadedPerson.enrolments) return
    this.cancelling.set(true)

    // Start from the COMPLETE loaded person; replace ONLY the target enrolment; strip the
    // readOnly-on-write `meta`.
    const enrolments = loadedPerson.enrolments.map((enrolment, i) =>
      i === index ? { ...enrolment, cancelled: true } : enrolment,
    )
    const fullPerson: Person = { ...loadedPerson, enrolments }
    delete fullPerson.meta

    const ok = await performWrite({
      action: () => persons.update([fullPerson]),
      successMessage: t('persons.detail.enrolments.cancelConfirm.cancelled'),
    })

    if (ok) {
      await this.adoptStoredPerson(loadedPerson, enrolments)
      this.cancelOpen.set(false)
      this.cancelIndex.set(null)
    }
    // ONE spinner for the PUT and its confirming read; on failure the dialog stays open.
    this.cancelling.set(false)
  }

  // --- Delete an enrolment (DROP the entry via PUT /persons). ---
  // Same shape as the cancel, with its own state so neither dialog takes the other's target.
  protected readonly deleteEnrolmentOpen = signal(false)
  protected readonly deletingEnrolment = signal(false)
  private readonly deleteEnrolmentIndex = signal<number | null>(null)

  protected readonly deleteEnrolmentTargetLabel = computed(() => {
    const idx = this.deleteEnrolmentIndex()
    if (idx == null) return ''
    const enrolment = this.person()?.enrolments?.[idx]
    return enrolment ? this.organisationNames.organisationLabel(enrolment.enroledAt) : ''
  })

  protected openDeleteEnrolment(index: number) {
    this.deleteEnrolmentIndex.set(index)
    this.deleteEnrolmentOpen.set(true)
  }

  protected readonly deleteEnrolmentGuard = useStaleEditGuard<Person>({
    refetch: () => persons.get(this.id()),
    save: (loaded) => this.writeEnrolmentDeletion(loaded),
    reload: () => this.reloadFromServer(),
  })

  protected async onDeleteEnrolmentConfirm() {
    const p = this.person()
    if (!p || this.deleteEnrolmentIndex() == null || !p.enrolments) return
    await this.deleteEnrolmentGuard.submit(p)
  }

  /** `writeCancellation`'s rules; an emptied list OMITS the key, as the edit form's PUT does. */
  private async writeEnrolmentDeletion(loadedPerson: Person) {
    const index = this.deleteEnrolmentIndex()
    if (index == null || !loadedPerson.enrolments) return
    this.deletingEnrolment.set(true)

    const enrolments = loadedPerson.enrolments.filter((_, i) => i !== index)
    const fullPerson: Person = { ...loadedPerson, enrolments }
    if (enrolments.length === 0) delete fullPerson.enrolments
    delete fullPerson.meta

    const ok = await performWrite({
      action: () => persons.update([fullPerson]),
      successMessage: t('persons.detail.enrolments.deleteConfirm.deleted'),
    })

    if (ok) {
      await this.adoptStoredPerson(loadedPerson, enrolments)
      this.deleteEnrolmentOpen.set(false)
      this.deleteEnrolmentIndex.set(null)
    }
    this.deletingEnrolment.set(false)
  }

  /**
   * Adopt the STORED record as the rendered state AND the next stale-check baseline: the
   * gateway stamps `meta.modified` itself, so a locally assembled record would make every
   * second cancel warn. A plain `persons.get`, NOT `load()`: no skeleton, no breadcrumb reset,
   * no re-mask (the user did not leave the record). Adoption can only TIGHTEN masking.
   */
  private async adoptStoredPerson(loadedPerson: Person, enrolments: Enrolment[]) {
    const savedId = this.id()
    try {
      const stored = await persons.get(savedId)
      // A record for the person we saved must never land on another person's page. Compares
      // the route id and does NOT touch `request` (that would strand an in-flight load).
      if (this.id() !== savedId) return
      this.person.set(stored)
      this.breadcrumb.set(this.fullName())
    } catch {
      // The write LANDED (performWrite toasted it); only the confirming read failed. Keep the
      // optimistic record, with no second toast.
      this.person.set({ ...loadedPerson, enrolments })
    }
  }

  /**
   * "Läs in serverns version": drop the pending targets FIRST (an index into the record
   * being replaced), then re-run `load()`, which also re-masks.
   */
  private async reloadFromServer() {
    this.cancelOpen.set(false)
    this.cancelIndex.set(null)
    this.deleteEnrolmentOpen.set(false)
    this.deleteEnrolmentIndex.set(null)
    await this.load(this.id())
  }

  // --- UC-PER-09 / REQ-REL-01: the three relation panels. ---
  //
  // Only /duties has a person filter. `?member=` and `?expand=groupMemberships` do not exist
  // (correction C4), and an unrecognised param is silently IGNORED by the gateway, so the
  // other two panels fetch ONE bounded page and filter here (decision D2), disclosing the scan.
  //
  // The panels refetch when their `recordId` changes, not when these functions do.
  protected readonly relationRows = useRelationRows()

  /** Panel 1 — server-filtered; the panel supplies `limit` and nothing else reaches the wire. */
  protected readonly fetchDuties = (limit: number) => duties.list({ person: this.id(), limit })

  /**
   * The membership scan, memoised per person — ONE `GET /groups` shared by TWO panels, whatever
   * order they mount in. A FAILED scan is shared too: the activities panel must not claim "none".
   */
  private membershipScan: { personId: string; page: Promise<MembershipScan> } | null = null

  private scanMemberships(personId: string, limit: number): Promise<MembershipScan> {
    if (this.membershipScan?.personId !== personId) {
      this.membershipScan = { personId, page: this.readMemberships(personId, limit) }
    }
    return this.membershipScan.page
  }

  private async readMemberships(personId: string, limit: number): Promise<MembershipScan> {
    // ONE page, no filter at all — `limit` is the only param /groups is given.
    const page = await groups.list({ limit })
    return {
      groups: page.data.filter((group) =>
        // Both `groupMemberships` and a membership's `person` are optional: no match, no crash.
        group.groupMemberships?.some((membership) => membership.person?.id === personId),
      ),
      examined: page.data.length,
      bounded: page.pageToken !== null,
    }
  }

  /** Panel 2 — the memberships scan, projected into the panel's page shape. */
  protected readonly fetchMemberships = async (limit: number): Promise<RelatedPage<Group>> => {
    const scan = await this.scanMemberships(this.id(), limit)
    return {
      data: scan.groups,
      // Deliberately null: the bound travels in `scan.bounded`.
      pageToken: null,
      scan: { examined: scan.examined, bounded: scan.bounded },
    }
  }

  /**
   * Panel 3 — activities reachable through the groups panel 2 found. Runs AFTER it, and
   * skips the request when the group set is empty (the intersection cannot change); `bounded`
   * then carries whether "no groups" is a fact or only what the scanned page showed.
   */
  protected readonly fetchGroupActivities = async (
    limit: number,
  ): Promise<RelatedPage<Activity>> => {
    const memberships = await this.scanMemberships(this.id(), limit)
    const groupIds = new Set(memberships.groups.map((group) => group.id))

    if (groupIds.size === 0) {
      return { data: [], pageToken: null, scan: { examined: 0, bounded: memberships.bounded } }
    }

    const page = await activities.list({ limit })
    return {
      data: page.data.filter((activity) => activity.groups.some((group) => groupIds.has(group.id))),
      pageToken: null,
      scan: {
        examined: page.data.length,
        // TWO bounds, either of which can hide a match.
        bounded: page.pageToken !== null || memberships.bounded,
      },
    }
  }

  /** The two scanned panels' honesty wordings, each naming the filter ITS collection lacks. */
  protected readonly membershipScanWording = {
    scope: (examined: number) => t('relations.personGroups.scanScope', { count: examined }),
    empty: (examined: number) => t('relations.personGroups.emptyScanned', { count: examined }),
  }

  protected readonly activityScanWording = {
    scope: (examined: number) => t('relations.personActivities.scanScope', { count: examined }),
    empty: (examined: number) => t('relations.personActivities.emptyScanned', { count: examined }),
  }

  /**
   * The duties panel's rows are labelled by the ORGANISATION (the person is the <h1>), named
   * by ONE batch lookup off the panel's `loaded` event. `resolveOrganisations` only: every
   * row's person IS this person. A failed lookup never rejects (it sets `dutyNamesFailed`).
   */
  private readonly dutyReferences = useDutyReferences()
  protected readonly dutyRow = this.relationRows.dutyRowForPerson(this.dutyReferences)
  protected readonly dutyNamesFailed = this.dutyReferences.failed

  protected async onDutiesLoaded(rows: Duty[]) {
    await this.dutyReferences.resolveOrganisations(rows)
  }
}

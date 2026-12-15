// UC-GRP-01 (detail) — mirrors the CANONICAL organisation/person detail screen
// (REQ-UX-18: calm layout leading with identity + primary data; quiet sections).
// Fetches one group by route param and lists its memberships (persons).
//
// UC-GRP-03 (manage memberships) lives INLINE in the memberships section, the
// same embedded-array-from-a-detail-page shape as UC-PER-08 (cancel an enrolment
// in PersonDetailView): no separate route, no page-level SaveBar / leave guard —
// the section's own Spara/Avbryt own the pending roster.
//
// UC-GRP-06 (efficient roster) resolves the member names + full detail in ONE
// batch POST /persons/lookup once the group is on screen, and UC-INF-48 names the
// organisation chip in ONE batch POST /organisations/lookup beside it: THREE calls
// for the whole page however many members it has, never a per-member GET and never a
// per-reference lookup (REQ-API-01/03).
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { AppButton, AppSkeleton, EmptyState, EmptyStateAction, FormField } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { StaleEditDialog } from '@/components/stale-edit-dialog'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import { personSource, type PickerOption } from '@/components/pickerSources'
import { groups, persons } from '@/api'
import type { Group, GroupMembership, Person } from '@/api'
import {
  membersNotEnrolledIn,
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useOrganisationNames,
  useRequestGuard,
  useStaleEditGuard,
} from '@/composables'
import { formatDateTime, maskCivicNo, personFullName } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

@Component({
  selector: 'app-group-detail-view',
  imports: [
    RouterLink,
    LucideDynamicIcon,
    AppButton,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    FormField,
    ReferencePicker,
    RelatedLogsPanel,
    StaleEditDialog,
    TypedDeleteDialog,
  ],
  templateUrl: './group-detail-view.html',
  styleUrls: ['../detail-view.css', './group-detail-view.css'],
})
export class GroupDetailView {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly formatDateTime = formatDateTime

  protected readonly group = signal<Group | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  private readonly breadcrumb = useBreadcrumbLabel()

  // UC-INF-45 — via `enumLabel` so an unlisted `groupType` renders the RAW WIRE VALUE
  // instead of the dotted key path (defence in depth: the write schema has an enum).
  protected readonly groupTypeLabel = computed(() => {
    const group = this.group()
    return group ? enumLabel({ t, te }, 'groups.groupType', group.groupType) : ''
  })

  // UC-INF-06 / REQ-UX-05: the stale-response guard for the GROUP fetch. Distinct from
  // `rosterRequest` below: two requests with different lifetimes cannot share one counter.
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
    this.group.set(null)
    this.exitMemberEdit()
    this.breadcrumb.set(null)
    try {
      const g = await groups.get(id)
      // A superseded response is DISCARDED silently, and the `return` also skips the
      // roster lookup — a superseded fetch must not start a second read.
      if (!this.request.isCurrent(requestId)) return
      this.group.set(g)
      this.breadcrumb.set(g.displayName)
    } catch (error) {
      if (!this.request.isCurrent(requestId)) return
      this.failed.set(true)
      presentError(error)
    } finally {
      // Only the current request owns the spinner.
      if (this.request.isCurrent(requestId)) this.loading.set(false)
    }

    // UC-GRP-06 + UC-INF-48: two independent enrichment reads, IN PARALLEL. Neither
    // rejects, so one failing never costs the other its names. An empty roster (or a
    // failed group) resolves to zero ids and therefore ZERO calls.
    const group = this.group()
    await Promise.all([
      this.loadMemberDetails(group?.groupMemberships ?? []),
      this.organisationNames.resolve(group ? [group.organisation] : []),
    ])
  }

  protected goBack() {
    void this.router.navigate(['/groups'])
  }

  protected goToEdit() {
    void this.router.navigate(['/groups', this.id(), 'edit'])
  }

  // --- UC-GRP-05: delete (typed confirmation → DELETE → 202). ---
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  protected async onDeleteConfirm() {
    // The loaded record in a plain const: the null guard (a concurrent `load` may null it).
    const target = this.group()
    if (!target) return
    this.deleting.set(true)
    const ok = await performWrite({
      // DELETE /groups with an ObjectReference only ({ id }). Resolves on 202.
      action: () => groups.remove([{ id: target.id }]),
      successMessage: t('groups.deleteConfirm.deleted'),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      // No optimistic update: we leave the page and the list refetches on mount.
      void this.router.navigate(['/groups'])
    }
    // On failure performWrite already toasted; the dialog stays open with the typed
    // confirmation preserved so the user can retry.
  }

  // UC-INF-48 — the organisation chip's NAME comes from ONE batch lookup; the composable
  // holds the precedence (lookup, embedded displayName, id).
  protected readonly organisationNames = useOrganisationNames()
  // D27 — the chip's "lookup failed" state.
  protected readonly organisationLookupFailed = this.organisationNames.failed

  // --- UC-GRP-06: the efficient roster (REQ-API-01/03). ---
  // The lookup is UNPAGED (one call, no chunking) and SILENTLY OMITS ids it cannot
  // resolve, so the result is NOT 1:1 with the request (see isMemberMissing).
  /** Looked-up members, keyed by person id. Read-only enrichment, never sent. */
  private readonly memberDetails = signal<Record<string, Person>>({})
  /** Ids the last SUCCESSFUL lookup asked about — the only ones that can be "missing". */
  private readonly lookedUpIds = signal<Set<string>>(new Set())
  private readonly membersLoading = signal(false)
  /** Quiet inline notice: the enrichment call failed, the roster is still rendered. */
  protected readonly membersLookupFailed = signal(false)
  // Monotonic guard (REQ-UX-05): a slower lookup belonging to a PREVIOUSLY viewed group
  // must never populate the roster now on screen.
  private rosterRequest = 0

  private async loadMemberDetails(memberships: GroupMembership[]) {
    const requestId = ++this.rosterRequest
    this.memberDetails.set({})
    this.lookedUpIds.set(new Set())
    this.membersLookupFailed.set(false)

    // De-duplicated ids; UC-INF-80: a membership that names NOBODY contributes no id.
    const ids = [...new Set(memberships.flatMap((m) => (m.person ? [m.person.id] : [])))]
    if (ids.length === 0) return

    this.membersLoading.set(true)
    try {
      const page = await persons.lookup({ ids })
      if (requestId !== this.rosterRequest) return
      const byId: Record<string, Person> = {}
      for (const person of page.data) byId[person.id] = person
      this.memberDetails.set(byId)
      this.lookedUpIds.set(new Set(ids))
    } catch {
      if (requestId !== this.rosterRequest) return
      // DECISION: no `presentError`, so NO toast — secondary enrichment; the quiet
      // inline notice says what is missing instead (REQ-UX-06).
      this.membersLookupFailed.set(true)
    } finally {
      if (requestId === this.rosterRequest) this.membersLoading.set(false)
    }
  }

  // --- UC-GRP-03: add / remove members, saved with PUT /groups. ---
  // Edit mode works on a PENDING copy so nothing reaches the server until Spara.
  protected readonly editingMembers = signal(false)
  protected readonly savingMembers = signal(false)
  /**
   * The pending roster. Kept members are the ORIGINAL objects from the loaded group
   * (identity preserved, so they round-trip untouched); a newly picked person gets a
   * fresh `{ person: { id } }` — the write shape.
   */
  private readonly pendingMembers = signal<GroupMembership[]>([])
  /** The picker's own model — reset to '' after each add so it is ready for the next. */
  protected readonly pickedPersonId = signal('')
  /** Quiet inline notice: the picked person is already in the pending roster. */
  protected readonly duplicateNotice = signal(false)

  // A class field, never inline in the template (a new source re-triggers the fetches).
  protected readonly personSrc = personSource()

  /**
   * Display labels of persons picked in THIS session, keyed by person id. Purely
   * cosmetic (a fresh `{ person: { id } }` carries no `displayName`). Never sent.
   */
  private readonly pickedLabels = signal<Record<string, string>>({})
  /** What the picker said of the enrolments (school types) of persons picked in THIS edit. */
  private readonly pickedSchoolTypes = signal<Record<string, string[] | undefined>>({})
  /** Soft, NON-blocking: persons picked in this edit with no enrolment in the group's school type. */
  protected readonly membersNotEnrolled = computed(() =>
    membersNotEnrolledIn(
      this.pendingMembers().flatMap((m) =>
        m.person ? [{ id: m.person.id, label: this.memberLabel(m) }] : [],
      ),
      this.pickedSchoolTypes(),
      this.group()?.schoolType ?? '',
    ),
  )

  /** The roster currently on screen: the pending copy while editing, else the loaded one. */
  protected readonly shownMembers = computed<GroupMembership[]>(() =>
    this.editingMembers() ? this.pendingMembers() : (this.group()?.groupMemberships ?? []),
  )
  protected readonly memberCount = computed(() => this.shownMembers().length)

  /**
   * The ONE resolution path for a member's display name: no person → em dash; then the
   * lookup result, the picked label, the embedded displayName, the raw id.
   */
  protected memberLabel(membership: GroupMembership): string {
    const person = membership.person
    if (!person) return '—'
    const detail = this.memberDetails()[person.id]
    return (
      (detail && personFullName(detail)) ||
      this.pickedLabels()[person.id] ||
      person.displayName ||
      person.id
    )
  }

  /** The ALWAYS-masked personnummer (REQ-UX-09); empty when the lookup gave no Person. */
  protected memberCivicNo(membership: GroupMembership): string {
    const person = membership.person
    if (!person) return ''
    const detail = this.memberDetails()[person.id]
    if (!detail) return ''
    return maskCivicNo(detail.civicNo?.value, detail.securityMarking)
  }

  /**
   * A member the lookup was asked about but did not return — the person is gone.
   * A FAILED lookup, a member added after it ran, and a personless row are not "missing".
   */
  protected isMemberMissing(membership: GroupMembership): boolean {
    if (!membership.person) return false
    const id = membership.person.id
    return this.lookedUpIds().has(id) && !this.memberDetails()[id]
  }

  /** Name-line skeleton (REQ-UX-20), only where nothing better than the raw id is known. */
  protected isMemberNamePending(membership: GroupMembership): boolean {
    if (!this.membersLoading()) return false
    const person = membership.person
    if (!person) return false
    const id = person.id
    return !this.memberDetails()[id] && !this.pickedLabels()[id] && !person.displayName
  }

  /**
   * The identity a roster row puts in the DOM — the PERSON's id, or the sentinel
   * `no-person` (UC-INF-80). The track key appends the index; the testid never does.
   */
  protected memberRowId(membership: GroupMembership): string {
    return membership.person?.id ?? 'no-person'
  }

  protected exitMemberEdit() {
    this.editingMembers.set(false)
    this.pendingMembers.set([])
    this.pickedPersonId.set('')
    this.duplicateNotice.set(false)
  }

  protected startMemberEdit() {
    // Shallow copy: a NEW array holding the SAME membership objects.
    this.pendingMembers.set([...(this.group()?.groupMemberships ?? [])])
    this.pickedSchoolTypes.set({})
    this.pickedPersonId.set('')
    this.duplicateNotice.set(false)
    this.editingMembers.set(true)
  }

  /** The ONE add path: a person chosen from the picker (REQ-VAL-02 — no free-typed ids). */
  protected onPersonSelected(option: PickerOption | null) {
    if (!option) return
    // Reset the picker either way so it is immediately usable again.
    this.pickedPersonId.set('')
    if (this.pendingMembers().some((m) => m.person?.id === option.id)) {
      // Adding an existing member is a NO-OP with a quiet notice.
      this.duplicateNotice.set(true)
      return
    }
    this.duplicateNotice.set(false)
    this.pickedLabels.update((labels) => ({ ...labels, [option.id]: option.label }))
    this.pickedSchoolTypes.update((types) => ({ ...types, [option.id]: option.schoolTypes }))
    this.pendingMembers.update((members) => [...members, { person: { id: option.id } }])
  }

  protected removeMember(index: number) {
    this.duplicateNotice.set(false)
    this.pendingMembers.update((members) => members.filter((_, i) => i !== index))
  }

  // --- UC-INF-21: the roster save gets the SAME pre-save concurrency check. ---
  // `checking` covers the pre-save GET, `savingMembers` the PUT plus the confirming read,
  // so `savingMembers` is raised INSIDE `writeMembers` (on the stale path `save` is never
  // called, and a flag raised before the check would never be lowered).
  // "Load the server version" runs `load()`, whose first act is `exitMemberEdit()`.
  protected readonly memberGuard = useStaleEditGuard<Group>({
    refetch: () => groups.get(this.id()),
    save: (loaded) => this.writeMembers(loaded),
    reload: () => this.load(this.id()),
  })

  protected async saveMembers() {
    const g = this.group()
    if (!g) return
    await this.memberGuard.submit(g)
  }

  /**
   * The roster write. `loadedGroup` is the record the guard COMPARED; on "save anyway"
   * that is the STALE one, so spreading it overwrites the other editor's fields — on purpose.
   */
  private async writeMembers(loadedGroup: Group) {
    this.savingMembers.set(true)

    // Preservation rule: the COMPLETE loaded group, ONLY groupMemberships replaced (an
    // explicit `[]` when emptied). `meta` is sent for conformance and is inert server-side.
    const now = new Date().toISOString()
    const members = this.pendingMembers()
    const payload: Group = {
      ...loadedGroup,
      groupMemberships: members,
      meta: { created: loadedGroup.meta?.created ?? now, modified: now },
    }

    const ok = await performWrite({
      action: () => groups.update([payload]),
      successMessage: t('groups.detail.members.saved'),
    })

    if (ok) {
      await this.adoptStoredGroup(loadedGroup, members)
      this.exitMemberEdit()
    }
    // ONE spinner for ONE user action: the PUT and the confirming read.
    this.savingMembers.set(false)
  }

  /**
   * Adopt the STORED record as the rendered state AND the stale-check baseline: the
   * gateway restamps `meta.modified` on every save, so a locally assembled record would
   * make the NEXT save warn. A plain `groups.get`, not `load()` (no skeleton, no lookup).
   */
  private async adoptStoredGroup(loadedGroup: Group, members: GroupMembership[]) {
    const savedId = this.id()
    try {
      const stored = await groups.get(savedId)
      // Never land on the page of a group the user has since navigated to. Deliberately
      // does NOT touch `request` (that would strand an in-flight `load()`'s skeleton).
      if (this.id() !== savedId) return
      this.group.set(stored)
      this.breadcrumb.set(stored.displayName)
    } catch {
      // The write LANDED (already toasted); fall back to the optimistic record, silently.
      this.group.set({ ...loadedGroup, groupMemberships: members })
    }
  }
}

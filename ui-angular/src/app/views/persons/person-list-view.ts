// UC-PER-01 (search & list persons) — replicates the CANONICAL organisation list
// screen (REQ-UX-22): scoped search → DataTable (client-side sort, cursor paging)
// → load-more. Persons differ only in having a REAL server-side search (§7.1) and
// masked civicNo (REQ-UX-09); the list state lives in usePersonsList.
import { Component, computed, inject, linkedSignal, signal, type OnInit } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppBadge,
  AppButton,
  AppDialog,
  DataTable,
  DataTableRowActions,
  EmptyState,
  EmptyStateAction,
  EmptyStateIcon,
  FormField,
  TextInput,
} from '@/components/kit'
import * as icons from '@/icons'
import type { DataTableColumn, SortState } from '@/components/kit'
import { ListLoadError } from '@/components/list-load-error'
import { ReferencePicker } from '@/components/reference-picker'
import { TypedDeleteDialog } from '@/components/typed-delete-dialog'
import { groupSource } from '@/components/pickerSources'
import { groups, persons } from '@/api'
import type { Group, GroupMembership, Person } from '@/api'
import { performWrite, presentError, usePersonsList } from '@/composables'
import { maskCivicNo } from '@/utils/format'
import { t } from '@/i18n'

/**
 * The string the user must type to arm the danger confirm.
 *
 * ⚠ DELIBERATELY NOT LOCALISED (product ruling D7), so do not "fix" the untranslated
 * word: it is a fixed TOKEN rather than prose, and keeping it identical in both catalogs
 * means switching language cannot strand a user mid-action with a half-typed keyword that
 * no longer matches. The copy AROUND it is localised as usual, and interpolates this
 * constant (`{keyword}`) so the word exists in exactly one place.
 *
 * A keyword instead of the per-record match the five single-delete screens use: there is
 * no ONE name to type for N records, and typing the first selected person's name would be
 * a gate that misnames what it guards.
 */
const DELETE_KEYWORD = 'delete'

// The person's primary identifier is the EPPN (eduPersonPrincipalName), not an
// email. ONE EPPN per person (product rule), sent as a one-element array — so the
// first entry IS the EPPN; empty when the record has none.
function primaryEppn(person: Person): string {
  return person.eduPersonPrincipalNames?.[0] ?? ''
}

/** `next` keeps every row of `previous`, in order, as the SAME objects: an append. */
function extendsRows(previous: readonly Person[], next: readonly Person[]): boolean {
  return previous.every((row, index) => next[index] === row)
}

@Component({
  selector: 'app-person-list-view',
  imports: [
    AppBadge,
    AppButton,
    AppDialog,
    DataTable,
    DataTableRowActions,
    EmptyState,
    EmptyStateAction,
    EmptyStateIcon,
    FormField,
    TextInput,
    ListLoadError,
    ReferencePicker,
    TypedDeleteDialog,
    LucideDynamicIcon,
  ],
  templateUrl: './person-list-view.html',
  styleUrls: ['../list-view.css', './person-list-view.css'],
})
export class PersonListView implements OnInit {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly DELETE_KEYWORD = DELETE_KEYWORD

  // Vue destructured these; the template reads them as `list.x()`.
  protected readonly list = usePersonsList()

  ngOnInit() {
    void this.list.load()
  }

  // The three identity columns are sortable, both directions, CLIENT-SIDE over the
  // loaded rows (UC-INF-09 / D1 — the composable owns the comparator and the value
  // each column sorts by). `eppn` stays unsorted: the composable's comparator does
  // not cover it.
  // civicNo is ALWAYS masked here (REQ-UX-09) — the full personnummer is never
  // rendered in the list, and the sort orders by the MASKED value for the same
  // reason. The masked value uses tabular figures (numeric flag) for digit
  // alignment (REQ-UX-16).
  protected readonly columns = computed<DataTableColumn<Person>[]>(() => [
    { key: 'givenName', label: t('persons.columns.givenName'), sortable: true },
    { key: 'familyName', label: t('persons.columns.familyName'), sortable: true },
    {
      key: 'civicNo',
      label: t('persons.columns.civicNo'),
      numeric: true,
      sortable: true,
      accessor: (row) => maskCivicNo(row.civicNo?.value, row.securityMarking),
    },
    {
      key: 'eppn',
      label: t('persons.columns.eppn'),
      accessor: (row) => primaryEppn(row),
    },
  ])

  protected readonly rowKey = (row: Person) => row.id

  /*
   * ── Row selection (UC-BULK-03) ─────────────────────────────────────────────────
   *
   * The selected rows, as `rowKey(row)` values — real server person ids, so a key means
   * the same person across loads. Two actions ride on it: the bulk DELETE (UC-BULK-04a)
   * and adding the selection to a group (UC-BULK-04b), both below.
   *
   * SELECTION LIFETIME — the rule: the selection survives a row-set EXTEND (loadMore) and
   * a REORDER (setSort), and is DROPPED whenever the row set is REPLACED (load()).
   *
   * Vue watched `loading` (raised only by `load()`). An Angular effect runs on the next
   * render, by which time a fast `load()` has already lowered the flag again, so the
   * transient `true` would go unseen. The replace is read off the ROWS instead, which
   * holds whatever the timing: `load()` swaps in a fresh array of fresh objects, while
   * `loadMore()` concatenates onto the SAME row objects and a sort never touches `rows`.
   * This also covers the debounced search, whose `load()` this file never calls.
   *
   * ⚠ THE POST-DELETE RELOAD DEPENDS ON THIS and deliberately adds no clear of its own —
   * see `onBulkDeleteConfirm`.
   */
  protected readonly selectedKeys = linkedSignal<Person[], (string | number)[]>({
    source: this.list.rows,
    computation: (rows, previous) =>
      previous && extendsRows(previous.source, rows) ? previous.value : [],
  })
  protected readonly selectedCount = computed(() => this.selectedKeys().length)

  /**
   * Resets THIS view's state. Not a synthetic click on the header box: that one is scoped to
   * the RENDERED rows, so it can leave the array non-empty.
   */
  protected clearSelection() {
    this.selectedKeys.set([])
  }

  /*
   * ── Bulk delete (UC-BULK-04a) ──────────────────────────────────────────────────
   *
   * ONE `DELETE /persons` for the whole selection, DELIBERATELY NOT CHUNKED (unlike the
   * import): one DELETE either 202s for the whole batch or fails having deleted nothing.
   */
  protected readonly deleteOpen = signal(false)
  protected readonly deleting = signal(false)

  /**
   * The selection as RECORDS, resolved out of the loaded rows, so a key with no loaded row
   * cannot reach the wire.
   */
  private readonly selectedPersons = computed(() => {
    const keys = new Set(this.selectedKeys())
    return this.list.visibleRows().filter((row) => keys.has(this.rowKey(row)))
  })

  protected async onBulkDeleteConfirm() {
    // ⚠ SNAPSHOT the records BEFORE the write: the reload below empties the selection, so
    // the count the success copy reports has to come from this array.
    const targets = this.selectedPersons()
    if (targets.length === 0) return
    this.deleting.set(true)

    const ok = await performWrite({
      // ObjectReferences only ({ id }), never the loaded Person (REQ-UX-09).
      action: () => persons.remove(targets.map((target) => ({ id: target.id }))),
      // Counts what was SENT, not `selectedCount` — the reload below empties that.
      successMessage: t('persons.bulk.deleteConfirm.accepted', { count: targets.length }),
    })
    this.deleting.set(false)

    if (ok) {
      this.deleteOpen.set(false)
      // ⚠ RELOAD: this screen does not navigate away, and a 202 says nothing per record, so
      // the reloaded list is the only honest account of what is gone. It also clears the
      // selection FOR FREE (see `selectedKeys`) — no second clear here on purpose.
      await this.list.load()
    }
    // On failure performWrite already surfaced the error toast; the dialog stays open with
    // the typed keyword preserved so the user can retry, and the selection is untouched.
  }

  /*
   * ── Add the selection to a group (UC-BULK-04b) ─────────────────────────────────
   *
   * ⚠ THIS IS NOT A PERSON WRITE AT ALL: ONE `PUT /groups` extending the CHOSEN GROUP's
   * `groupMemberships`, built on a FRESH read immediately before it (never a held record),
   * with the preservation spread, the `meta` rule and the duplicate refusal of
   * GroupDetailView's `writeMembers`. No stale-edit guard: there is no held group to go stale.
   */
  protected readonly addOpen = signal(false)
  protected readonly adding = signal(false)
  /** The picked group's id — the ONLY value a ReferencePicker produces (REQ-VAL-02). */
  protected readonly pickedGroupId = signal('')
  /** Quiet inline notice: everyone selected was already a member, so nothing was sent. */
  protected readonly alreadyMembersNotice = signal('')

  /**
   * The group picker's source, built ONCE — never inline in the template (a new source per
   * render re-triggers the picker's fetches). UNSCOPED on purpose: a selection made here can
   * span organisations.
   */
  protected readonly groupSrc = groupSource()

  // Reopening starts CLEAN: the dialog describes THE CURRENT SELECTION, so a group chosen
  // for a previous one must not ride along already armed. Vue reset in a watcher on the
  // open flag; this button is the only thing that opens the dialog.
  protected openAddToGroup() {
    this.pickedGroupId.set('')
    this.alreadyMembersNotice.set('')
    this.addOpen.set(true)
  }

  protected async onAddToGroupConfirm() {
    // ⚠ SNAPSHOT both inputs before the first `await`: the debounced search can replace the
    // rows (and empty the selection) while the two round-trips below are in flight.
    const targets = this.selectedPersons()
    const groupId = this.pickedGroupId()
    // Unreachable through the UI — the guard that keeps a `PUT` with no members, or with
    // no group, from being one refactor away.
    if (targets.length === 0 || !groupId) return

    this.adding.set(true)
    this.alreadyMembersNotice.set('')

    // ⚠ THE READ IS PART OF THE WRITE: `PUT /groups` replaces the whole record, so the only
    // body that cannot destroy a field is one spread from the group as the server holds it NOW.
    let loadedGroup: Group
    try {
      loadedGroup = await groups.get(groupId)
    } catch (error) {
      // A failed READ is not a failed write: nothing was sent. The dialog stays open with
      // the picked group intact so the user can simply press again.
      presentError(error)
      this.adding.set(false)
      return
    }

    const existing = loadedGroup.groupMemberships ?? []
    // UC-INF-80: `person` is OPTIONAL on a membership; one that names nobody contributes no
    // id, and still round-trips untouched in `existing` below.
    const memberIds = new Set(
      existing.flatMap((membership) => (membership.person ? [membership.person.id] : [])),
    )
    const additions = targets.filter((target) => !memberIds.has(target.id))

    if (additions.length === 0) {
      // DUPLICATE REFUSAL: a no-op with a quiet notice, never a duplicate entry, and no PUT.
      // The group is named from the record we just read.
      this.alreadyMembersNotice.set(
        t('persons.bulk.addToGroup.alreadyMembers', { group: loadedGroup.displayName }),
      )
      this.adding.set(false)
      return
    }

    // PRESERVATION RULE: the COMPLETE loaded group with ONLY `groupMemberships` replaced; kept
    // entries are the ORIGINAL objects, additions bare `{ person: { id } }`. `meta` is sent
    // for conformance (loaded `created`, `modified` stamped now).
    const now = new Date().toISOString()
    const members: GroupMembership[] = [
      ...existing,
      ...additions.map((target) => ({ person: { id: target.id } })),
    ]
    const payload: Group = {
      ...loadedGroup,
      groupMemberships: members,
      meta: { created: loadedGroup.meta?.created ?? now, modified: now },
    }

    // The copy counts what was ACTUALLY ADDED, never the selection.
    const skipped = targets.length - additions.length
    const ok = await performWrite({
      action: () => groups.update([payload]),
      successMessage:
        skipped > 0
          ? t('persons.bulk.addToGroup.addedSomeSkipped', {
              count: additions.length,
              skipped,
              group: loadedGroup.displayName,
            })
          : t('persons.bulk.addToGroup.added', {
              count: additions.length,
              group: loadedGroup.displayName,
            }),
    })
    this.adding.set(false)

    if (ok) this.addOpen.set(false)
    // ⚠ NO RELOAD, and NO clearing of the selection — the opposite of the bulk delete: no
    // Person record changed, so every row on screen is exactly as true as it was.
  }

  /**
   * Names each row's checkbox after its person, so the column does not read out the same
   * three words once per row. The civicNo is not in it (REQ-UX-09).
   */
  protected readonly rowLabel = (row: Person): string =>
    t('persons.bulk.selectPerson', { name: `${row.givenName} ${row.familyName}` })

  protected isProtected(person: Person): boolean {
    return Boolean(person.securityMarking && person.securityMarking !== 'Ingen')
  }

  protected isEnrolled(person: Person): boolean {
    return (person.enrolments?.length ?? 0) > 0
  }

  // No persons exist at all (distinct from a search hiding rows): when true the header's
  // primary is hidden and the EmptyState carries it instead, so exactly one "Ny person" is
  // ever offered (REQ-UX-18) — which is also why both wear the same `create-person` testid.
  // `!failed` is the UC-INF-29 fix: a FAILED load supports no claim either way.
  protected readonly isEmpty = computed(
    () =>
      !this.list.loading() &&
      !this.list.failed() &&
      this.list.totalLoaded() === 0 &&
      !this.list.search().trim(),
  )

  protected onSort(next: SortState) {
    this.list.setSort(next)
  }

  /**
   * Where a row goes, read TWICE: DataTable renders it as a real link in the first cell
   * (UC-INF-46) and the whole-row mouse click below reuses it.
   */
  protected readonly rowTo = (row: Person) => ['/persons', row.id]

  protected onRowClick(row: Person) {
    void this.router.navigate(this.rowTo(row))
  }

  protected goToCreate() {
    void this.router.navigate(['/persons/new'])
  }

  protected goToImport() {
    void this.router.navigate(['/persons/import'])
  }
}

// List state for UC-DUT-01 — duties list, on the shared `useEntityList` core
// (REQ-UX-22: same paging/sort machinery as organisations/persons/groups).
//
// Duties replicate the groups shape — a client-side text filter over the
// ALREADY-LOADED rows (§7.1 has no server text/name filter for /duties either, so
// do NOT invent one) plus ONE real server-side filter — and add the piece no other
// list needs: a `Duty` has no displayName, so every row's `person` and `dutyAt`
// names come from batch lookups (useDutyReferences, the UC-GRP-06 pattern twice).

import { computed, signal } from '@angular/core'
import { i18n } from '@/i18n'
import { duties } from '@/api'
import type { Duty, DutyListParams, DutyRole } from '@/api'
import type { SortState } from '@/components/kit'
import { sortRows, type SortValue } from '@/utils/sort'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'
import { useDutyReferences } from './useDutyReferences'

export function useDutiesList() {
  // The sort collates in the ACTIVE locale (REQ-UX-13).
  const { locale } = i18n

  /** Server-side filter (§7.1): only duties with this dutyRole. '' = all roles. */
  const dutyRoleFilter = signal<string>('')
  /** Client-side filter over loaded rows (honest — no server text filter). */
  const textFilter = signal<string>('')

  const references = useDutyReferences()

  function baseParams(): DutyListParams {
    const params: DutyListParams = { limit: ENTITY_LIST_PAGE_SIZE }
    // §7.1: `dutyRole` on /duties is a SINGLE value — `dutyRole=Lärare`. This is
    // NOT the repeated-array param /groups uses for `groupType`; sending an array
    // here would be a different (invalid) query. Only sent when a role is chosen;
    // "Alla roller" (empty) means no filter.
    if (dutyRoleFilter()) params.dutyRole = dutyRoleFilter() as DutyRole
    return params
  }

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — never the
   * `dutyRole` filter, never a limit. NOTE the 400 is narrower than it looks:
   * `queryParamsValid` rejects a token only alongside the DATE params, so
   * `pageToken` + `dutyRole` answers 200 and looks fine while `parseQueryOptions`
   * silently OVERRIDES the token's own encoded query with it. See useEntityList for
   * the full reasoning (decision C1). Only a first-page fetch (no token) sends the
   * full param set.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return duties.list({ pageToken })
    return duties.list(baseParams())
  }

  const core = useEntityList<Duty>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore } = core

  // --- Per-PAGE reference resolution, without touching the shared core. ---
  // The core is shared by three shipped entities and knows nothing about lookups,
  // so the resolution hangs off the ACTIONS instead: each one awaits the core's own
  // action (rows are applied, prefetch included) and then resolves whatever the
  // loaded rows still need. Two properties fall out of that placement:
  //   - the core's speculative PREFETCH costs no lookups at all — it never touches
  //     `rows`, so a page the user may never open is never looked up;
  //   - `resolve()` asks only about ids it has not asked about before, so "load
  //     more" issues one call per entity type for the NEW page's ids and does not
  //     re-request anything already resolved (see useDutyReferences).
  async function load() {
    await core.load()
    await references.resolve(rows())
  }

  async function loadMore() {
    await core.loadMore()
    await references.resolve(rows())
  }

  /**
   * Client-side sort (UC-INF-09 / D1): records the new key/direction and nothing
   * else — `visibleRows` reorders the loaded rows. Deliberately NOT the core's
   * `setSort`: `sortkey` is unimplemented in the gateway, so that re-query
   * returned the same rows in the same order AND re-ran this screen's two batch
   * lookups. Nothing new is loaded, so no reference resolution is needed either.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  /**
   * DataTable column key → the value that column sorts BY. Lives inside the
   * composable because two of the three columns sort on a LOOKUP-RESOLVED label —
   * the text the row actually SHOWS — rather than on the reference id: sorting
   * people by a UUID the user cannot see would be nonsense.
   *
   * Honest caveat: `personLabel` / `organisationLabel` fall back to the embedded
   * `displayName` and then to the raw id, so a row whose name has NOT resolved
   * (lookup still in flight, failed, or the record is gone) sorts by that
   * fallback — it lands wherever the id sorts, not next to the name it would have
   * had. It never crashes and never sorts as the string "undefined".
   *
   * A duty with no `person` at all (§5 allows it) yields undefined and sorts last
   * with the other blanks (utils/sort) — the '—' the cell shows is a placeholder,
   * not a value to order by. `meta.modified` sorts on the raw ISO-8601 timestamp,
   * which collates chronologically as text where a formatted date would not.
   */
  function sortValue(row: Duty, key: string): SortValue {
    if (key === 'person') return row.person ? references.personLabel(row.person) : undefined
    if (key === 'dutyAt') return references.organisationLabel(row.dutyAt)
    if (key === 'meta.modified') return row.meta?.modified
    return undefined
  }

  /**
   * Rows after the client-side text filter (case-insensitive, loaded rows only).
   * It matches the two lookup-resolved reference labels — the text a row actually
   * SHOWS — so filtering never depends on ids the user cannot see. `dutyRole` is
   * deliberately not matched here: it has its own server-side filter above.
   */
  const filteredRows = computed(() => {
    const q = textFilter().trim().toLowerCase()
    if (!q) return rows()
    return rows().filter((duty) => {
      const person = duty.person ? references.personLabel(duty.person) : ''
      const organisation = references.organisationLabel(duty.dutyAt)
      return `${person} ${organisation}`.toLowerCase().includes(q)
    })
  })

  /**
   * What the table renders: the text filter first, then the client-side sort
   * (UC-INF-09 / D1). Both passes see only the rows loaded so far, which is why
   * the view states that scope while more pages remain.
   */
  const visibleRows = computed(() => sortRows(filteredRows(), sort(), sortValue, locale()))

  /** Apply the server-side dutyRole filter (§7.1); resets paging. */
  async function applyDutyRole(value: string) {
    dutyRoleFilter.set(value)
    await load()
  }

  /** Clear all filters (server dutyRole + client text) and reload. */
  async function clearFilters() {
    textFilter.set('')
    if (dutyRoleFilter()) {
      dutyRoleFilter.set('')
      await load()
    }
  }

  const hasActiveFilter = computed(() => Boolean(dutyRoleFilter()) || Boolean(textFilter().trim()))

  return {
    // state
    rows,
    visibleRows,
    loading,
    loadingMore,
    // UC-INF-29: the initial load failed, so the view must render its ERROR state and
    // NOT its empty state. Forwarded verbatim from the core, which owns the semantics.
    failed,
    sort,
    dutyRoleFilter,
    textFilter,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    applyDutyRole,
    clearFilters,
    // reference labels (flattened so the view keeps auto-unwrapped refs)
    referencesFailed: references.failed,
    personLabel: references.personLabel,
    organisationLabel: references.organisationLabel,
    isPersonMissing: references.isPersonMissing,
    isOrganisationMissing: references.isOrganisationMissing,
    // Pending predicates: the cells need them so an in-flight lookup shows a quiet
    // placeholder instead of the raw UUID the label precedence would otherwise fall
    // back to. Both are false once nothing is in flight, and false for a reference
    // that already carries an embedded name, so no resolved cell can flicker.
    isPersonNamePending: references.isPersonNamePending,
    isOrganisationNamePending: references.isOrganisationNamePending,
  }
}

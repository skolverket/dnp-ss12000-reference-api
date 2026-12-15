// List state for UC-GRP-01 — groups list, on the shared `useEntityList` core
// (REQ-UX-22: same paging/sort machinery as organisations/persons).
//
// Groups replicate the organisation shape (a client-side text filter AND a
// client-side sort over the ALREADY-LOADED rows — §7.1 has no server name filter,
// so do NOT invent one, and `sortkey` is inert server-side per UC-INF-09 / D1)
// and ADD one real server-side filter: `groupType` (§7.1), sent as the repeated
// ARRAY param `groupType=[value]`. Changing it re-queries from the first page.

import { computed, signal } from '@angular/core'
import { i18n } from '@/i18n'
import { groups } from '@/api'
import type { Group, GroupListParams, GroupType } from '@/api'
import type { SortState } from '@/components/kit'
import { sortRows, type SortValue } from '@/utils/sort'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'

// DataTable column key → the value that column sorts BY (UC-INF-09; the sort is
// client-side per decision D1 because `sortkey` is inert server-side). Same two
// columns as organisations, and the same treatment: `meta.modified` sorts on the
// raw ISO-8601 timestamp, which collates chronologically as text where a
// formatted date would not. A row with no `meta` yields undefined and sorts last.
function sortValue(row: Group, key: string): SortValue {
  if (key === 'displayName') return row.displayName
  if (key === 'meta.modified') return row.meta?.modified
  return undefined
}

export function useGroupsList() {
  // The sort collates in the ACTIVE locale (REQ-UX-13).
  const { locale } = i18n

  /** Server-side filter (§7.1): only groups of this groupType. '' = all types. */
  const groupTypeFilter = signal<string>('')
  /** Client-side filter over loaded rows (honest — no server name filter). */
  const textFilter = signal<string>('')

  function baseParams(): GroupListParams {
    const params: GroupListParams = { limit: ENTITY_LIST_PAGE_SIZE }
    // §7.1 repeated-array param: groupType=[value]. Only sent when a type is
    // chosen; "Alla grupptyper" (empty) means no filter.
    if (groupTypeFilter()) params.groupType = [groupTypeFilter() as GroupType]
    return params
  }

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — never the
   * `groupType` array, never a limit. NOTE the 400 is narrower than it looks:
   * `queryParamsValid` rejects a token only alongside the DATE params, so
   * `pageToken` + `groupType` answers 200 and looks fine while `parseQueryOptions`
   * silently OVERRIDES the token's own encoded query with it. See useEntityList for
   * the full reasoning (decision C1). Only a first-page fetch (no token) sends the
   * full param set.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return groups.list({ pageToken })
    return groups.list(baseParams())
  }

  const core = useEntityList<Group>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore, load, loadMore } = core

  /** Rows after the client-side text filter (case-insensitive, loaded rows only). */
  const filteredRows = computed(() => {
    const q = textFilter().trim().toLowerCase()
    if (!q) return rows()
    return rows().filter((g) => g.displayName.toLowerCase().includes(q))
  })

  /**
   * What the table renders: the text filter first, then the client-side sort
   * (UC-INF-09 / D1). Both passes see only the rows loaded so far, which is why
   * the view states that scope while more pages remain.
   */
  const visibleRows = computed(() => sortRows(filteredRows(), sort(), sortValue, locale()))

  /**
   * Client-side sort (UC-INF-09 / D1): records the new key/direction and nothing
   * else — `visibleRows` reorders the loaded rows. Deliberately NOT the core's
   * `setSort`, which re-queries from page 1: `sortkey` is unimplemented in the
   * gateway, so that round trip returned the same rows in the same order.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  /** Apply the server-side groupType filter (§7.1); resets paging. */
  async function applyGroupType(value: string) {
    groupTypeFilter.set(value)
    await load()
  }

  /** Clear all filters (server groupType + client text) and reload. */
  async function clearFilters() {
    textFilter.set('')
    if (groupTypeFilter()) {
      groupTypeFilter.set('')
      await load()
    }
  }

  const hasActiveFilter = computed(() => Boolean(groupTypeFilter()) || Boolean(textFilter().trim()))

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
    groupTypeFilter,
    textFilter,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    applyGroupType,
    clearFilters,
  }
}

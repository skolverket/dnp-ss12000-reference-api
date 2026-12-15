// List state for UC-PER-01 — persons search & list, on the shared
// `useEntityList` core (REQ-UX-22: same paging/sort machinery as organisations).
//
// Persons differ from organisations in ONE way: they have a real server-side
// search (§7.1 `nameContains` / `civicNo` / `eduPersonPrincipalName`), so the
// scoped search box maps to those params (see personSearch.ts) rather than a
// client-side filter. The search is:
//   - debounced ~250 ms (REQ-UX-05) — a motion-independent constant,
//   - guarded by a monotonic request-id so a slow, stale response is DISCARDED
//     (REQ-UX-05 cancellation semantics — achieved without changing the API
//     client, by dropping the result in the core's `isCurrent` guard),
//   - paging-resetting: a new search re-queries from the first page; clearing the
//     input restores the unfiltered list.

import { DestroyRef, computed, inject, signal } from '@angular/core'
import { i18n } from '@/i18n'
import { persons } from '@/api'
import type { Person, PersonListParams } from '@/api'
import type { SortState } from '@/components/kit'
import { maskCivicNo } from '@/utils/format'
import { sortRows, type SortValue } from '@/utils/sort'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'
import { personSearchParams } from './personSearch'

// Search debounce (REQ-UX-05). A fixed constant, deliberately independent of the
// motion tokens (those govern animation, not request cadence).
export const PERSON_SEARCH_DEBOUNCE_MS = 250

// `maskCivicNo(undefined, …)` IS the "nothing to show" placeholder, so this asks
// format.ts what it looks like rather than re-hardcoding the bullets here.
const CIVIC_NO_NO_VALUE = maskCivicNo(undefined, undefined)

// DataTable column key → the value that column sorts BY (UC-INF-09; the sort is
// client-side per decision D1 because `sortkey` is inert server-side).
function sortValue(row: Person, key: string): SortValue {
  switch (key) {
    case 'familyName':
      return row.familyName
    case 'givenName':
      return row.givenName
    case 'civicNo': {
      // Sorts on the MASKED string the cell shows, NEVER the raw personnummer:
      // the order has to be verifiable from what is on screen, and ordering by
      // digits that are masked away would leak them through row position
      // (REQ-UX-09). A fully-masked cell — a protected identity, or a missing /
      // malformed value — carries no orderable information at all, so it counts
      // as absent and sorts last with the other blanks (utils/sort).
      const masked = maskCivicNo(row.civicNo?.value, row.securityMarking)
      return masked === CIVIC_NO_NO_VALUE ? undefined : masked
    }
    default:
      return undefined
  }
}

/** Needs an injection context (it cleans up on destroy): call from a field initializer. */
export function usePersonsList() {
  // The sort collates in the ACTIVE locale (REQ-UX-13).
  const { locale } = i18n

  /** The scoped search query (maps to ONE §7.1 param — personSearch.ts). */
  const search = signal<string>('')

  // Monotonic request-id for the stale-response guard (REQ-UX-05). Incremented
  // per first-page load; the core discards any response whose id is not current.
  let requestSeq = 0
  let currentRequestId = 0
  function nextRequestId() {
    currentRequestId = ++requestSeq
    return currentRequestId
  }
  function isCurrent(id: number) {
    return id === currentRequestId
  }

  function baseParams(): PersonListParams {
    return {
      limit: ENTITY_LIST_PAGE_SIZE,
      ...personSearchParams(search()),
    }
  }

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — never the
   * search param, never a limit. NOTE the 400 is narrower than it looks:
   * `queryParamsValid` rejects a token only alongside the DATE params, so
   * `pageToken` + `nameContains` answers 200 and looks fine while
   * `parseQueryOptions` silently OVERRIDES the token's own encoded query with it.
   * See useEntityList for the full reasoning (decision C1). Only a first-page fetch
   * (no token) sends the full param set.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return persons.list({ pageToken })
    return persons.list(baseParams())
  }

  const core = useEntityList<Person>(fetchPage, { isCurrent, nextRequestId })
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore, load, loadMore } = core

  /**
   * What the table renders: the loaded rows in the active client-side sort order
   * (UC-INF-09 / D1). Persons have no client-side text filter to compose with —
   * their search is a REAL server-side param — so the sort is the only
   * client-side pass, and it too sees only the rows loaded so far (the view says
   * so while more pages remain).
   */
  const visibleRows = computed(() => sortRows(rows(), sort(), sortValue, locale()))

  /**
   * Client-side sort (UC-INF-09 / D1): records the new key/direction and nothing
   * else — `visibleRows` reorders the loaded rows. Deliberately NOT the core's
   * `setSort`, which re-queries from page 1: `sortkey` is unimplemented in the
   * gateway, so that round trip returned the same rows in the same order.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  // Debounced search (REQ-UX-05): re-query from the first page after the input
  // settles. Uses setTimeout so tests can drive it with fake timers.
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  // A search still pending when the view goes away must not query for a dead view.
  inject(DestroyRef).onDestroy(() => clearTimeout(debounceTimer))
  function onSearch(value: string) {
    search.set(value)
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      load()
    }, PERSON_SEARCH_DEBOUNCE_MS)
  }

  const hasActiveFilter = computed(() => Boolean(search().trim()))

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
    search,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    onSearch,
  }
}

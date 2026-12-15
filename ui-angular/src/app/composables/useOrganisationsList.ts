// List state for UC-ORG-01 — the CANONICAL entity-list composable pattern
// (REQ-UX-22: persons/groups/duties/activities replicate this shape).
//
// Owns one screen's list state on top of the shared `useEntityList` core
// (cursor paging with prefetch). This composable adds the organisation-specific
// pieces: the one server-side filter organisations expose
// (`meta.modified.after`, §7.1), a client-side text filter over the
// ALREADY-LOADED rows (organisations have no server name filter in §7.1 — do NOT
// invent one), and the client-side SORT over those same rows (UC-INF-09 /
// decision D1: `sortkey` is inert server-side, so a header click must reorder
// what is loaded instead of paying a round trip). No Pinia: cross-screen caching
// arrives with the dashboard task.

import { computed, signal } from '@angular/core'
import { i18n } from '@/i18n'
import { organisations } from '@/api'
import type { Organisation, OrganisationListParams } from '@/api'
import type { SortState } from '@/components/kit'
import { startOfDayOffsetDateTime } from '@/utils/queryDate'
import { sortRows, type SortValue } from '@/utils/sort'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'

// DataTable column key → the value that column sorts BY (UC-INF-09). Both
// sortable columns sort on the text their cell shows, with one deliberate
// exception: `meta.modified` sorts on the raw ISO-8601 timestamp rather than the
// formatted date, because ISO-8601 UTC strings collate chronologically as text
// while a formatted date does not (a `dd/mm/yyyy` locale would order by
// day-of-month). A row with no `meta` yields undefined and sorts last — see
// utils/sort for the blanks-last rule.
//
// That rule is ALSO why `displayName` needs no fallback here even though it is optional in
// src/main/resources/schema/organisation.schema.json: `SortValue` in src/utils/sort.ts
// already admits `undefined`, so a nameless row sorts last by the same path a metaless row
// does — no `?? ''` required, and none wanted (it would be vacuous noise here while every
// OTHER site in this fix genuinely needs one).
//
// Measured, not assumed: adding `?? ''` here would NOT change the order. `normalise` in
// src/utils/sort.ts folds a whitespace-only string into the very same `null` blank marker it
// folds `undefined` into, so both spellings park a nameless row last in both directions. The
// blanks-last test in tests/OrganisationListView.spec.ts therefore pins the ORDER a user
// sees, not the choice between these two spellings — a mutation swapping them survives it.
function sortValue(row: Organisation, key: string): SortValue {
  if (key === 'displayName') return row.displayName
  if (key === 'meta.modified') return row.meta?.modified
  return undefined
}

export function useOrganisationsList() {
  // The sort collates in the ACTIVE locale (REQ-UX-13). Dates do NOT follow it —
  // `formatDateTime` is fixed to `YYYY-MM-DD HH:mm` in every locale.
  const { locale } = i18n

  /**
   * Server-side filter (§7.1): only organisations rows modified after this. Held as the
   * picker's `YYYY-MM-DD` — see `baseParams` for why that is NOT what goes on the wire.
   */
  const modifiedAfter = signal<string>('')
  /** Client-side filter over loaded rows (honest — no server name filter). */
  const textFilter = signal<string>('')

  function baseParams(): OrganisationListParams {
    const params: OrganisationListParams = { limit: ENTITY_LIST_PAGE_SIZE }
    // BUG FIX (found while implementing UC-MON-03): this used to pass the picker's raw
    // `YYYY-MM-DD` straight through, which 400s on EVERY use.
    // `RequestHelper.parseQueryOptions` runs `OffsetDateTime.parse(value)` on
    // `meta.modified.after` — the same case group as /deletedEntities' `after` — and
    // `OffsetDateTime.parse` rejects a bare date: it needs a time and an offset. The
    // conversion is shared in utils/queryDate so both call sites cannot drift.
    if (modifiedAfter()) {
      params['meta.modified.after'] = startOfDayOffsetDateTime(modifiedAfter())
    }
    return params
  }

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }`: the gateway
   * REJECTS (400) any request combining `pageToken` with the `meta.*` date filters
   * (RequestHelper.queryParamsValid), and the token already ENCODES the original
   * query — filters and limit — server-side (RequestHelper.parseQueryOptions
   * decodes it and restores the original request as the base, then merges any
   * further param OVER it: see useEntityList / decision C1 for why that silent
   * override, not the 400, is the reason the rule holds). Only a first-page fetch
   * (no token) sends the full param set.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return organisations.list({ pageToken })
    return organisations.list(baseParams())
  }

  const core = useEntityList<Organisation>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore, load, loadMore } = core

  /**
   * Rows after the client-side text filter (case-insensitive, loaded rows only).
   *
   * ⚠ THE `?? ''` IS LOAD-BEARING, and its absence was WORSE THAN A CRASH SCREEN.
   * `displayName` is optional in src/main/resources/schema/organisation.schema.json, so a
   * row can arrive with no name; `o.displayName.toLowerCase()` then threw inside this
   * computed. Because the throw aborts the computed mid-render rather than the page, the
   * table kept showing its LAST GOOD value — every row, unfiltered — so typing in the search
   * box silently did nothing, with no error state and no empty state to warn the user.
   * Measured against a live gateway before the fix: two rows loaded, query "Lindgren",
   * still two rows rendered.
   *
   * A nameless row therefore never matches a NAME query (it has no name to match) but is
   * still reachable by `schoolUnitCode`, which the schema does require.
   */
  const filteredRows = computed(() => {
    const q = textFilter().trim().toLowerCase()
    if (!q) return rows()
    return rows().filter(
      (o) =>
        (o.displayName ?? '').toLowerCase().includes(q) ||
        o.schoolUnitCode.toLowerCase().includes(q),
    )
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

  /** Apply the server-side date filter (§7.1); resets paging. */
  async function applyModifiedAfter(value: string) {
    modifiedAfter.set(value)
    await load()
  }

  /** Clear all filters (both server date and client text) and reload. */
  async function clearFilters() {
    textFilter.set('')
    if (modifiedAfter()) {
      modifiedAfter.set('')
      await load()
    }
  }

  const hasActiveFilter = computed(() => Boolean(modifiedAfter()) || Boolean(textFilter().trim()))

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
    modifiedAfter,
    textFilter,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    applyModifiedAfter,
    clearFilters,
  }
}

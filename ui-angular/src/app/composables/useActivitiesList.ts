// List state for UC-ACT-01 — activities list, on the shared `useEntityList` core
// (REQ-UX-22: same paging/sort machinery as organisations/persons/groups/duties).
//
// Activities replicate the groups/duties shape — a client-side text filter over the
// ALREADY-LOADED rows plus ONE real server-side filter — and differ from duties in
// the one way that matters for cost: an `Activity` HAS a `displayName`, so a row's
// own identity needs no lookup at all. The only reference the LIST resolves is
// `organisation` (one call per page); `groups` and `teachers` are shown as COUNTS
// and their names are resolved on the detail page, where the acceptance criterion
// actually asks for them (see useActivityReferences / ActivityListView).

import { computed, signal } from '@angular/core'
import { i18n as appI18n, t, te } from '@/i18n'
import { activities } from '@/api'
import type { Activity, ActivityListParams } from '@/api'
import type { SortState } from '@/components/kit'
import { sortRows, type SortValue } from '@/utils/sort'
import { enumLabel } from '@/utils/enumLabel'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'
import { useActivityReferences } from './useActivityReferences'

export function useActivitiesList() {
  // The composer localises the activityType label the sort orders by; the sort collates
  // in the ACTIVE locale (REQ-UX-13). Passed whole to `enumLabel`, which needs `te()` as
  // well as `t()` — see utils/enumLabel.ts (UC-INF-45). That is now this composable's
  // ONLY translation, so `t` is no longer destructured out.
  const i18n = { t, te }
  const { locale } = appI18n

  /** Server-side filter (§7.1): only activities at this organisation. '' = all. */
  const organisationFilter = signal<string>('')
  /** Client-side filter over loaded rows (honest — no server text filter). */
  const textFilter = signal<string>('')

  const references = useActivityReferences()

  function baseParams(): ActivityListParams {
    const params: ActivityListParams = { limit: ENTITY_LIST_PAGE_SIZE }
    // §7.1: `organisation` on /activities is a SINGLE value — `organisation=<id>`.
    // This is NOT the repeated-array param /groups uses for its `organisation`
    // filter; sending an array here would be a different (invalid) query. Only sent
    // when an organisation is chosen.
    if (organisationFilter()) params.organisation = organisationFilter()
    return params
  }

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — never the
   * `organisation` filter, never a limit. NOTE the 400 is narrower than it looks:
   * `queryParamsValid` rejects a token only alongside the DATE params, so
   * `pageToken` + `organisation` answers 200 and looks fine while
   * `parseQueryOptions` silently OVERRIDES the token's own encoded query with it.
   * See useEntityList for the full reasoning (decision C1). Only a first-page fetch
   * (no token) sends the full param set.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return activities.list({ pageToken })
    return activities.list(baseParams())
  }

  const core = useEntityList<Activity>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore } = core

  // --- Per-PAGE organisation resolution, without touching the shared core. ---
  // The core is shared by four shipped entities and knows nothing about lookups, so
  // the resolution hangs off the ACTIONS instead: each one awaits the core's own
  // action (rows are applied, prefetch included) and then resolves whatever the
  // loaded rows still need. Two properties fall out of that placement:
  //   - the core's speculative PREFETCH costs no lookups at all — it never touches
  //     `rows`, so a page the user may never open is never looked up;
  //   - the pass asks only about ids it has not asked about before, so "load more"
  //     issues ONE call for the NEW page's organisation ids and re-requests nothing
  //     (see useActivityReferences).
  async function load() {
    await core.load()
    await references.resolveOrganisations(rows())
  }

  async function loadMore() {
    await core.loadMore()
    await references.resolveOrganisations(rows())
  }

  /**
   * Client-side sort (UC-INF-09 / D1): records the new key/direction and nothing
   * else — `visibleRows` reorders the loaded rows. Deliberately NOT the core's
   * `setSort`: `sortkey` is unimplemented in the gateway, so that re-query
   * returned the same rows in the same order AND re-ran this screen's organisation
   * lookup. Nothing new is loaded, so no reference resolution is needed either.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  /**
   * DataTable column key → the value that column sorts BY. Lives inside the
   * composable because two of the four columns need more than the raw row: the
   * organisation column sorts on the LOOKUP-RESOLVED label (the text the row
   * actually SHOWS — sorting by a UUID the user cannot see would be nonsense), and
   * `activityType` sorts on its localised label, which is what the user reads.
   *
   * Honest caveat: `organisationLabel` falls back to the embedded `displayName`
   * and then to the raw id, so a row whose name has NOT resolved (lookup in
   * flight, failed, or the record is gone) sorts by that fallback — it lands
   * wherever the id sorts, not next to the name it would have had. It never
   * crashes and never sorts as the string "undefined".
   *
   * `activityType` is OPTIONAL (§5): absent yields undefined and sorts last with
   * the other blanks (utils/sort) — the '—' the cell shows is a placeholder, not a
   * value to order by. `meta.modified` sorts on the raw ISO-8601 timestamp, which
   * collates chronologically as text where a formatted date would not.
   */
  function sortValue(row: Activity, key: string): SortValue {
    if (key === 'displayName') return row.displayName
    if (key === 'activityType') {
      // The sort has to order by the SAME string the cell shows, so an unknown wire
      // value sorts by the raw value the cell falls back to (UC-INF-45), never by a
      // dotted key path that would bunch every unknown value under 'a'.
      return row.activityType
        ? enumLabel(i18n, 'activities.activityType', row.activityType)
        : undefined
    }
    if (key === 'schoolUnit') return references.organisationLabel(row.organisation)
    if (key === 'meta.modified') return row.meta?.modified
    return undefined
  }

  /**
   * Rows after the client-side text filter (case-insensitive, loaded rows only).
   * HONEST: §7.1 declares no text/name filter for /activities (its filters are
   * group, member, teacher, organisation and the date ranges), so this narrows what
   * is already loaded rather than inventing a param. It matches the activity's own
   * `displayName` plus the lookup-resolved organisation label — the two text values
   * a row actually SHOWS. `activityType` is not matched: it is an enum better served
   * by a filter of its own, and /activities has none for it.
   */
  const filteredRows = computed(() => {
    const q = textFilter().trim().toLowerCase()
    if (!q) return rows()
    return rows().filter((activity) => {
      const organisation = references.organisationLabel(activity.organisation)
      return `${activity.displayName} ${organisation}`.toLowerCase().includes(q)
    })
  })

  /**
   * What the table renders: the text filter first, then the client-side sort
   * (UC-INF-09 / D1). Both passes see only the rows loaded so far, which is why
   * the view states that scope while more pages remain.
   */
  const visibleRows = computed(() => sortRows(filteredRows(), sort(), sortValue, locale()))

  /** Apply the server-side organisation filter (§7.1); resets paging. */
  async function applyOrganisation(value: string) {
    organisationFilter.set(value)
    await load()
  }

  /** Clear all filters (server organisation + client text) and reload. */
  async function clearFilters() {
    textFilter.set('')
    if (organisationFilter()) {
      organisationFilter.set('')
      await load()
    }
  }

  const hasActiveFilter = computed(
    () => Boolean(organisationFilter()) || Boolean(textFilter().trim()),
  )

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
    organisationFilter,
    textFilter,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    applyOrganisation,
    clearFilters,
    // reference labels (flattened so the view keeps auto-unwrapped refs)
    referencesFailed: references.failed,
    organisationLabel: references.organisationLabel,
    isOrganisationMissing: references.isOrganisationMissing,
    // Pending predicate: the organisation cell needs it so an in-flight lookup shows
    // a quiet placeholder instead of the raw UUID the label precedence would
    // otherwise fall back to. False once nothing is in flight, and false for a
    // reference that already carries an embedded name, so no resolved cell flickers.
    isOrganisationNamePending: references.isOrganisationNamePending,
  }
}

// List state for UC-MON-02 — synchronization statistics, on the shared
// `useEntityList` core (REQ-UX-22: the same cursor/prefetch/load-more machinery as
// the five entity lists and the log list).
//
// `statistics.list` already exposes the wire envelope as the uniform `{ data, pageToken }`
// the core expects, so it drops straight in; see api/monitoring.ts. NOTHING here re-binds
// the envelope.
//
// ⚠ CORRECTED BY UC-INF-30. This comment used to state, as fact, that the /statistics
// response array is keyed `logs` — "a spec copy-paste artifact". It is not: the gateway
// puts `statistics` (StatisticsHandler.java line 35, and it never put anything else), and
// the key `logs` was verified ABSENT at runtime on 2026-08-13. The old binding therefore
// read nothing from a 200: one statistics row existed and this screen said "Ingen
// statistik ännu" with no toast at all. `logs` is what openapi.yml and ui-use-cases.md §5
// declare, and it survives only as a fallback in api/monitoring.ts — read that file's
// header before touching either key. /log is a DIFFERENT case: its `logs` is real.
//
// What makes a statistics page different from a log page — and from an entity page:
//
//   1. /statistics accepts ONLY `limit` and `pageToken` (`PagingParams`). No
//      filters, no date range, no `sortkey` — REQ-API-00: do not invent a param the
//      endpoint does not declare. So the ONE narrowing operation this screen offers
//      (the sort) is CLIENT-SIDE over the rows already loaded, and the view states
//      that scope while pages remain (the UC-INF-09 / D1 mitigation).
//   2. A `StatisticsEntry` is not an entity: it has NO id — the same problem
//      UC-MON-01 hit. See `keyedRows` for what the rows are keyed on instead.
//   3. `resourceType` and the three counts are REQUIRED; `timeOfOccurance` is
//      OPTIONAL. That optionality is what shapes the chart aggregation below: an
//      entry with no timestamp still has real counts, so it is summed like any
//      other and only the stated TIME SPAN excludes it (see `untimedCount`).

import { computed } from '@angular/core'
import { i18n as appI18n, t, te } from '@/i18n'
import { statistics } from '@/api'
import type { StatisticsEntry } from '@/api'
import type { SortState } from '@/components/kit'
import { sortRows, type SortValue } from '@/utils/sort'
import { keyByLoadOrder, type KeyedRow } from '@/utils/rowKey'
import { enumLabel } from '@/utils/enumLabel'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'

/**
 * The three count fields, in the order the table columns and the chart bars read
 * them. Declared once so the columns, the bars and the i18n label lookup cannot
 * drift apart; the KEYS are the exact contract field names.
 */
export const STATISTICS_COUNT_KEYS = ['newCount', 'updatedCount', 'deletedCount'] as const

export type StatisticsCountKey = (typeof STATISTICS_COUNT_KEYS)[number]

/**
 * One loaded statistics entry plus the key the table renders it under: the shared
 * `KeyedRow` shape (utils/rowKey.ts), kept under this local NAME because that is what
 * StatisticsListView and the spec import. `LogRow` in useLogList is the same shape
 * over the other id-less payload.
 *
 * utils/rowKey.ts holds the whole argument — why a StatisticsEntry cannot supply its
 * own key, and why the key is carried ALONGSIDE the record rather than written onto it.
 */
export type StatisticsRow = KeyedRow<StatisticsEntry>

/** One bar: a count kind and its total across the loaded entries. */
export interface StatisticsChartBar {
  key: StatisticsCountKey
  value: number
}

/**
 * One bar GROUP: a resourceType, its localised label and its three bars.
 *
 * `resourceType` is a plain `string`, not the closed `EndPoint` union (UC-INF-61): it is
 * copied straight off the WIRE, and src/main/resources/schema/statistics.schema.json declares
 * `resourceType` as `"type": "string"` with NO `enum`. `label` is already the honest
 * rendering of that (`enumLabel` falls back to the raw value), so a group whose type the
 * catalogs do not list charts correctly — it is the TYPE that used to disagree.
 */
export interface StatisticsChartGroup {
  resourceType: string
  label: string
  bars: StatisticsChartBar[]
}

/** The inclusive instant range the loaded entries cover (raw ISO, formatted by the view). */
export interface StatisticsTimeSpan {
  from: string
  to: string
}

/** Milliseconds for an ISO instant, or null when absent/unparseable. */
function instantOf(iso: string | undefined): number | null {
  if (!iso) return null
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? null : ms
}

export function useStatisticsList() {
  // The composer localises the resourceType label the sort orders by AND the chart groups
  // are labelled/ordered by; both collate in the ACTIVE locale (REQ-UX-13). Passed whole
  // to `enumLabel`, which needs `te()` as well as `t()` — see utils/enumLabel.ts
  // (UC-INF-45). Those are now this composable's ONLY translations, so `t` is no longer
  // destructured out.
  const i18n = { t, te }
  const { locale } = appI18n

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — not even a
   * `limit`. /statistics has no filters to leak, so the mistake the entity lists
   * guard against cannot happen in the same shape here, but the rule and its reason
   * are identical (decision C1, spelled out in useEntityList): `parseQueryOptions`
   * decodes the token as the BASE query and merges the remaining params OVER it, so
   * a `limit` sent with a token silently overrides the page size the token itself
   * encodes rather than erroring. Only a first-page fetch (no token) sends `limit`.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return statistics.list({ pageToken })
    return statistics.list({ limit: ENTITY_LIST_PAGE_SIZE })
  }

  const core = useEntityList<StatisticsEntry>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore, load, loadMore } = core

  /**
   * The loaded rows, each paired with its render key — the shared `keyByLoadOrder`
   * (utils/rowKey.ts), which is where the reasoning lives: a StatisticsEntry has no id,
   * and nothing on the record is unique either (two syncs of the same resourceType can
   * report the same three counts at the same instant), so a content-derived key would
   * collapse a REAL pair of rows into one and hide half the data. UC-INF-16 extracted
   * this from the copy useLogList used to carry; the comment that used to sit here
   * called that duplication deliberate, and it no longer applies.
   *
   * The two things that make the helper's key correct are BOTH properties of this call
   * site, and neither is checkable from inside the helper:
   *   - `rows` is the core's APPEND-ONLY array (`rows.concat(page)`), so a row's key
   *     survives every later page;
   *   - this runs BEFORE the sort below. An index into the SORTED projection is a
   *     screen POSITION, so it would be handed to a different record every time the
   *     sort changed.
   */
  const keyedRows = computed<StatisticsRow[]>(() => keyByLoadOrder(rows()))

  /**
   * Client-side sort (UC-INF-09 / D1): records the key/direction and nothing else —
   * `visibleRows` reorders the loaded rows. There is no server alternative to weigh
   * here at all: /statistics takes no `sortkey`, so a re-query would return the same
   * rows in the same order behind a direction arrow that was lying.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  /**
   * Column key → the value that column sorts BY.
   *
   * `resourceType` sorts on its localised LABEL, i.e. the text the row actually
   * shows (the activityType / dutyRole / UC-MON-01 precedent), and `timeOfOccurance`
   * on the raw ISO-8601 string, which collates chronologically as text where a
   * formatted date would not. `timeOfOccurance` is optional, so absent yields
   * undefined and the row sorts last with the other blanks in BOTH directions
   * (utils/sort rule 2) — the em dash the cell shows is a placeholder, not a value
   * to order by, and it never sorts as the string "undefined".
   *
   * The three COUNT columns sort as NUMBERS, and they are handed over as numbers —
   * `StatisticsEntry.newCount` and its two siblings are plain `number` (src/api/types.ts
   * lines 242-244) over a wire that really sends integers (`type: integer` for all three
   * in src/main/resources/openapi/ingest/openapi/openapi.yml, corroborated for these BODY
   * fields by the file that actually governs them —
   * src/main/resources/schema/statistics.schema.json, the schema the gateway validates
   * writes against (header of src/api/params.ts), which declares all three as
   * `type: integer` too — and `private Integer newCount` in
   * services/statistics/model/StatisticsEntry.java line 27), so there is nothing here to
   * parse or coerce and no reason to.
   *
   * Passing the raw number is what earns the sort: `utils/sort` compares two numbers by
   * MAGNITUDE (rule 4, added by UC-INF-15), which is the branch this comment used to say
   * the file lacked. Both workarounds that predate it stay rejected — zero-padding into
   * sortable strings breaks silently above the pad width, and plain text collation orders
   * 9 after 10 — and neither is needed now. A `0`, which is the COMMON reading of a count
   * column, therefore sorts as the smallest NUMBER rather than falling into rule 2's
   * blanks: rule 4 is explicit that `0` is a value, and folding it into rule 2 would rank
   * a real zero below a row that reported no count at all, in both directions.
   *
   * The lookup goes through STATISTICS_COUNT_KEYS rather than through three `===`
   * branches so the sortable set cannot drift from the set the columns and the chart
   * bars read — and so `key`, a plain `string` from the DataTable contract, is narrowed
   * to a real field name instead of being cast to one.
   */
  function sortValue(row: StatisticsRow, key: string): SortValue {
    // Via `enumLabel` so the sort orders by the SAME string the cell shows, including
    // for a resourceType the catalogs do not list (UC-INF-45).
    if (key === 'resourceType') return enumLabel(i18n, 'enums.resourceType', row.entry.resourceType)
    const countKey = STATISTICS_COUNT_KEYS.find((candidate) => candidate === key)
    if (countKey) return row.entry[countKey]
    // The misspelling is the CONTRACT's: `timeOfOccurance` is what
    // src/main/resources/openapi/ingest/openapi/openapi.yml and
    // openapi_ss12000_version2_1_0.yaml both declare, so it is the key the wire actually
    // carries. Not "the schema the gateway validates against" — the JSON schemas omit this
    // server-stamped field; the full note is at `sortValue` in composables/useLogList.ts.
    // Do not "correct" it here or in the type.
    if (key === 'timeOfOccurance') return row.entry.timeOfOccurance
    return undefined
  }

  /** What the table renders: the loaded rows under the client-side sort. */
  const visibleRows = computed(() => sortRows(keyedRows(), sort(), sortValue, locale()))

  /**
   * The chart's data: the three counts TOTALLED per resourceType over every loaded
   * entry.
   *
   * Aggregated off `rows` rather than off `visibleRows` on purpose. The chart is an
   * AGGREGATE, not a projection of the table, so a header click must not silently
   * redraw it; and the group order below is the label collation, which is stable
   * whatever the table is sorted by.
   *
   * Entries WITHOUT a `timeOfOccurance` are summed here like any other (design
   * decision (a)): the axis of this chart is resourceType, not time, so an absent
   * timestamp costs the entry nothing — its counts are real and dropping them would
   * make the totals disagree with the table for no reason. What the missing
   * timestamp does cost is membership of the stated `timeSpan`, which is why
   * `untimedCount` exists and the view prints it.
   *
   * The counts are read as the REQUIRED numbers the contract declares (no defensive
   * coercion), the same trust useLogList places in `message` / `severityLevel`.
   */
  const chartGroups = computed<StatisticsChartGroup[]>(() => {
    // Keyed by `string`, not by `EndPoint` (UC-INF-61). The key is a WIRE value and
    // statistics.schema.json puts no `enum` on `resourceType`, so a `Map<EndPoint, …>` was
    // claiming a bounded key space the contract does not promise. Nothing about the
    // aggregation changes: an unlisted type simply gets its own bucket and its own bar group,
    // which is what a chart summing "per resourceType" should do with a type it has not seen.
    const totals = new Map<string, Record<StatisticsCountKey, number>>()
    for (const entry of rows()) {
      const bucket = totals.get(entry.resourceType) ?? {
        newCount: 0,
        updatedCount: 0,
        deletedCount: 0,
      }
      for (const key of STATISTICS_COUNT_KEYS) bucket[key] += entry[key]
      totals.set(entry.resourceType, bucket)
    }
    return [...totals.entries()]
      .map(([resourceType, bucket]) => ({
        resourceType,
        // A chart group is keyed by a WIRE resourceType, so an unlisted one labels its
        // bar group with the raw value rather than a dotted key path (UC-INF-45).
        label: enumLabel(i18n, 'enums.resourceType', resourceType),
        bars: STATISTICS_COUNT_KEYS.map((key) => ({ key, value: bucket[key] })),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, locale()))
  })

  /**
   * The largest single bar, i.e. what every bar's length is measured against so the
   * groups are comparable with each other. 0 when nothing is loaded OR when every
   * count is genuinely zero (a sync that changed nothing is a NORMAL result), which
   * is why the view has to guard the division rather than assume a positive max.
   */
  const chartMax = computed(() =>
    chartGroups().reduce(
      (max, group) => group.bars.reduce((acc, bar) => Math.max(acc, bar.value), max),
      0,
    ),
  )

  /**
   * The instant range the loaded entries cover, or null when not one of them carries
   * a readable timestamp. Compared as instants rather than as ISO text because the
   * contract does not promise a single UTC offset, and text collation across offsets
   * would order them wrongly. The raw ISO strings are returned so the view formats
   * them with `formatDateTime` (`YYYY-MM-DD HH:mm`, locale-independent).
   */
  const timeSpan = computed<StatisticsTimeSpan | null>(() => {
    let from: { iso: string; ms: number } | null = null
    let to: { iso: string; ms: number } | null = null
    for (const entry of rows()) {
      const ms = instantOf(entry.timeOfOccurance)
      if (ms === null) continue
      if (!from || ms < from.ms) from = { iso: entry.timeOfOccurance as string, ms }
      if (!to || ms > to.ms) to = { iso: entry.timeOfOccurance as string, ms }
    }
    return from && to ? { from: from.iso, to: to.iso } : null
  })

  /**
   * How many loaded entries the chart's `timeSpan` does NOT cover — the ones the
   * table shows an em dash for. Absent AND unparseable both count, so this is
   * exactly the set of rows whose time cell is blank; the view names the number so
   * the time span is never read as covering data it cannot place.
   */
  const untimedCount = computed(
    () => rows().filter((entry) => instantOf(entry.timeOfOccurance) === null).length,
  )

  return {
    // state
    visibleRows,
    loading,
    loadingMore,
    // UC-INF-29: the initial load failed, so the view must render its ERROR state and
    // NOT its empty state. Forwarded verbatim from the core, which owns the semantics.
    failed,
    sort,
    totalLoaded,
    hasMore,
    // chart
    chartGroups,
    chartMax,
    timeSpan,
    untimedCount,
    // actions
    load,
    loadMore,
    setSort,
  }
}

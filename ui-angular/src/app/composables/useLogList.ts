// List state for UC-MON-01 — provisioning logs, on the shared `useEntityList` core
// (REQ-UX-22: the same cursor/prefetch/load-more machinery as the five entity lists).
// `log.list` already exposes the wire envelope (`body.logs`) as the uniform
// `{ data, pageToken }` the core expects, so it drops straight in — see api/monitoring.ts;
// nothing here re-binds the envelope. `logs` is /log's REAL key (LoggingHandler.java line
// 38, measured live) and not the UC-INF-30 quirk: that one was /statistics being bound to
// `logs` too. Do not let the two endpoints share a key again.
//
// Three things make a log page different from an entity page, and they shape
// everything below:
//
//   1. /log accepts ONLY `limit` and `pageToken` (`PagingParams`). There is no
//      severity filter, no text filter, no date range and no `sortkey` — REQ-API-00:
//      do not invent a param the endpoint does not declare. So BOTH narrowing
//      operations this screen offers are CLIENT-SIDE over the rows already loaded,
//      and the view states that scope while pages remain (the UC-INF-09 / D1
//      mitigation the entity lists' text filter and sort already use).
//   2. A `LogEntry` is not an entity: it has NO id. See `keyedRows` for what the
//      rows are keyed on instead, and why that key survives paging.
//   3. `severityLevel` and `message` are the only REQUIRED fields — the resource,
//      the `messageType` and even the timestamp are optional. The sort therefore
//      has to treat a missing value as a blank rather than as text, and the view
//      owns a blank treatment for every cell.

import { computed, signal } from '@angular/core'
import { i18n as appI18n, t, te } from '@/i18n'
import { log } from '@/api'
import type { LogEntry, SeverityLevel } from '@/api'
import type { SortState } from '@/components/kit'
import { sortRows, type SortValue } from '@/utils/sort'
import { keyByLoadOrder, type KeyedRow } from '@/utils/rowKey'
import { enumLabel } from '@/utils/enumLabel'
import { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'

/**
 * One loaded log entry plus the key the table renders it under: the shared
 * `KeyedRow` shape (utils/rowKey.ts), kept under this local NAME because that is what
 * LogListView and the spec import.
 *
 * utils/rowKey.ts holds the whole argument — why a LogEntry cannot supply its own key,
 * and why the key is carried ALONGSIDE the record rather than written onto it.
 */
export type LogRow = KeyedRow<LogEntry>

/**
 * Severity → its place in the ESCALATION order the `severityLevel` column sorts by
 * (UC-INF-40). The three literals are the contract's own, declared as the
 * `severityLevel` enum of src/main/resources/openapi/ingest/openapi/openapi.yml
 * (lines 1747-1753). This is a BODY field, so the file that actually governs it is
 * src/main/resources/schema/log.schema.json — the schema the gateway validates writes
 * against (see the header of src/api/params.ts) — and it declares the identical enum
 * ["Info","Warning","Error"]. The two agree, so either may be read for the literals.
 *
 * The ORDER is the contract's too, and is worth citing precisely because this repo's
 * three schemas usually disagree — on this they do not. openapi_ss12000_version2_1_0.yaml
 * (line 8488) describes the same enum in prose: Info is an event that is "not a problem"
 * but useful when troubleshooting, Warning "needs attention, possible problem", and Error
 * a "problem requiring some kind of action". That is an escalating scale, so ranking
 * Info < Warning < Error reads the contract rather than guessing at it. Both YAMLs also
 * happen to LIST the enum in that order, which is corroboration and nothing more — a
 * YAML enum's declaration order is not normative.
 *
 * The table lives HERE, and that placement is the point. utils/sort.ts holds NO entity
 * knowledge by design — its header says so — and "Info is less severe than Warning is
 * less severe than Error" is knowledge about SeverityLevelEnum, not about ordering; a
 * comparator that knew it would have to know every other enum too. It is not in the
 * view either: the view renders the badge and never sees the comparator, so a rank
 * there would sit next to the label map it must NOT be confused with (the labels are
 * localised, this is not).
 *
 * The numbers are ORDINALS — only their relative order means anything, and nothing may
 * read them as a count or show them to a user. They start at 1 rather than 0 so that
 * the Info rows do not depend on utils/sort rule 4's "`0` is a value, never a blank":
 * were that to regress, 0-ranked Info rows would sort LAST in both directions instead
 * of first, which is a wrong order rather than a visible failure. All three ranks are
 * distinct, so two levels can never tie.
 *
 * ⚠ DO NOT ALIGN THESE NUMBERS WITH `SEVERITY_RANK` IN
 * src/components/related-logs-panel.ts, and do not extract a shared constant from the two.
 * That map runs the OTHER WAY (Error 0 → Info 2) and is right to: the panel renders ONE
 * FIXED Error-first order, so its ranks only ever descend. This table feeds a
 * USER-TOGGLEABLE column sort, where the direction is the user's to choose — ascending
 * Info → Error is what makes the arrow honest, and copying the panel's numbers here would
 * silently invert every severity sort on the log screen. Neither map is wrong; they
 * answer different questions, which is also why the two start at different numbers (see
 * the rule-4 note above for why THIS one deliberately starts at 1).
 *
 * ⚠ THE TWO DECLARATIONS ALSO DIFFER BY TYPE, and that is not an inconsistency to tidy.
 * The panel declares `Record<string, number | undefined>` because its lookup feeds a
 * COMPARATOR, where a miss subtracts to `NaN` and voids the entire sort — so there the
 * miss must be visible to the type checker. Here the lookup feeds a `SortValue`, and
 * utils/sort.ts rule 2 already files a blank LAST in BOTH directions, so an unlisted
 * level needs no guard and widening this declaration would buy nothing but a pointless
 * one.
 */
const SEVERITY_RANK: Record<SeverityLevel, number> = { Info: 1, Warning: 2, Error: 3 }

export function useLogList() {
  // The composer localises the resourceType label the sort orders by; the sort collates
  // in the ACTIVE locale (REQ-UX-13). Passed whole to `enumLabel`, which needs `te()` as
  // well as `t()` — see utils/enumLabel.ts (UC-INF-45). That is now this composable's
  // ONLY translation, so `t` is no longer destructured out.
  const i18n = { t, te }
  const { locale } = appI18n

  /**
   * Severity filter — CLIENT-SIDE, over the loaded rows only. '' = all levels.
   * /log declares no severity param (point 1 above), so this cannot be a server
   * query; the view says so while more pages remain instead of pretending the
   * result is the whole log.
   */
  const severityFilter = signal<string>('')

  /**
   * Fetch one page. A token-bearing fetch sends ONLY `{ pageToken }` — not even a
   * `limit`. /log has no filters to leak, so the mistake the entity lists guard
   * against cannot happen in the same shape here, but the rule and its reason are
   * identical (decision C1, spelled out in useEntityList): `parseQueryOptions`
   * decodes the token as the BASE query and merges the remaining params OVER it, so
   * a `limit` sent with a token silently overrides the page size the token itself
   * encodes rather than erroring. Only a first-page fetch (no token) sends `limit`.
   */
  async function fetchPage(pageToken?: string) {
    if (pageToken) return log.list({ pageToken })
    return log.list({ limit: ENTITY_LIST_PAGE_SIZE })
  }

  const core = useEntityList<LogEntry>(fetchPage)
  const { rows, loading, loadingMore, failed, sort, totalLoaded, hasMore, load, loadMore } = core

  /**
   * The loaded rows, each paired with its render key — the shared `keyByLoadOrder`
   * (utils/rowKey.ts), which is where the reasoning lives: a LogEntry has no id, and
   * nothing on the record is unique either (two entries can carry the same message,
   * severity, resource AND instant), so a content-derived key would collapse a REAL
   * pair of log lines into one row and hide half the data.
   *
   * The two things that make the helper's key correct are BOTH properties of this call
   * site, and neither is checkable from inside the helper:
   *   - `rows` is the core's APPEND-ONLY array (`rows.concat(page)`), so a row that
   *     arrived third on page one keeps key 2 no matter how many pages follow it;
   *   - this runs BEFORE the filter and the sort below. An index into the
   *     FILTERED/SORTED projection is a screen POSITION, so it would be handed to a
   *     different record every time the filter or the sort changed — exactly the bug
   *     this indirection exists to avoid.
   *
   * A fresh `load()` restarts the numbering, which is correct: that is a different
   * result set.
   */
  const keyedRows = computed<LogRow[]>(() => keyByLoadOrder(rows()))

  /**
   * Client-side sort (UC-INF-09 / D1): records the key/direction and nothing else —
   * `visibleRows` reorders the loaded rows. There is no server alternative to weigh
   * here at all: /log takes no `sortkey`, so a re-query would return the same rows
   * in the same order behind a direction arrow that was lying.
   */
  function setSort(next: SortState) {
    sort.set(next)
  }

  /**
   * Column key → the value that column sorts BY.
   *
   * `resourceType` sorts on its localised LABEL, i.e. the text the row actually
   * shows (the activityType / dutyRole precedent), and `timeOfOccurance` on the raw
   * ISO-8601 string, which collates chronologically as text where a formatted date
   * would not.
   *
   * Every field here except `message` and `severityLevel` is OPTIONAL, so absent
   * yields undefined and the row sorts last with the other blanks in BOTH directions
   * (utils/sort rule 2) — the em dash the cell shows is a placeholder, not a value to
   * order by, and it never sorts as the string "undefined".
   *
   * `severityLevel` sorts on its ESCALATION RANK (`SEVERITY_RANK` above), which is the
   * whole reason the column is sortable at all. Neither piece of text on the row could
   * give that order: collating the wire literals yields Error, Info, Warning and
   * collating the sv-SE labels yields Fel, Info, Varning, so BOTH alphabetical orders
   * file the most severe rows above or between the least severe ones — the opposite of
   * what a monitoring screen is scanned for. Sorting by a rank the comparator reads as
   * a NUMBER (utils/sort rule 4, added by UC-INF-15) is what makes the escalating order
   * expressible. The severity FILTER above is still the sharper tool for isolating ONE
   * level; the sort is what ranks a page that mixes them.
   *
   * `resourceId` stays deliberately NOT sortable: it is an opaque UUID whose lexical
   * order means nothing — `resourceType` is the column that groups rows by what they
   * are about.
   */
  function sortValue(row: LogRow, key: string): SortValue {
    if (key === 'message') return row.entry.message
    if (key === 'severityLevel') return SEVERITY_RANK[row.entry.severityLevel]
    if (key === 'resourceType') {
      // The sort has to order by the SAME string the cell shows, so an unknown wire
      // value sorts by the raw value the cell falls back to (UC-INF-45).
      return row.entry.resourceType
        ? enumLabel(i18n, 'enums.resourceType', row.entry.resourceType)
        : undefined
    }
    // The misspelling is the CONTRACT's: `timeOfOccurance` is what
    // src/main/resources/openapi/ingest/openapi/openapi.yml and
    // openapi_ss12000_version2_1_0.yaml both declare, so it is the key the wire carries.
    // NOT "the schema the gateway validates against" (header of src/api/params.ts):
    // src/main/resources/schema/log.schema.json omits this field entirely, because the
    // SERVER stamps it — `@JsonProperty("timeOfOccurance")` in
    // common/model/AbstractLogging.java, defaulting to `OffsetDateTime.now()`. This is the
    // readOnly case where the Java, not a JSON schema, is the authority.
    // Do not "correct" it here or in the type.
    if (key === 'timeOfOccurance') return row.entry.timeOfOccurance
    return undefined
  }

  /** Rows after the client-side severity filter (loaded rows only, see above). */
  const filteredRows = computed(() => {
    if (!severityFilter()) return keyedRows()
    return keyedRows().filter((row) => row.entry.severityLevel === severityFilter())
  })

  /**
   * What the table renders: the severity filter first, then the client-side sort.
   * Both passes see only the rows loaded so far — the reason the view states that
   * scope while more pages remain.
   */
  const visibleRows = computed(() => sortRows(filteredRows(), sort(), sortValue, locale()))

  const hasActiveFilter = computed(() => Boolean(severityFilter()))

  /**
   * Clear the severity filter. Unlike the entity lists' `clearFilters` this issues
   * NO reload: the filter never reached the server, so the loaded rows are already
   * the unfiltered result.
   */
  function clearFilters() {
    severityFilter.set('')
  }

  return {
    // state
    visibleRows,
    loading,
    loadingMore,
    // UC-INF-29: the initial load failed, so the view must render its ERROR state and
    // NOT its empty state. Forwarded verbatim from the core, which owns the semantics.
    failed,
    sort,
    severityFilter,
    totalLoaded,
    hasMore,
    hasActiveFilter,
    // actions
    load,
    loadMore,
    setSort,
    clearFilters,
  }
}

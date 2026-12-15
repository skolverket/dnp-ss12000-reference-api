// UC-INF-43 / UC-INF-58 — the ONE EndPointsEnum → detail-route table, and the deep link a
// monitoring record resolves to through it.
//
// WHY THIS FILE EXISTS AT ALL — it is UC-INF-43's extraction, and UC-INF-58 is what made
// that cleanup load-bearing rather than tidy.
//
// The table and the function below were duplicated BYTE FOR BYTE in
// src/views/monitoring/log-list-view.ts and src/components/shell/error-inbox-badge.ts, and
// the duplicate carried a duplicate DEFECT: neither copy checked that the lookup hit. For a
// `resourceType` the table does not list, `DETAIL_ROUTE[…]` is `undefined`, so the old body
//
//     return { name: DETAIL_ROUTE[entry.resourceType], params: { id: entry.resourceId } }
//
// handed vue-router `{ name: undefined }`. Measured against THIS repo's vue-router (4.6.4),
// `router.resolve` answers that with `Error: No match for {"params":{"id":"…"}}` — it THROWS
// rather than degrading — and `RouterLink` resolves its `to` during render. So once an entry
// carried an unlisted type AND an id, the row did not render a bad label: the row did not
// render at all, and on a MONITORING screen a throwing render is the worst possible failure
// (the operator is reading that table precisely because something already went wrong).
//
// Guarding two identical copies separately would have left exactly the duplication that
// produced two copies of the bug in the first place, which is why the fix is the extraction.
//
// WHY `src/utils/` IS THE HOME. The two callers are a monitoring VIEW and a shell
// COMPONENT — different features, and neither may import from the other (a view reaching
// into the shell, or the shell reaching into a view, is the coupling UC-INF-43 refused).
// `src/utils/` is the neutral third place this UI already uses for exactly that: `enumLabel.ts`,
// `rowKey.ts` and `sort.ts` all serve callers across features and belong to none of them.
//
// CATEGORY: unbounded by CONTRACT, unreachable in PRACTICE today — the same reading
// utils/enumLabel.ts records for this field. `src/main/resources/schema/log.schema.json`
// declares `resourceType` as `"type": ["string", "null"]` with NO `enum`, and
// `src/main/resources/schema/statistics.schema.json` declares a plain `"string"`, so the
// value space cannot be enumerated and this table can never be provably complete. What keeps
// it unreachable for now is that /log records are gateway-generated: no client can write an
// unlisted value through this API. That is a deployment fact, not a contract, and it is the
// only thing that stood between the old code and a blank monitoring table.
//
// ⚠ DO NOT "FIX" A REPORT OF THIS BY ADDING THE OFFENDING VALUE HERE. A route name is not a
// label: adding `Subscription: 'subscription-detail'` invents a route that does not exist and
// turns a text cell into a link that throws again. This table may only name routes
// src/router/index.ts really declares; anything else renders as text (see below).
import type { EndPoint, LogEntry } from '@/api'

/**
 * EndPointsEnum → the path of that entity's list route in src/app/app.routes.ts; the detail
 * route is that path plus the id (Angular routes have no names, so the link is router
 * commands rather than a vue-router named location).
 *
 * THE TWO TYPES ON THIS DECLARATION DO DIFFERENT JOBS, and dropping either brings a defect
 * back:
 *
 *   * `satisfies Record<EndPoint, string>` is the EXHAUSTIVENESS half. All five EndPoint
 *     values have a detail route, so the business rule's "deep-link where possible" is not a
 *     partial map — and a SIXTH literal added to `EndPoint` in src/api/types.ts must fail to
 *     compile here until its route is named, rather than silently becoming a text cell.
 *
 *   * the declared `Record<string, string | undefined>` is the WIRE half — and as of
 *     UC-INF-61 it is STRUCTURALLY REQUIRED rather than merely defensive. When this was
 *     written, `LogEntry.resourceType` in src/api/types.ts was the closed `EndPoint` union
 *     while log.schema.json said unbounded string, so a `Record<EndPoint, string>` lookup
 *     type-checked as `string` and TypeScript reported the `undefined` case as IMPOSSIBLE —
 *     that false "impossible" is exactly why the compiler could not catch UC-INF-58, and why
 *     the guard below looked like dead code a reader would delete. UC-INF-61 widened the field
 *     to `string`, so the two halves now agree: the miss is visible to the type checker, and
 *     a `Record<EndPoint, string>` could no longer even be INDEXED by the wire value.
 *
 *     ⚠ DO NOT "simplify" this declaration to `Record<EndPoint, string>` to match the
 *     `satisfies` clause. The two types are not redundant — see the note on `EndPoint` in
 *     src/api/types.ts for why an app-supplied literal and a wire-supplied value want
 *     different types even under the same field name.
 */
const DETAIL_ROUTE: Record<string, string | undefined> = {
  Activity: '/activities',
  Duty: '/duties',
  Group: '/groups',
  Organisation: '/organisations',
  Person: '/persons',
} satisfies Record<EndPoint, string>

/**
 * The deep-link target for a log entry, or `null` when there is nothing safe to link.
 *
 * THREE ways to get `null`, and all three render as TEXT at every call site — never an `<a>`
 * with a broken target, and never a router call that throws:
 *
 *   1. no `resourceType` — a `resourceId` alone cannot be addressed, since any of the five
 *      entity types could own that id;
 *   2. no `resourceId` — a type alone names a kind, not a record;
 *   3. a `resourceType` this table does not list (UC-INF-58) — we know WHAT the record is
 *      and WHICH id it has, but not where such a thing lives in this app.
 *
 * Case 3 is not a new rendering rule, it is the existing one applied to one more input.
 * ErrorInboxBadge's `resourceText` already states the precedent: the cell shows "the
 * localised EndPointsEnum label plus the id when both are there; whichever half is present
 * when only one is (AN UNADDRESSABLE ID IS STILL A DIAGNOSTIC CLUE, exactly as the log list
 * shows it)". An unroutable type is unaddressable for the same reason a type-less id is, so
 * it gets the same treatment — the reader keeps every byte the record actually holds and
 * loses only a link this app cannot honour. UC-INF-57 already made the LABEL half honest
 * (utils/enumLabel.ts falls back to the raw wire value), so the text is meaningful without
 * any new copy — which is also why this fix adds no i18n key and no disabled-cell state.
 *
 * Both fields are OPTIONAL in the contract, so a link-less entry is an ORDINARY entry: it
 * still appears in its list and in the inbox, it just is not clickable.
 */
export function resourceLink(entry: LogEntry): readonly string[] | null {
  if (!entry.resourceType || !entry.resourceId) return null
  // Own keys only: `resourceType` is wire data, and `'constructor'` would find a function.
  if (!Object.hasOwn(DETAIL_ROUTE, entry.resourceType)) return null
  const base = DETAIL_ROUTE[entry.resourceType]
  if (!base) return null
  return [base, entry.resourceId]
}

// UC-X-03 — cross-entity quick-jump, BOUNDED. The fetch half of the screen
// (views/quick-jump-view.ts renders it).
//
// ── THE ONE THING THIS FILE EXISTS TO GET RIGHT ────────────────────────────────────────
// The four collections do NOT answer the same question, and this composable must never
// let them look as though they do.
//
//   /persons     declares `nameContains`, `civicNo` and `eduPersonPrincipalName`, so the
//                SERVER answers the query over the whole person register. The only bound
//                is `limit`.
//   /groups      declares `organisation`, `groupType`, `schoolTypes`
//   /activities  declares `group`, `teacher`, `organisation`
//   /duties      declares `person`, `organisation`, `dutyRole`
//                — NONE of those three has a text filter of any kind.
//
// Verified by enumerating every `name:` under each path in
// src/main/resources/openapi/ingest/openapi/openapi.yml (the rule the header of
// src/api/params.ts states: grep the param before you send it). Every param this file
// sends is in that list — `limit` on all four, plus the three person filters.
//
// ⚠ WHY SENDING A TEXT FILTER TO THE OTHER THREE WOULD BE THE WORST POSSIBLE BUG, and not
// merely a useless one. An UNDECLARED query param is not rejected: it falls through
// `RequestHelper.parseQueryOptions`' `default:` branch and is SILENTLY IGNORED, so the
// gateway answers with the UNFILTERED collection and looks entirely normal doing it.
// Measured live against the running gateway: `GET /groups?nameContains=Zzzzzzzz` returns
// every group in the database. A quick-jump that did that would present the ENTIRE
// collection as "matches" for a nonsense query — the exact failure `src/api/params.ts`
// was written to prevent. So the three text-less collections are fetched with NO filter at
// all (`{ limit }` and nothing else) and matched HERE, in the browser, over that one page.
//
// That is what makes the two answers different in KIND, not in degree: the person section
// is the server's own answer, the other three are "matches among the N records I happened
// to load". `QuickJumpSection.scope` carries that distinction, and the view renders the two
// under separate headings so the screen can never blend them (UC-X-03's acceptance
// criterion: never imply a complete server-side search).
//
// ── WHAT "LOADED RECORDS" CAN AND CANNOT MEAN HERE ─────────────────────────────────────
// It means "the page this search just fetched" — nothing wider. `createPinia()` is called
// in src/main.ts but NO store exists, deliberately: every list view owns its rows through
// its own `useEntityList` instance and those die on navigation. So there is nowhere for
// "records you viewed earlier" to persist, and the copy never suggests there is.
//
// ── THE HONESTY VOCABULARY IS NOT NEW ──────────────────────────────────────────────────
// `scanned` / `truncated` are the same two facts UC-PER-09's client-filtered relation
// panels already report as `scanScope` / `emptyScanned` (see `relations.personGroups` in
// src/i18n/locales/sv-SE.ts, and composables/useRelationRows.ts). REQ-UX-15 — one pattern
// per job — so this reports the same two facts under the same names rather than inventing
// a third way to say "bounded".

import { signal } from '@angular/core'
import { activities, duties, groups, persons } from '@/api'
import type { Activity, Duty, Group, ListResponse } from '@/api'
import { enumLabel, type EnumLabelI18n } from '@/utils/enumLabel'
import { personSearchParams } from './personSearch'
import { useRequestGuard } from './useRequestGuard'
import { personFullName } from '@/utils/format'

/**
 * Records fetched per collection, and therefore the whole bound of this feature.
 *
 * The same size as `ENTITY_LIST_PAGE_SIZE`, and for the same reason (REQ-UX-04 caps
 * unbounded rendering) — but deliberately its OWN constant rather than an import of it:
 * that one is a list screen's page size, which a "load more" extends, while this one is
 * the ceiling on what a quick-jump can ever see. Re-pointing one at the other would tie a
 * user-visible honesty claim to a paging decision that has nothing to do with it.
 */
export const QUICK_JUMP_LIMIT = 50

/** The four collections UC-X-03 names, in the app's dependency order. */
export type QuickJumpEntity = 'persons' | 'groups' | 'duties' | 'activities'

/**
 * How a section's answer was reached — the distinction the whole screen turns on.
 *
 * `server` — the gateway filtered (persons only).
 * `loaded` — we fetched one bounded page and filtered it here.
 */
export type QuickJumpScope = 'server' | 'loaded'

/** One matching record: what it says, its quiet qualifier, and where it goes. */
export interface QuickJumpHit {
  /** `{entity}-row-{record id}` (D23) — a real record id, never a position. */
  testid: string
  label: string
  /** A quiet qualifier beside the label; '' when the record has none to offer. */
  meta: string
  /** Router commands for `[routerLink]` (vue-router's named location before). */
  to: readonly string[]
}

export interface QuickJumpSection {
  entity: QuickJumpEntity
  scope: QuickJumpScope
  hits: QuickJumpHit[]
  /**
   * Records this answer was computed from. For a `loaded` section that is the window we
   * filtered, and it is what the copy reports — how many survived the filter says nothing
   * about what we never looked at. For the `server` section it is the size of the
   * gateway's own answer, and the copy does not report it (the server looked at
   * everything).
   */
  scanned: number
  /** A `pageToken` came back, so the fetched page did NOT exhaust the collection. */
  truncated: boolean
  /** The read threw. We hold nothing for this type — not even "no matches". */
  failed: boolean
}

/** Case-insensitive substring match. A blank needle never matches (callers guard it). */
export function matchesQuery(haystack: string, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return needle.length > 0 && haystack.toLowerCase().includes(needle)
}

/**
 * Fetch ONE bounded page of a text-less collection and filter it here.
 *
 * `params` is `{ limit }` and nothing else — see this file's header for why adding a text
 * param would turn the whole collection into "matches".
 */
async function scanLoaded<T>(
  entity: QuickJumpEntity,
  fetchPage: () => Promise<ListResponse<T>>,
  text: (record: T) => string,
  hit: (record: T) => QuickJumpHit,
  query: string,
): Promise<QuickJumpSection> {
  try {
    const page = await fetchPage()
    return {
      entity,
      scope: 'loaded',
      hits: page.data.filter((record) => matchesQuery(text(record), query)).map(hit),
      scanned: page.data.length,
      truncated: page.pageToken !== null,
      failed: false,
    }
  } catch {
    // NO `presentError`, and that is the same call composables/useReadinessScan.ts makes
    // for each of its five collection reads. One user action fans out to four independent
    // requests: three answering and one failing is a PARTIAL answer, not a failed screen,
    // and four toasts for one press would bury the three results that did arrive. The
    // section's own inline notice is what survives — and unlike a toast it is still on
    // screen when the user reads the other three.
    return { entity, scope: 'loaded', hits: [], scanned: 0, truncated: false, failed: true }
  }
}

/**
 * The person half: a REAL server-side search.
 *
 * The query is mapped to exactly ONE of the three declared §7.1 person filters by
 * `personSearchParams` (composables/personSearch.ts) — the same mapping the persons list
 * screen uses, so the two surfaces cannot disagree about what a typed string means. The
 * view names which of the three was used, because a digits-only query silently becomes a
 * personnummer lookup and the user has to be able to see that.
 */
async function searchPersons(query: string): Promise<QuickJumpSection> {
  try {
    const page = await persons.list({ limit: QUICK_JUMP_LIMIT, ...personSearchParams(query) })
    return {
      entity: 'persons',
      scope: 'server',
      hits: page.data.map((person) => ({
        testid: `person-row-${person.id}`,
        label: personFullName(person),
        // The EPPN, never the civicNo: a personnummer must not render in a list of
        // records (REQ-UX-09), and this is a list of records.
        meta: person.eduPersonPrincipalNames[0] ?? '',
        to: ['/persons', person.id],
      })),
      scanned: page.data.length,
      truncated: page.pageToken !== null,
      failed: false,
    }
  } catch {
    return {
      entity: 'persons',
      scope: 'server',
      hits: [],
      scanned: 0,
      truncated: false,
      failed: true,
    }
  }
}

/**
 * Quick-jump state for one screen.
 *
 * Takes the i18n surface `enumLabel` needs (utils/enumLabel.ts) rather than calling
 * `useI18n()` itself, for two reasons: a duty is MATCHED on its translated role label, so
 * the matcher cannot be locale-blind, and a spec can drive this with
 * `{ t, te }` from `@/i18n` without mounting a component.
 */
export function useQuickJump(i18n: EnumLabelI18n) {
  /** What the box holds right now. */
  const query = signal('')
  const searching = signal(false)
  const sections = signal<QuickJumpSection[]>([])
  /**
   * The query `sections` actually answers — NOT `query`, which the user may have edited
   * since. The view titles the results with this one, so an edited box can never make a
   * stale result set look like the answer to what is typed now.
   */
  const answered = signal('')

  // REQ-UX-05: two presses in flight at once, and the slower answer must not land on top
  // of the faster. The shared guard (composables/useRequestGuard.ts), not a fifth copy.
  const guard = useRequestGuard()

  async function run() {
    const trimmed = query().trim()
    if (!trimmed) {
      // A blank query is "no search", not "a search that found nothing" — clearing the
      // box must not leave four empty sections claiming zero matches. Nothing is sent
      // either: `personSearchParams('')` is `{}`, which would fetch the unfiltered
      // person collection and present it as hits.
      sections.set([])
      answered.set('')
      return
    }

    const requestId = guard.nextRequestId()
    searching.set(true)

    // Never rejects: each of the four resolves its own failure into `failed: true`, so one
    // dead collection cannot discard the three that answered.
    const next = await Promise.all([
      searchPersons(trimmed),
      scanLoaded<Group>(
        'groups',
        () => groups.list({ limit: QUICK_JUMP_LIMIT }),
        (group) => group.displayName,
        (group) => ({
          testid: `group-row-${group.id}`,
          label: group.displayName,
          meta: enumLabel(i18n, 'groups.groupType', group.groupType),
          to: ['/groups', group.id],
        }),
        trimmed,
      ),
      scanLoaded<Duty>(
        'duties',
        () => duties.list({ limit: QUICK_JUMP_LIMIT }),
        // ⚠ A Duty has NO name. src/api/types.ts gives it `person`, `dutyAt` and
        // `dutyRole` and nothing else, and the two references arrive as bare ids
        // (`expandReferenceNames` is deferred — REQ-BE-02), so the ONLY text a duty
        // carries of its own is its role. That is also the only text column
        // views/duties/duty-list-view.ts renders for it. Matched through `enumLabel`
        // rather than the raw wire value, so what matches is what the screen shows;
        // the view says so, because "no match" for a duty otherwise looks like a bug.
        (duty) => enumLabel(i18n, 'duties.dutyRole', duty.dutyRole),
        (duty) => ({
          testid: `duty-row-${duty.id}`,
          label: enumLabel(i18n, 'duties.dutyRole', duty.dutyRole),
          meta: '',
          to: ['/duties', duty.id],
        }),
        trimmed,
      ),
      scanLoaded<Activity>(
        'activities',
        () => activities.list({ limit: QUICK_JUMP_LIMIT }),
        (activity) => activity.displayName,
        (activity) => ({
          testid: `activity-row-${activity.id}`,
          label: activity.displayName,
          meta: activity.activityType
            ? enumLabel(i18n, 'activities.activityType', activity.activityType)
            : '',
          to: ['/activities', activity.id],
        }),
        trimmed,
      ),
    ])

    // Superseded: a correct answer to a query the user has already replaced. Dropped
    // silently, and the spinner is left to the request that owns it (useRequestGuard's
    // "guard every write").
    if (!guard.isCurrent(requestId)) return

    sections.set(next)
    answered.set(trimmed)
    searching.set(false)
  }

  return { query, searching, sections, answered, run }
}

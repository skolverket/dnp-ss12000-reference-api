// Generic entity-list core (extracted from useOrganisationsList — rule of two,
// now shared by organisations and persons; REQ-UX-22 structural identity).
//
// Owns ONLY the cursor/prefetch/load-more/reset machinery that every entity list
// replicates (REQ-UX-04 cursor paging with prefetch), plus two pieces of STATE those
// lists read: the `sort` (applying it is theirs, client-side over the loaded rows —
// UC-INF-09 / decision D1) and the `failed` flag that distinguishes "the load failed"
// from "there is nothing" (UC-INF-29 — see EntityListCore.failed, which is where the
// whole argument lives). It is parameterised by:
//   - `fetchPage(pageToken?)`: the caller's page fetcher. It MUST send ONLY
//     `{ pageToken }` when a token is present. THE CANONICAL REASON, for every
//     caller (decision C1 in documentation/ui-task-plan.md, verified in
//     RequestHelper.java) — read it before you "simplify" any of this away:
//       - the 400 is NARROWER than the older comments claimed:
//         `RequestHelper.queryParamsValid` rejects `pageToken` only alongside the
//         DATE params (`meta.created/modified.before/after`, `after`, `entities`).
//         A token sent with `sortkey`, `limit` or an entity filter (`dutyRole`,
//         `groupType`, `organisation`, …) returns 200 — so testing one and seeing
//         it "work" proves nothing;
//       - the rule holds anyway, for a worse failure: `parseQueryOptions` decodes
//         the token as the BASE query and then merges the remaining params OVER it
//         (its `default:` branch writes straight into the decoded request), so any
//         param sent with a token silently OVERRIDES the token's own encoded query
//         for that key — corrupting pagination instead of erroring. A silent wrong
//         page is worse than a loud 400.
//     A first-page fetch (no token) sends the full param set the caller builds
//     from its own filters.
//   - `options`: the optional stale-response guard (`isCurrent`/`nextRequestId`,
//     REQ-UX-05) — see EntityListOptions.
//
// The core does not know about any specific filter (name, civicNo, date, …):
// filters live in the caller's `fetchPage` closure. When a caller changes a
// filter it calls `load()` to re-query from the first page.

import { computed, signal, type Signal, type WritableSignal } from '@angular/core'
import type { ListResponse } from '@/api'
import { presentError } from '@/composables/useApiFeedback'
import type { SortState } from '@/components/kit'

/** Page size for each cursor fetch (REQ-UX-04 caps unbounded rendering). */
export const ENTITY_LIST_PAGE_SIZE = 50

export interface EntityListCore<T> {
  rows: WritableSignal<T[]>
  loading: Signal<boolean>
  loadingMore: Signal<boolean>
  /**
   * The INITIAL load failed, so we hold nothing trustworthy (UC-INF-29).
   *
   * ⚠ It means exactly that and nothing wider. Before this flag existed, `load()`
   * cleared `rows` BEFORE the fetch and its catch did nothing but `presentError`, so a
   * failed load left `rows: []` + `loading: false` — indistinguishable from a
   * successful empty result, and every consumer fell through to its EMPTY state. On
   * the live gateway that turned a 404 from /deletedEntities into "Inget har tagits
   * bort än" five seconds after the toast dismissed, while two tombstones existed: a
   * failed request presented as a positive claim about the world.
   *
   * It is deliberately NOT set by a failed `loadMore()`. An append that fails leaves
   * every already-rendered row valid and `nextToken` untouched, so the screen's resting
   * state is already honest — N rows, the "…hämtade rader" scope notice and a
   * still-present "Hämta fler" button, which IS the retry. Flipping this flag there
   * would blank a working list and claim we know nothing when we know N rows.
   */
  failed: Signal<boolean>
  sort: WritableSignal<SortState | null>
  totalLoaded: Signal<number>
  hasMore: Signal<boolean>
  load: () => Promise<void>
  loadMore: () => Promise<void>
}

export interface EntityListOptions {
  /**
   * Called BEFORE a completed first-page `load()` is applied to state. If it
   * returns false the response is DISCARDED silently (no rows overwrite, no
   * error, no prefetch). Persons use this for REQ-UX-05 cancellation semantics:
   * a monotonic request-id guard so a slow stale response never clobbers a later
   * one. Organisations omit it (no debounced re-query races their loads).
   */
  isCurrent?: (requestId: number) => boolean
  /** Allocate the request-id for a new `load()` (must be monotonic). */
  nextRequestId?: () => number
}

/**
 * Build the shared list core. `fetchPage` receives the current `sort` (via the
 * closure the caller passes) and, for subsequent pages, the opaque `pageToken`.
 */
export function useEntityList<T>(
  fetchPage: (pageToken?: string) => Promise<ListResponse<T>>,
  options: EntityListOptions = {},
): EntityListCore<T> {
  const rows = signal<T[]>([])
  const loading = signal(false)
  const loadingMore = signal(false)
  const failed = signal(false)
  const sort = signal<SortState | null>(null)

  // Cursor paging with prefetch (REQ-UX-04). `nextToken` is the cursor the user's
  // next "load more" will fetch (null → the query is exhausted). To make that
  // click feel instant we PREFETCH that page ahead of time: `prefetched` holds its
  // rows and `prefetchedNextToken` the cursor that follows it. `hasMore` reflects
  // the user-facing cursor, so prefetching never hides the button prematurely.
  const nextToken = signal<string | null>(null)
  const prefetched = signal<T[]>([])
  const prefetchedNextToken = signal<string | null>(null)
  const prefetchReady = signal(false)
  // Bumped by every load(). A page that answers for an EARLIER query — the speculative
  // prefetch or an explicit load-more — must never be mixed into the current query's rows.
  let query = 0
  // Bumped whenever the buffer is reset: an older speculative fetch must not refill it.
  let prefetchRun = 0

  const totalLoaded = computed(() => rows().length)
  const hasMore = computed(() => nextToken() !== null)

  function resetPrefetch() {
    prefetchRun++
    prefetched.set([])
    prefetchedNextToken.set(null)
    prefetchReady.set(false)
  }

  /**
   * Prefetch the page at `token` (the user's next "load more" target) into the
   * buffer, so the click is instant. Never advances `nextToken` — that stays the
   * user-facing cursor. A failed prefetch is dropped silently (it was speculative);
   * the explicit load-more then re-fetches and reports any error.
   */
  async function prefetch(token: string | null) {
    resetPrefetch()
    if (token === null) return
    const mine = prefetchRun
    try {
      const page = await fetchPage(token)
      if (mine !== prefetchRun) return
      prefetched.set(page.data)
      prefetchedNextToken.set(page.pageToken)
      prefetchReady.set(true)
    } catch {
      if (mine === prefetchRun) resetPrefetch()
    }
  }

  /** Initial load / full refresh (applies current sort + filters; resets paging). */
  async function load() {
    const requestId = options.nextRequestId ? options.nextRequestId() : 0
    const mine = ++query
    // Every list drops an answer that a newer load() has superseded (two quick filter
    // changes); `isCurrent` is the persons list's own, older guard for its debounced search.
    const current = () => mine === query && (!options.isCurrent || options.isCurrent(requestId))
    loading.set(true)
    rows.set([])
    // Cleared with the rows it describes: a retry must not show the previous attempt's
    // error state over its own skeleton.
    failed.set(false)
    resetPrefetch()
    nextToken.set(null)
    try {
      const page = await fetchPage()
      // REQ-UX-05: discard a stale response (an earlier, slower load that resolved
      // after a newer one). Applying it would clobber the current query's rows.
      if (!current()) return
      rows.set(page.data)
      nextToken.set(page.pageToken)
      // Not awaited: the rows go on screen now, the next page is only a head start.
      void prefetch(page.pageToken)
    } catch (error) {
      // GUARDED, for the reason useRequestGuard spells out under "guard every write":
      // `failed.value = true` from a SUPERSEDED request flags a failure for the query
      // that is currently in flight (persons debounce their search, so this races), and
      // the view would render the error state over a live skeleton. A stale rejection is
      // a correct answer about a query the user has already replaced.
      if (current()) {
        failed.set(true)
      }
      // The toast STAYS (UC-INF-29 decision): a list view IS the page and the load is
      // the user's own action, so the "quiet inline notice, no toast" rule that
      // RelatedLogsPanel / RelatedEntitiesPanel / useDutyReferences follow does not
      // apply — those are SECONDARY panels beside a record that still works. `failed`
      // is what survives after the toast auto-dismisses, not a replacement for it.
      presentError(error)
    } finally {
      // Only the current request owns the loading flag; a stale response that
      // returned early must not flip a newer request's spinner off.
      if (current()) {
        loading.set(false)
      }
    }
  }

  /** Append the next page (from the prefetch buffer when ready), then prefetch again. */
  async function loadMore() {
    // Read once: a signal call does not narrow the way Vue's `.value` property did.
    const tokenUsed = nextToken()
    if (tokenUsed === null || loadingMore()) return
    const mine = query
    loadingMore.set(true)
    try {
      if (prefetchReady()) {
        // Serve the prefetched page immediately, advance the cursor, prefetch next.
        rows.set(rows().concat(prefetched()))
        nextToken.set(prefetchedNextToken())
        await prefetch(prefetchedNextToken())
      } else {
        // Prefetch missed — fetch this page explicitly (errors surface here).
        const page = await fetchPage(tokenUsed)
        if (mine !== query) return
        rows.set(rows().concat(page.data))
        nextToken.set(page.pageToken)
        await prefetch(page.pageToken)
      }
    } catch (error) {
      // ⚠ Deliberately does NOT touch `failed` (see its doc on EntityListCore). The
      // rows already on screen are exactly as valid as they were a moment ago, and
      // `nextToken` is untouched, so "Hämta fler" is still there and still correct —
      // the retry affordance for this failure is the button the user just pressed. The
      // toast reports it; nothing on screen becomes a false claim by staying.
      presentError(error)
    } finally {
      loadingMore.set(false)
    }
  }

  return {
    rows,
    loading,
    loadingMore,
    failed,
    sort,
    totalLoaded,
    hasMore,
    load,
    loadMore,
  }
}

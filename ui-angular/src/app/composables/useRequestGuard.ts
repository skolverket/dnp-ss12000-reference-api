// Monotonic stale-response guard (REQ-UX-05) — UC-INF-06. The ONE guard the five
// entity-detail views share, instead of five hand-rolled copies.
//
// ── WHAT THIS IS ─────────────────────────────────────────────────────────────
// A counter, scoped to one owner. Each `load()` claims the newest id BEFORE its
// first `await`; when a response finally arrives, only the newest claim may write
// to state. An earlier, slower response is DISCARDED silently — it is not an
// error, it is a correct answer about a record the user has already left.
//
// ── THE RACE IT CLOSES ON THE FIVE DETAIL VIEWS ──────────────────────────────
// All five re-fetch on a route-param change WITHOUT unmounting:
//   onMounted(() => load(route.params.id))
//   watch(() => route.params.id, (id) => { if (id) load(id) })
// so record A → record B with A's `GET` resolving LAST ran A's entire success path
// over B's screen: A's record under B's URL, and A's name in the breadcrumb.
//
// Reachability is narrower than it looks and is stated honestly: it needs a
// SAME-COMPONENT detail → detail navigation. ONE is confirmed — UC-MON-05's error
// inbox deep-links to records by `resourceId`/`resourceType`, so two consecutive
// inbox rows naming two persons is person → person inside one PersonDetailView
// instance.
//
// ⚠ THE SECOND EXAMPLE THIS USED TO CITE IS RETIRED, and the guard is not. It named
// ActivityDetailView's `parentActivity` chip as an activity → activity link. That
// chip no longer exists: `parentActivity` holds an identifier defined in Skolverket's
// system, not a pointer into this database, so it is rendered as text and links
// nowhere (src/views/activities/activity-detail-view.ts). The guard still protects
// every one of the five views, because what creates the race is the
// `watch(route.params.id)` + no-unmount pattern itself, not any particular link.
//
// ── ⚠ GUARD EVERY WRITE, NOT JUST THE RECORD ─────────────────────────────────
// Checking only before `entity.value = …` is the half-fix, because every other write
// in a `load()` is equally unconditional:
//   - `breadcrumb.set(name)`  — a stale crumb is exactly as wrong as a stale record;
//   - `failed.value = true`   — flags a failure for the record that loaded FINE;
//   - `loading.value = false` — a stale `finally` clears the spinner while B is still
//                               in flight, so B shows its not-found fallback for a
//                               request that has not answered yet;
//   - `presentError(error)`   — see the toast decision below.
// One `if (!isCurrent(id)) return` at the top of `try` and of `catch` covers all of
// those but the spinner: a `return` inside `try` still runs `finally`, which is why
// the `finally` needs its own check. Returning also skips whatever SECOND, dependent
// read the view runs after the fetch (the duty/activity reference lookups, the group
// roster) — a superseded request must not start those either.
//
// ── THE TOAST DECISION ───────────────────────────────────────────────────────
// A superseded REJECTION does not toast: the guard returns BEFORE `presentError`.
// The user is looking at another record, so an error about the one they navigated
// away from is noise they cannot act on, thrown over a page that works. That is the
// call `ReferencePicker.fetchOptions` already makes for its own superseded rejection,
// and it matches UC-MON-05's rule that unprompted/secondary read failures stay quiet.
// The CURRENT record's failure still toasts, unchanged.
//
// ── ONE PER OWNER ────────────────────────────────────────────────────────────
// A factory, NOT module-level state (unlike useBreadcrumbLabel, whose one holder IS
// the point). The counter must be scoped to the thing whose requests race each other:
// two owners sharing one counter would each silently supersede the other's in-flight
// request.
//
// ── THE FOUR OLDER COPIES ────────────────────────────────────────────────────
// The same idiom is hand-rolled in composables/useEntityList.ts (as its injected
// `isCurrent`/`nextRequestId` seam), composables/usePersonsList.ts,
// components/reference-picker.ts and components/related-entities-panel.ts. UC-INF-06
// deliberately does NOT refactor them — that is UC-INF-16's rule-of-N extraction with
// its own conditions. What this file does is stop the fifth use site becoming copies
// five through nine. The member names are chosen so that extraction stays a drop-in:
// `RequestGuard` satisfies `EntityListOptions` as-is, so `useEntityList(fetchPage,
// useRequestGuard())` type-checks, and usePersonsList's local pair IS this object.

export interface RequestGuard {
  /**
   * Claim the newest request id. Call FIRST in the loader, before any `await`: an
   * id claimed after the fetch started would be compared against a counter that
   * may already have moved on.
   */
  nextRequestId: () => number
  /** True only for the most recently claimed id — everything else is superseded. */
  isCurrent: (requestId: number) => boolean
}

/** One guard per owner (a view's `load`, a panel's fetch). Call it in `setup`. */
export function useRequestGuard(): RequestGuard {
  // Pre-incremented, so ids are never reused and a superseded request can never
  // become current again. `isCurrent` is only ever asked about a CLAIMED id — every
  // call site captures the return of `nextRequestId` — so it makes no promise about
  // an invented one.
  let currentRequestId = 0
  return {
    nextRequestId: () => ++currentRequestId,
    isCurrent: (requestId: number) => requestId === currentRequestId,
  }
}

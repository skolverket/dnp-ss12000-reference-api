// UC-MON-05 — the polled provisioning-error inbox behind the nav badge.
//
// Singleton MODULE state, the `useToast` pattern (src/components/kit/useToast.ts) and
// not Pinia: Pinia is installed but deliberately unused, and one polled counter does
// not justify introducing a second state idiom (REQ-UX-15's "one pattern per job"
// applied to code). One consequence is load-bearing and is enforced below: importing
// this file must have NO side effect. The poll starts only when something explicitly
// asks for it, because the badge lives in the app shell and every shell test would
// otherwise start a timer.
//
// ⚠ THE CONTRACT PROBLEM, and why the poll is bounded and filtered here
//
// The use case says the BFF polls and filters. There is NO BFF, and there never will be:
// UC-AUTH-01 — the use case that would have introduced one — is WITHDRAWN, because auth is
// handled by a reverse proxy in front of the ingest service (UC-INF-34). So both the
// polling and the `severityLevel === 'Error'` filter run in the CLIENT permanently (the
// same note related-logs-panel.ts carries). The interval and the bound below are this
// module's design, not a placeholder for a server-side version.
//
// `/log` accepts ONLY `limit` and `pageToken` (`PagingParams` in src/api/params.ts;
// the endpoint is declared in src/main/resources/openapi/ingest/openapi/openapi.yml,
// which governs the request surface — see the header of src/api/params.ts for why that
// is NOT "the schema the gateway validates against"). There is no `severityLevel` param, and
// REQ-API-00 forbids inventing one — UC-MON-05's own api note says so. So a poll asks
// for one page of ALL severities and keeps the Errors.
//
// WHY ONE PAGE, NEWEST-FIRST, IS A DEFENSIBLE WINDOW. The gateway returns logs
// newest-first (it sorts `_id: -1`, and a Mongo `_id` embeds its creation timestamp —
// verified in DatabaseServiceHelper), so page one is "the N most recent provisioning
// events system-wide". That is the window a user's CURRENT sync problems live in,
// which is what the user story asks for. It is not the whole log, and the inbox says
// so whenever the response offers a `pageToken` (see `truncated`).

import { computed, signal } from '@angular/core'
import { log } from '@/api'
import type { LogEntry } from '@/api'

/**
 * The refresh interval.
 *
 * 60s, chosen against what the data actually is: provisioning logs are written when
 * Skolverket's client runs a sync batch — minutes to hours apart, never sub-second —
 * and nobody watches a nav badge. Faster buys latency no user can consume while
 * multiplying a real request against the gateway for EVERY open session (there is no
 * BFF to absorb it and never will be, see above); slower lets the badge go stale inside
 * one working session. This is the FIRST read's interval too only in the sense that the first read
 * happens immediately on start — the timer is the refresh, not the initial fetch.
 */
export const ERROR_POLL_INTERVAL_MS = 60_000

/**
 * The page bound: this many entries, ONE page, and no `pageToken` ever.
 *
 * Both a cost ceiling and the number interpolated into the inbox's scope notice, so it
 * is deliberately NOT `ENTITY_LIST_PAGE_SIZE` — that is a render page size for a list
 * the user pages through, and re-tuning it must not silently rewrite this module's
 * honesty claim. It coincides with RelatedLogsPanel's own scan bound; that is the same
 * reasoning reached twice, not a shared constant, because the two bounds are free to
 * diverge (one is per detail-page open, this one repeats on a timer).
 */
export const ERROR_POLL_LIMIT = 50

/**
 * One held Error entry plus the key it is counted and rendered under.
 *
 * A `LogEntry` has NO id (src/api/types.ts) and no field combination is unique either,
 * so the key is carried ALONGSIDE the record rather than written onto it — a fabricated
 * `id` on a LogEntry would read like a contract field. See `keyEntries` for what the
 * key is made of and what it can and cannot promise.
 */
export interface ErrorInboxRow {
  key: string
  entry: LogEntry
}

// ---------------------------------------------------------------------------
// Singleton state. Declared, never started — nothing below runs at import time.
// ---------------------------------------------------------------------------

/** The Error entries of the LATEST successful poll, in the gateway's newest-first order. */
const rows = signal<ErrorInboxRow[]>([])

/**
 * The keys the user has already been shown. Reassigned, never mutated, so a
 * signal is the honest container: it says "this value is replaced wholesale".
 */
const seen = signal<Set<string>>(new Set())

/** The most recent poll threw. The held rows are kept; see `poll`. */
const failed = signal(false)

/** The polled page carried a `pageToken`: older entries exist that we never look at. */
const truncated = signal(false)

let timer: ReturnType<typeof setInterval> | null = null
/** How many mounted components have asked for the poll — see `start`/`stop`. */
let observers = 0
/** A tick was skipped because the tab was hidden, so the window is stale. */
let missedTick = false
/** A poll is in flight; a second one must not overlap it. */
let inFlight = false

// ---------------------------------------------------------------------------
// Identity for records that have none
// ---------------------------------------------------------------------------

/**
 * A content fingerprint over EVERY field of the entry.
 *
 * This is the whole of decision (a): a `LogEntry` has no id, and `timeOfOccurance` is
 * OPTIONAL, so "have I shown this entry before?" has no exact answer. The three
 * candidate rules and why this one:
 *
 *   - A high-water mark on the newest `timeOfOccurance` cannot order an entry that has
 *     none, and an entry with no timestamp is a NORMAL entry (only `message` and
 *     `severityLevel` are required). Such an entry would be either permanently new or
 *     permanently seen, and both are wrong.
 *   - A bare count cannot tell "two new errors" from "two errors, one of them already
 *     read", so it can only ever be reset, never reconciled.
 *   - A content fingerprint asks nothing of the record that the contract does not
 *     guarantee. `null` stands in for each absent optional field, so "absent" and the
 *     literal string "null" cannot collide, and a JSON array (not a joined string)
 *     keeps a delimiter inside `message` from shifting the other fields.
 */
function fingerprint(entry: LogEntry): string {
  return JSON.stringify([
    entry.message,
    entry.severityLevel,
    entry.messageType ?? null,
    entry.resourceType ?? null,
    entry.resourceId ?? null,
    entry.resourceUrl ?? null,
    entry.timeOfOccurance ?? null,
  ])
}

/**
 * Pair each entry with its key: its fingerprint plus its OCCURRENCE ORDINAL within the
 * page.
 *
 * The ordinal exists because two byte-identical entries are two REAL log lines, not a
 * bug — the position this repo already takes in useLogList and RelatedLogsPanel. A bare
 * fingerprint set would collapse them and undercount, so a page holding the same error
 * twice keys them `…#0` and `…#1` and both are counted.
 *
 * ⚠ THE FAILURE MODE THIS ACCEPTS. Ordinals are counted from the top of a SLIDING
 * window, so if identical entries drop off the bottom while identical new ones arrive at
 * the top, a new entry can inherit a key that was already marked seen and go uncounted.
 * That needs byte-identical errors (same message, same resource AND the same
 * `timeOfOccurance`) straddling the window edge. It is not eliminable without a
 * server-side id, and the direction of the error matters: the alternative rules above
 * fail on ordinary entries, this one fails on a narrow coincidence.
 */
function keyEntries(entries: LogEntry[]): ErrorInboxRow[] {
  const ordinals = new Map<string, number>()
  return entries.map((entry) => {
    const print = fingerprint(entry)
    const ordinal = ordinals.get(print) ?? 0
    ordinals.set(print, ordinal + 1)
    return { key: `${print}#${ordinal}`, entry }
  })
}

// ---------------------------------------------------------------------------
// The poll
// ---------------------------------------------------------------------------

/**
 * Fetch ONE page of `/log` and keep its Error entries.
 *
 * `limit` is the only param sent — never a `pageToken`, so there is no second request
 * and UC-MON-05's "no new query parameter" is trivially true: the URL can carry nothing
 * but `limit`.
 *
 * On failure the held rows are DELIBERATELY kept and the count does not move: one bad
 * poll is not evidence that the errors went away, and blinking the badge to zero would
 * be the dishonest reading. `failed` says so in the inbox instead.
 *
 * There is NO toast, on any failure, ever — the same call useDutyReferences and
 * RelatedLogsPanel make, and here it is not merely preferable but required: this read
 * repeats on a timer, so a toast per failure IS a repeating toast. The badge is
 * background chrome; a gateway outage must not turn it into a notification storm.
 */
async function poll(): Promise<void> {
  if (inFlight) return
  inFlight = true
  try {
    const page = await log.list({ limit: ERROR_POLL_LIMIT })
    // The client-side severity filter the missing `severityLevel` param forces on us.
    rows.set(keyEntries(page.data.filter((entry) => entry.severityLevel === 'Error')))
    truncated.set(page.pageToken !== null)
    failed.set(false)

    // Prune `seen` to the keys still in the window. Safe because the log is
    // append-only and page one is its newest N: an entry that has left page one is
    // older than the N newest and can never come back. Without this the set would grow
    // for the whole session; with it, it is bounded by the page.
    const live = new Set(rows().map((row) => row.key))
    if (seen().size > 0) {
      seen.set(new Set([...seen()].filter((key) => live.has(key))))
    }
  } catch {
    failed.set(true)
  } finally {
    inFlight = false
  }
}

/**
 * One interval tick.
 *
 * DECISION (b), the tab-hidden half: a hidden tab issues NO request. A background tab
 * polling forever spends the user's bandwidth and the gateway's capacity on a badge
 * nobody can see. The tick itself still fires — a `setInterval` callback that returns
 * early costs nothing measurable, and browsers throttle background timers anyway — so
 * the timer stays a single object created once, which is what keeps `start`/`stop`
 * simple enough to be obviously correct.
 *
 * The skip is REMEMBERED, because a badge that silently resumes 60s late is worse than
 * one that never paused: `onVisibilityChange` catches up the moment the tab returns.
 */
function onTick(): void {
  if (document.hidden) {
    missedTick = true
    return
  }
  void poll()
}

/**
 * The tab came back. Poll immediately, but ONLY if a tick was actually missed — a user
 * alt-tabbing ten times a minute must not buy ten requests, and if no tick was skipped
 * the window is already as fresh as the interval promises.
 */
function onVisibilityChange(): void {
  if (document.hidden || !missedTick) return
  missedTick = false
  void poll()
}

/**
 * Begin polling. Idempotent by REFERENCE COUNT, which is decision (c):
 *
 *   - the first caller creates the ONE timer, registers the ONE visibility listener and
 *     takes the first read immediately (through `onTick`, so a tab that is already
 *     hidden is respected here too);
 *   - every later caller only increments the count and shares the state that is already
 *     there — the app shell renders its sidebar twice (desktop + mobile drawer), so two
 *     badges asking at once is the NORMAL case, not a defensive edge;
 *   - `stop` tears down only when the last observer leaves.
 *
 * One timer is guaranteed structurally, not by convention: `timer` is module state and
 * the setup block is unreachable while it is non-null.
 */
function start(): void {
  observers += 1
  if (timer !== null) return
  document.addEventListener('visibilitychange', onVisibilityChange)
  timer = setInterval(onTick, ERROR_POLL_INTERVAL_MS)
  onTick()
}

/**
 * Release one observer, and tear everything down when the last one goes.
 *
 * The held window and the seen marks are dropped with the timer. Nothing observes them
 * any more, and a later `start` re-reads the log anyway — keeping them would only leave
 * a stale count to flash on the next mount. In the running app this path is never taken
 * (the badge lives as long as the shell); it is what makes the module honestly
 * restartable.
 */
function stop(): void {
  observers = Math.max(0, observers - 1)
  if (observers > 0 || timer === null) return
  clearInterval(timer)
  timer = null
  document.removeEventListener('visibilitychange', onVisibilityChange)
  missedTick = false
  rows.set([])
  seen.set(new Set())
  failed.set(false)
  truncated.set(false)
}

/**
 * Mark every held Error as shown.
 *
 * DECISION: "seen" is recorded when the inbox CLOSES, not when it opens. Marking on
 * open would force the open panel to render a snapshot (its own list is the unseen
 * rows, which would empty under the user mid-read), and an explicit "mark as read"
 * button would add chrome to the app shell for something the user has just finished
 * reading. Closing is the act that says "done" — and because the open inbox lists the
 * unseen rows LIVE, an entry that arrived while it was open was on screen too, so
 * marking it here is not a lie.
 *
 * Marks all HELD rows, not just the listed ones: already-seen keys are simply re-added,
 * so the two sets are the same thing.
 */
function markSeen(): void {
  seen.set(new Set(rows().map((row) => row.key)))
}

/**
 * The inbox.
 *
 * ⚠ "Seen" is PER SESSION. It is not persisted, and a reload counts every Error still
 * in the window as new again.
 *
 * That is a decision, not an omission, and it rested on TWO grounds. The first has since
 * been WEAKENED: this app persisted nothing anywhere until D19 granted one narrow exception
 * for the language setting (src/i18n/index.ts), so the key namespace and the quota/parse
 * failure path a persisted mark would need are no longer unprecedented — merely still
 * unjustified for a SHOULD-priority badge.
 *
 * The second ground is untouched, and it is the one that decides this case: the thing that
 * would be written is derived from `message`, which is free text from the reporting client
 * about school records; this UI masks personal data with some care (REQ-UX-09), and writing
 * log text to disk where it outlives the session cuts against that for no user-visible gain.
 * D19's scope stops exactly short of that — anything writing data DERIVED FROM RECORDS is
 * still governed by the original position — so this stays per session.
 *
 * The failure mode is therefore accepted and stated: after a reload the count can go UP
 * with no new error having arrived. That is over-notification, which for an alerting
 * feature is the safe direction — the dangerous direction is a persisted mark that is
 * subtly wrong and hides a real error. It is also bounded: at most `ERROR_POLL_LIMIT`
 * entries can be re-announced.
 *
 * The count can also go DOWN without the user acting: an unseen Error that is pushed
 * out of the bounded window by newer entries simply leaves. `truncated` discloses that
 * the window is bounded, and the inbox's link to Monitoring is the unbounded view.
 */
export function useErrorInbox() {
  const unseen = computed(() => rows().filter((row) => !seen().has(row.key)))

  return {
    /** The unseen Error entries, newest-first — what the inbox lists. */
    unseen,
    /** What the badge shows. Zero means no badge at all. */
    unseenCount: computed(() => unseen().length),
    failed: failed.asReadonly(),
    truncated: truncated.asReadonly(),
    start,
    stop,
    markSeen,
  }
}

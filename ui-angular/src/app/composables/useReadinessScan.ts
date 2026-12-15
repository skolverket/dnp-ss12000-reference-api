// UC-X-02 — the provisioning-readiness scan behind the landing route.
//
// Singleton MODULE state, the `useToast` / `useErrorInbox` pattern and not Pinia (Pinia is
// installed but deliberately unused; REQ-UX-15's "one pattern per job" applied to code).
// As in `useErrorInbox`, importing this file has NO side effect: nothing scans until a
// component asks, because this is the app's DEFAULT route and every shell test would
// otherwise issue twenty requests.
//
// Unlike `useErrorInbox` there is no timer, no visibility listener and therefore no
// reference-counted start/stop: there is nothing to tear down, and the snapshot must
// SURVIVE unmount — a cache that cleared when the user navigated away would re-scan every
// collection on every return, which is the exact cost UC-X-02's own api note forbids.
// Concurrency is handled by holding the in-flight promise instead (see `runScan`).
//
// ── WHY THIS IS A BOUNDED SCAN (decision D4, documentation/ui-task-plan.md) ─────────────
// Two contract facts, verified in src/main/resources/openapi/ingest/openapi/openapi.yml —
// THIS gateway's request surface, not openapi_ss12000_version2_1_0.yaml. Both facts are
// about endpoints and query params, which is exactly what that file governs; see the
// header of src/api/params.ts for why it is NOT "the schema the gateway validates against":
//
//   1. There is NO count endpoint and no total field anywhere. Every count costs a walk
//      of the whole collection.
//   2. `/persons` declares only `nameContains`, `civicNo`, `eduPersonPrincipalName`,
//      `meta.created.*`, `meta.modified.*`, `limit`, `pageToken` — no `organisation`.
//      Persons cannot be organisation-scoped at all.
//
// So the product owner ruled: scan up to N pages per collection, compute over what was
// fetched, and NEVER claim readiness — only "no issues among the records checked", in the
// partial-view voice this app already speaks (RelatedEntitiesPanel's `relations.scope`,
// UC-PER-09's `scanScope`). Nothing is persisted: UC-MON-05 ruled out localStorage for the
// whole app and this module does not re-open it.
//
// ── WHY THE SPEC'S INCREMENTAL CRITERION IS MET DIFFERENTLY ─────────────────────────────
// UC-X-02 asks for `meta.modified.after` "incrementally against cached counts". That cannot
// maintain a CORRECT count: the query returns created-OR-updated records, so a new record
// cannot be told from an updated one without caching full id sets, and deletions never
// appear in it at all. The intent — do not re-scan everything on every visit — is met by a
// cheap STALENESS PROBE instead (`runProbe`): one `limit=1` question per collection, 5
// requests, which answers "your snapshot is out of date" and never pretends to recompute a
// number.
//
// ── ⚠ WHAT THE PROBE CANNOT SEE, AND WHY IT SAYS SO (UC-INF-33) ─────────────────────────
// The probe USED to ask `/deletedEntities?after=…` as a sixth request, precisely because a
// DELETION never appears in a `meta.modified` query. That call is gone: UC-INF-33 removed
// the deleted-entities UI (product ruling: "we don't need to handle deleted entities in the
// UI"), and the request could not have worked here anyway — the endpoint is expose-only by
// design (DeletedEntitiesVerticle.isDataIngestEnabled() returns false), so on the ingest
// gateway it answers 404 (UC-INF-28). In practice the probe therefore lost nothing: the
// question was already unanswerable.
//
// What it lost in PRINCIPLE is real and must not be swallowed: the probe can no longer
// detect deletions AT ALL. Ten records could be deleted and no `meta.modified` question
// would notice. So a probe that finds nothing may NOT report `fresh` — that would be a
// silent wrong answer, the worst kind this project ships. It reports `unchanged` instead:
// its own state, with its own copy (`dashboard.stalenessUnchanged`) naming exactly what was
// asked and what cannot be known. `fresh` is now reserved for the one case where it is
// literally true — a scan that just finished IS the current state. See `runProbe`.

import { computed, signal } from '@angular/core'
import { activities, duties, groups, organisations, persons } from '@/api'
import type { Activity, Duty, Group, GroupType, ListResponse, Organisation, Person } from '@/api'

// ---------------------------------------------------------------------------
// The bound, and what it costs
// ---------------------------------------------------------------------------

/**
 * Records asked for per page.
 *
 * Deliberately NOT `ENTITY_LIST_PAGE_SIZE` (50) — the same argument `useErrorInbox` makes
 * for `ERROR_POLL_LIMIT`. That constant is a RENDER page size for a list the user pages
 * through by hand; this one is interpolated into the honesty claim on the landing screen,
 * and re-tuning a table's page size must not silently rewrite what this page promises.
 * Larger than 50 because nobody reads these records: fewer round trips is the only thing
 * that matters here, and `limit` has no declared maximum (openapi.yml: `minimum: 1`).
 */
export const READINESS_PAGE_SIZE = 100

/**
 * Pages per collection. 4 × 100 = 400 records each, 20 GETs for the five collections.
 *
 * The number is a cost ceiling on the app's DEFAULT route — every user pays it on every
 * cold visit — traded against how much of a real school unit's data it covers. 400 covers
 * an ordinary school unit's groups, duties and activities outright and a good part of its
 * persons; a municipality-wide dataset it does not, and the UI says so rather than
 * pretending. Raising it raises the landing cost linearly and buys nothing that the
 * partial-view wording does not already handle honestly.
 */
export const READINESS_MAX_PAGES = 4

/** What the bound means in records, for the UI's scope sentence. */
export const READINESS_SCAN_BOUND = READINESS_PAGE_SIZE * READINESS_MAX_PAGES

/**
 * Ids per `POST /persons/lookup` batch, and how many batches flag (d) may spend.
 *
 * One request per chunk, never one per reference (REQ-API-01/03). The chunk is large
 * because the response is not paged — `LookupHandler.lookup` runs ONE Mongo `$in` and
 * answers `{data:[…]}` with no `pageToken` (verified in
 * src/main/java/…/common/handler/LookupHandler.java), so a chunk's answer is always
 * exhaustive and "absent from the response" always means "not in the database".
 */
export const READINESS_LOOKUP_CHUNK = 200
export const READINESS_LOOKUP_MAX_CHUNKS = 5
/** Distinct unverified person ids flag (d) will check before it gives up and says so. */
export const READINESS_LOOKUP_BOUND = READINESS_LOOKUP_CHUNK * READINESS_LOOKUP_MAX_CHUNKS

/**
 * The worst case this landing route costs, in requests: 5 collections × 4 pages, plus the
 * 5 lookup batches flag (d) may need. Pinned in the spec, because this is the default route
 * and an unbounded landing page is a bug even when every number on it is true.
 */
export const READINESS_MAX_REQUESTS = 5 * READINESS_MAX_PAGES + READINESS_LOOKUP_MAX_CHUNKS

/**
 * What a revisit costs instead: one `limit=1` probe per collection.
 *
 * Was 6 — the sixth was `/deletedEntities`, dropped by UC-INF-33. The number is pinned
 * because it is the whole justification for caching the snapshot, and because it dropping
 * is not free: see the probe's blind spot in the file header and `runProbe`.
 */
export const READINESS_PROBE_REQUESTS = 5

/**
 * Rows shown per flag before the list is cut off.
 *
 * §6.5 — "the dashboard leads with the issues-to-fix list" — is about SIGNAL, and 400
 * group names is not signal. The full count is always stated beside the heading, so the
 * cut never hides the size of the problem, only the tail of the list.
 */
export const READINESS_ISSUE_PREVIEW = 10

/**
 * The group types flag (a) considers, and the whole of its population rule.
 *
 * `GroupTypesEnum` is {Undervisning, Klass, Mentor, Provgrupp, Schema, Avdelning,
 * Personalgrupp, Övrigt}. Only ONE of them is the group a subject's national test is
 * delivered to:
 *
 *   Undervisning  — the teaching group a subject's test is delivered to.
 *
 * The other seven are excluded because flagging them would be NOISE, and a list of bogus
 * issues is worse than no list: `Klass` and `Provgrupp` are not what the test activity is
 * booked against (the product owner's ruling — the teaching group is), `Personalgrupp` is
 * staff, `Avdelning` is an organisational unit (and preschool, which sits no national
 * tests), `Schema` is a scheduling artifact, `Mentor` is pastoral rather than subject
 * teaching, and `Övrigt` is by definition unclassifiable — a flag cannot justify a
 * population it cannot describe.
 *
 * ⚠ This is a JUDGEMENT, not a contract fact. Nothing in openapi.yml says which group types
 * sit tests, so the rule is stated in the UI (`dashboard.flags.groupsWithoutTestActivity.
 * population`) for the operator to disagree with, rather than buried here.
 */
export const READINESS_TESTED_GROUP_TYPES: readonly GroupType[] = ['Undervisning']

// ---------------------------------------------------------------------------
// What a scan and a flag report
// ---------------------------------------------------------------------------

/** The five collections, as the UI names them in tiles and caveats. */
export type ReadinessCollection = 'organisations' | 'persons' | 'groups' | 'duties' | 'activities'

/** One collection's bounded read. `items` is dropped from the snapshot; this is not. */
export interface CollectionSummary {
  /** Records actually examined — NOT the limit asked for, and not a total. */
  examined: number
  /** The scan stopped with a `pageToken` still in hand: more records exist, unseen. */
  truncated: boolean
  /** The read threw. `examined` is 0 and that number means nothing — see `scanCollection`. */
  failed: boolean
}

/**
 * Why a flag is not being shown at all.
 *
 * The two reasons are kept apart because they say different things to the operator, and
 * because only one of them is about false positives:
 *   - `falsePositives` — the flag COULD be computed, but a truncated source would make it
 *     accuse records that are fine. Suppressed on purpose.
 *   - `failed` — a source read threw, so there is no answer to show at all.
 */
export type FlagWithheld = 'falsePositives' | 'failed'

/**
 * One readiness flag's answer.
 *
 * `items` is empty and `withheld` is null when the flag was computed and found nothing —
 * which is the ONLY state that may be reported as "no issues", and even then only
 * qualified by the scan bound. `partial` marks an answer that under-reports: it is honest
 * as far as it goes, and there may be more.
 */
export interface ReadinessFlag<T> {
  withheld: FlagWithheld | null
  items: T[]
  partial: boolean
  /** Which collections' truncation caused `withheld`/`partial`, for the UI's caveat. */
  causes: ReadinessCollection[]
  /**
   * Flag (d) only: the reference set was longer than `READINESS_LOOKUP_BOUND`, so some
   * referenced ids were never asked about.
   *
   * ⚠ Its OWN field rather than another entry in `causes`, because the two under-report for
   * DIFFERENT reasons and only one of them is about a collection. Folding it into `causes`
   * as `persons` would print "the persons were not read to the end" — which is FALSE in the
   * narrow case that makes this field necessary: a fully-read `/persons` plus more than
   * `READINESS_LOOKUP_BOUND` genuinely dangling references. A caveat that names the wrong
   * cause is the same species of error as the flag it is qualifying.
   */
  capped: boolean
}

/**
 * One reference to a person that `POST /persons/lookup` could not resolve, together with
 * the record that HOLDS it — which is where the operator goes to fix it, and therefore
 * what the row deep-links to. A discriminated union rather than an id pair so the view can
 * project each kind's own label without re-deriving which collection it came from.
 */
export type DanglingPersonReference =
  { personId: string; kind: 'duty'; duty: Duty } | { personId: string; kind: 'group'; group: Group }

/** A completed scan: what it saw, and what it concluded. */
export interface ReadinessSnapshot {
  /**
   * When the scan STARTED, not when it finished — this is the staleness probe's `after`
   * value, and a record modified while the scan was running must be reported as a change
   * we may have missed rather than silently fall between the two instants.
   */
  startedAt: Date
  counts: Record<ReadinessCollection, CollectionSummary>
  /** (a) Groups of a tested type with no activity carrying a `parentActivity`. */
  groupsWithoutTestActivity: ReadinessFlag<Group>
  /** (b) Activities with no `teachers[]`. */
  activitiesWithoutTeacher: ReadinessFlag<Activity>
  /** (c) Persons with neither an active enrolment nor a duty. */
  personsWithoutEnrolmentOrDuty: ReadinessFlag<Person>
  /** (d) Duty / membership references to a person id that does not resolve. */
  danglingPersonReferences: ReadinessFlag<DanglingPersonReference>
}

/**
 * Has the world moved since the snapshot?
 *
 * FOUR states, not three, and the two middle ones are the point (UC-INF-33):
 *   `fresh`     — the snapshot IS the current state. Only a just-finished scan earns this.
 *   `stale`     — the probe found a created or modified record. Re-scan.
 *   `unchanged` — the probe ran, found no creation or modification, and CANNOT SEE
 *                 DELETIONS. Weaker than `fresh` and deliberately not spelled `fresh`:
 *                 records may have been deleted and this answer would look identical.
 *   `unknown`   — the probe itself failed. We have no answer at all.
 *
 * ⚠ `unchanged` and `unknown` are NOT merged, although both fall short of `fresh`. They say
 * different things to the operator — one is "I asked and nothing had changed, but I could
 * not ask about deletions", the other is "I could not ask" — and this module's standing rule
 * is that a caveat naming the wrong cause is the same species of error as the wrong answer
 * it qualifies (see `ReadinessFlag.capped`).
 */
export type Staleness = 'fresh' | 'stale' | 'unchanged' | 'unknown'

// ---------------------------------------------------------------------------
// The bounded page walk
// ---------------------------------------------------------------------------

interface CollectionScan<T> extends CollectionSummary {
  items: T[]
}

/**
 * Walk at most `READINESS_MAX_PAGES` pages of one collection.
 *
 * ⚠ WHY NOT `iteratePages` / `accumulatePages` (src/api/paging.ts). Both exist and both
 * were read first. Neither can express this: they yield only `page.data`, so a caller that
 * stops early cannot tell "stopped because the cursor was exhausted" from "stopped because
 * I hit my bound" — and that distinction IS this feature's honesty claim. Widening those
 * helpers to hand out the cursor would change a shared primitive for one caller, so the
 * bounded walk lives here, where the bound is.
 *
 * A token-bearing fetch sends ONLY `{pageToken}` (correction C1, see
 * composables/useEntityList.ts for the full reasoning: `RequestHelper.queryParamsValid`
 * rejects a token only alongside the DATE params, so a filter sent with a token answers
 * 200 while `parseQueryOptions` silently OVERRIDES the token's own encoded query with it —
 * a corrupted page rather than an error). `fetchPage` is a closure per collection so that
 * rule is visible at each call site.
 *
 * A THROW DISCARDS the partial items. Keeping them would leave a half-read collection
 * looking like a complete small one to every flag that consumes it, and `failed` already
 * says the only true thing about it: we do not know what is in there.
 */
async function scanCollection<T>(
  fetchPage: (pageToken?: string) => Promise<ListResponse<T>>,
): Promise<CollectionScan<T>> {
  const items: T[] = []
  let pageToken: string | undefined
  let pages = 0

  try {
    do {
      const page = await fetchPage(pageToken)
      items.push(...page.data)
      pages += 1
      pageToken = page.pageToken ?? undefined
    } while (pageToken !== undefined && pages < READINESS_MAX_PAGES)
  } catch {
    return { items: [], examined: 0, truncated: false, failed: true }
  }

  return { items, examined: items.length, truncated: pageToken !== undefined, failed: false }
}

/** Drop the items; the snapshot keeps only what the tiles render. */
function summarise<T>(scan: CollectionScan<T>): CollectionSummary {
  return { examined: scan.examined, truncated: scan.truncated, failed: scan.failed }
}

// ---------------------------------------------------------------------------
// The four flags
// ---------------------------------------------------------------------------

/**
 * The single rule every flag's disclosure follows, so the four cannot drift apart:
 *
 *   a source read FAILED                        → withhold, reason `failed`
 *   a source truncation causes FALSE POSITIVES  → withhold, reason `falsePositives`
 *   a source truncation causes UNDER-REPORTING  → show it, marked `partial`
 *
 * The asymmetry is the whole point. Under-reporting hides a real problem, which the
 * operator can still find on the entity's own list screen; false positives accuse records
 * that are fine, and an operator who has been sent to three innocent records stops reading
 * the list — at which point the feature is worse than absent.
 */
function flag<T>(
  items: T[],
  blocking: ReadinessCollection[],
  falsePositive: ReadinessCollection[],
  underReporting: ReadinessCollection[],
  capped = false,
): ReadinessFlag<T> {
  if (blocking.length > 0) {
    return { withheld: 'failed', items: [], partial: false, causes: blocking, capped: false }
  }
  if (falsePositive.length > 0) {
    return {
      withheld: 'falsePositives',
      items: [],
      partial: false,
      causes: falsePositive,
      capped: false,
    }
  }
  return {
    withheld: null,
    items,
    // Both under-report, so both set `partial`; only `causes`/`capped` say which.
    partial: underReporting.length > 0 || capped,
    causes: underReporting,
    capped,
  }
}

/** Collections in `names` whose scan threw / was truncated — the `flag` inputs. */
function where(
  entries: [ReadinessCollection, CollectionSummary][],
  predicate: (summary: CollectionSummary) => boolean,
): ReadinessCollection[] {
  return entries.filter(([, summary]) => predicate(summary)).map(([name]) => name)
}

/**
 * (a) Groups of a tested type with no linked test activity.
 *
 * "Linked test activity" is decision D3's binding: an activity that references the group
 * AND carries a `parentActivity`. That is ALL this can check.
 *
 * ⚠ IT CANNOT CHECK THAT THE LINK IS REAL, and the reason is now SIMPLER than it was.
 * This note used to add correction C7 — "because the input MODE is not a stored fact, an
 * unresolvable `parentActivity` is indistinguishable from a dangling local reference" —
 * which presumed the field might name an activity in this database. It cannot: the id is
 * Skolverket's, defined in Skolverket's system, so NOTHING local can ever resolve it and
 * "does it resolve here?" is not a question with meaning. There is consequently no
 * resolvable/unresolvable distinction left for this check to reason about, and the code
 * below never asked for one — it tests PRESENCE only, and always did.
 *
 * What remains true is correction C6's half: `ActivitiesServiceImpl.
 * validateActivityRelationships` validates `groups` and `teachers[].duty` and NOT
 * `parentActivity`. The gateway does enforce the id's SHAPE (`format: "uuid"` via
 * object-reference.schema.json, verified live — a non-UUID is a 400), but nothing checks
 * that the id names a real Skolverket test. So a group counts as covered the moment
 * SOMETHING well-formed is in that field, and the UI says exactly that rather than
 * implying a verified Skolverket booking.
 */
function computeGroupsWithoutTestActivity(groupItems: Group[], activityItems: Activity[]): Group[] {
  const linked = new Set<string>()
  for (const activity of activityItems) {
    if (!activity.parentActivity?.id) continue
    for (const group of activity.groups) linked.add(group.id)
  }
  return groupItems.filter(
    (group) => READINESS_TESTED_GROUP_TYPES.includes(group.groupType) && !linked.has(group.id),
  )
}

/**
 * (c) Persons with neither an active enrolment nor a duty.
 *
 * ⚠ A `Person` does NOT distinguish student from staff — there is no such field in
 * openapi.yml. "Students with no enrolment" is therefore not directly computable, and
 * flagging every person without an enrolment would list the entire staff. The rule is
 * narrowed instead: a person who HOLDS A DUTY is staff, so only persons with no enrolment
 * AND no duty are flagged. It is stated in the UI so the number is interpretable.
 *
 * A CANCELLED enrolment does not count (UC-PER-08 sets `cancelled: true` precisely to end
 * one), so the test is "at least one enrolment that is not cancelled".
 */
function computePersonsWithoutEnrolmentOrDuty(personItems: Person[], dutyItems: Duty[]): Person[] {
  const holdsADuty = new Set<string>()
  for (const duty of dutyItems) {
    if (duty.person) holdsADuty.add(duty.person.id)
  }
  return personItems.filter(
    (person) =>
      !(person.enrolments ?? []).some((enrolment) => enrolment.cancelled !== true) &&
      !holdsADuty.has(person.id),
  )
}

/** Every person reference the scanned duties and groups carry, holder included. */
function collectPersonReferences(
  dutyItems: Duty[],
  groupItems: Group[],
): DanglingPersonReference[] {
  const references: DanglingPersonReference[] = []
  for (const duty of dutyItems) {
    // `person` is OPTIONAL on a Duty (§5: a role with no holder is a real record), and an
    // absent holder is not a dangling reference — there is nothing to dangle.
    if (duty.person) references.push({ personId: duty.person.id, kind: 'duty', duty })
  }
  for (const group of groupItems) {
    for (const membership of group.groupMemberships ?? []) {
      // UC-INF-80: `person` is OPTIONAL on a MEMBERSHIP too —
      // src/main/resources/schema/group-membership.schema.json declares no `required`
      // array — and the rule above applies unchanged: a membership that names nobody is
      // not a dangling reference, because there is nothing to dangle.
      if (membership.person) {
        references.push({ personId: membership.person.id, kind: 'group', group })
      }
    }
  }
  return references
}

/** What the batched existence check concluded. */
interface ReferenceCheck {
  /** References whose person id resolved to nothing. */
  dangling: DanglingPersonReference[]
  /** More unverified ids existed than `READINESS_LOOKUP_BOUND` allowed us to ask about. */
  capped: boolean
}

/**
 * (d) Resolve every referenced person id that the person scan did not already prove exists.
 *
 * ⚠ THIS MUST NOT BE A SET DIFFERENCE AGAINST THE PERSON SCAN. The scan is bounded, so
 * every person it never reached would read as "missing" — flag (d) computed that way is a
 * false-positive machine, and it is the one flag with an escape from the bound: the ids are
 * resolved through `POST /persons/lookup`, which is declared, batched (REQ-API-03) and
 * answers EXACTLY regardless of how deep the scan went.
 *
 * The person scan is still used, but only in the direction that is sound: an id the scan
 * DID see is proven to exist, so it needs no lookup. On a small dataset that removes the
 * whole candidate set and this costs ZERO requests. Note the consequence — a FAILED person
 * scan does not break this flag, it only makes it ask about more ids.
 *
 * The candidate list is capped so the landing route's cost stays bounded. Being cut short
 * can only make the flag miss a dangling reference, never invent one, so it is reported as
 * `partial` rather than withheld.
 *
 * Throws if a lookup fails — the caller turns that into `withheld: 'failed'`, because an
 * unanswered lookup means "we do not know", and treating unanswered as missing would
 * resurrect exactly the false positives this function exists to prevent.
 */
async function checkPersonReferences(
  references: DanglingPersonReference[],
  knownPersonIds: Set<string>,
): Promise<ReferenceCheck> {
  const candidates = [...new Set(references.map((reference) => reference.personId))].filter(
    (id) => !knownPersonIds.has(id),
  )
  const checked = candidates.slice(0, READINESS_LOOKUP_BOUND)

  const missing = new Set<string>()
  for (let offset = 0; offset < checked.length; offset += READINESS_LOOKUP_CHUNK) {
    const chunk = checked.slice(offset, offset + READINESS_LOOKUP_CHUNK)
    const found = await persons.lookup({ ids: chunk })
    const resolved = new Set(found.data.map((person) => person.id))
    for (const id of chunk) {
      if (!resolved.has(id)) missing.add(id)
    }
  }

  return {
    dangling: references.filter((reference) => missing.has(reference.personId)),
    capped: candidates.length > checked.length,
  }
}

// ---------------------------------------------------------------------------
// Singleton state. Declared, never started — nothing below runs at import time.
// ---------------------------------------------------------------------------

/** The last completed scan. Reassigned wholesale, never mutated. */
const snapshot = signal<ReadinessSnapshot | null>(null)
const scanning = signal(false)
const probing = signal(false)
const staleness = signal<Staleness>('unknown')
/** A scan is running; a second caller awaits it rather than doubling the request count. */
let scanInFlight: Promise<void> | null = null

/**
 * Run the whole scan and replace the snapshot.
 *
 * The five collections run CONCURRENTLY (their page walks are independent cursors) but each
 * collection's own pages are strictly sequential — a cursor cannot be parallelised. One
 * collection failing does not stop the others: each `scanCollection` catches its own read,
 * so a dead `/activities` still leaves the person and duty tiles true and flag (c) usable.
 */
async function runScan(): Promise<void> {
  if (scanInFlight) return scanInFlight

  const startedAt = new Date()
  scanning.set(true)

  scanInFlight = (async () => {
    try {
      // Each fetcher sends the FULL param set on page one and NOTHING but the token after
      // (correction C1). No `sortkey` — it is inert server-side (correction C2) and would
      // only be a param the gateway ignores. No filters at all, by design: with auth at a
      // reverse proxy the UI has no user→organisation binding to scope by (UC-INF-34), and
      // `/persons` declares no `organisation` param anyway.
      const [organisationScan, personScan, groupScan, dutyScan, activityScan] = await Promise.all([
        scanCollection<Organisation>((pageToken) =>
          pageToken
            ? organisations.list({ pageToken })
            : organisations.list({ limit: READINESS_PAGE_SIZE }),
        ),
        scanCollection<Person>((pageToken) =>
          pageToken ? persons.list({ pageToken }) : persons.list({ limit: READINESS_PAGE_SIZE }),
        ),
        scanCollection<Group>((pageToken) =>
          pageToken ? groups.list({ pageToken }) : groups.list({ limit: READINESS_PAGE_SIZE }),
        ),
        scanCollection<Duty>((pageToken) =>
          pageToken ? duties.list({ pageToken }) : duties.list({ limit: READINESS_PAGE_SIZE }),
        ),
        scanCollection<Activity>((pageToken) =>
          pageToken
            ? activities.list({ pageToken })
            : activities.list({ limit: READINESS_PAGE_SIZE }),
        ),
      ])

      const counts: Record<ReadinessCollection, CollectionSummary> = {
        organisations: summarise(organisationScan),
        persons: summarise(personScan),
        groups: summarise(groupScan),
        duties: summarise(dutyScan),
        activities: summarise(activityScan),
      }

      const entries = (names: ReadinessCollection[]) =>
        names.map((name) => [name, counts[name]] as [ReadinessCollection, CollectionSummary])
      const failedIn = (names: ReadinessCollection[]) =>
        where(entries(names), (summary) => summary.failed)
      const truncatedIn = (names: ReadinessCollection[]) =>
        where(entries(names), (summary) => summary.truncated)

      // (d) runs last because it is the only flag that spends further requests, and it must
      // not delay the four collection reads the other three need.
      const references = collectPersonReferences(dutyScan.items, groupScan.items)
      let referenceCheck: ReferenceCheck | null = null
      // Asking is pointless when a holder collection is missing — its result would be a
      // conclusion about half the references presented as a conclusion about all of them.
      if (!dutyScan.failed && !groupScan.failed) {
        try {
          referenceCheck = await checkPersonReferences(
            references,
            new Set(personScan.items.map((person) => person.id)),
          )
        } catch {
          referenceCheck = null
        }
      }

      snapshot.set({
        startedAt,
        counts,
        // (a) A truncated /activities can hide the very activity that links a group, so the
        // flag would accuse covered groups → suppressed. A truncated /groups only hides
        // groups → under-reports.
        groupsWithoutTestActivity: flag(
          computeGroupsWithoutTestActivity(groupScan.items, activityScan.items),
          failedIn(['groups', 'activities']),
          truncatedIn(['activities']),
          truncatedIn(['groups']),
        ),
        // (b) One collection, and truncating it can only hide activities.
        activitiesWithoutTeacher: flag(
          activityScan.items.filter((activity) => !activity.teachers?.length),
          failedIn(['activities']),
          [],
          truncatedIn(['activities']),
        ),
        // (c) A truncated /duties can hide the duty that proves a person is staff, so the
        // flag would list staff as students → suppressed. A truncated /persons under-reports.
        personsWithoutEnrolmentOrDuty: flag(
          computePersonsWithoutEnrolmentOrDuty(personScan.items, dutyScan.items),
          failedIn(['persons', 'duties']),
          truncatedIn(['duties']),
          truncatedIn(['persons']),
        ),
        // (d) Exact for every id it asked about, at any scan depth — so truncation of the
        // HOLDER collections only means fewer references were examined, never a wrong
        // verdict. An unanswered lookup is `failed`, never "missing".
        danglingPersonReferences: referenceCheck
          ? flag(
              referenceCheck.dangling,
              [],
              [],
              truncatedIn(['duties', 'groups']),
              // The id cap under-reports too, but for its own reason — see `capped`.
              referenceCheck.capped,
            )
          : {
              withheld: 'failed',
              items: [],
              partial: false,
              causes: failedIn(['duties', 'groups']),
              capped: false,
            },
      })

      // A fresh scan IS the current state, by definition — and this is the ONLY place
      // `fresh` is set. The probe can never earn it (see `Staleness`, UC-INF-33).
      staleness.set('fresh')
    } finally {
      scanning.set(false)
      scanInFlight = null
    }
  })()

  return scanInFlight
}

/**
 * The staleness probe — UC-X-02's third acceptance criterion, met as a question rather
 * than as arithmetic (decision D4).
 *
 * Five requests: `limit=1` + `meta.modified.after=<scan start>` per collection. A single
 * record coming back from any of them is enough — the probe answers "refresh", never "the
 * count is now N".
 *
 * ⚠ IT ASKS NOTHING ABOUT DELETIONS, and its verdict is worded accordingly. A DELETION never
 * appears in a `meta.modified` query, and the sixth request that used to cover that
 * (`/deletedEntities?after=…`) is gone with UC-INF-33 — the resource is expose-only and
 * answers 404 on this gateway (UC-INF-28), so it was answering nothing already. The
 * consequence is carried in the RESULT rather than hidden: no change found is `unchanged`,
 * never `fresh`, and the dashboard's copy for that state says which question was asked. Do
 * not "simplify" `unchanged` back to `fresh`; that turns ten deleted records into a screen
 * that quietly claims its snapshot still holds.
 *
 * ⚠ THE TIMESTAMP IS A FULL RFC 3339 INSTANT, and it must be. `after`,
 * `meta.created.before/after` and `meta.modified.before/after` are the six wire names
 * `RequestHelper.parseQueryOptions` runs `OffsetDateTime.parse` on, and anything it cannot
 * parse becomes a 400 (correction C3 — a bug that shipped in the organisation list).
 * `Date#toISOString()` already yields one (`…T10:00:00.000Z`), so this deliberately does
 * NOT go through `utils/queryDate.ts`: `startOfDayOffsetDateTime` exists to widen a
 * `<input type="date">` value to local midnight, and putting an instant through it would
 * throw away the time and re-probe from the start of the day.
 *
 * A failed probe leaves `unknown`, and NO toast — the same call `useErrorInbox` makes for
 * its background read. This runs unprompted on every revisit; a gateway outage must not
 * turn the landing route into a notification.
 */
async function runProbe(): Promise<void> {
  const current = snapshot()
  if (!current || probing()) return
  probing.set(true)

  const after = current.startedAt.toISOString()
  const probe = { limit: 1, 'meta.modified.after': after }

  try {
    const pages = await Promise.all([
      organisations.list(probe),
      persons.list(probe),
      groups.list(probe),
      duties.list(probe),
      activities.list(probe),
    ])

    const changed = pages.some((page) => page.data.length > 0)
    // Not `fresh` on the negative answer — `unchanged`. See the type and the note above.
    staleness.set(changed ? 'stale' : 'unchanged')
  } catch {
    // We do not know. Saying "unchanged" would be the dishonest reading and "stale" would
    // nag the user into a 20-request rescan on a network blip.
    staleness.set('unknown')
  } finally {
    probing.set(false)
  }
}

/**
 * Drop the session snapshot.
 *
 * The running app never calls this: the cache exists precisely to survive navigation, and
 * the user-facing way to get new data is the refresh action (`refresh`), which replaces the
 * snapshot rather than clearing it. It is exported, named and documented — instead of the
 * spec reaching into module internals — because a module singleton is otherwise carried
 * between tests in the same file, and a test that silently inherits the previous test's
 * snapshot passes for the wrong reason.
 */
export function clearReadinessSnapshot(): void {
  snapshot.set(null)
  staleness.set('unknown')
  scanning.set(false)
  probing.set(false)
  scanInFlight = null
}

/**
 * The readiness dashboard's state.
 *
 * ⚠ The snapshot is PER SESSION and lives only in memory. A reload re-scans; nothing is
 * written to localStorage, sessionStorage or a cookie (the position UC-MON-05 took and this
 * module does not re-open).
 *
 * D19 has since granted ONE narrow exception to that position, for the language setting
 * (src/i18n/index.ts), and it does not reach this module: a snapshot is computed from person,
 * duty and group RECORDS, and D19's scope leaves anything derived from records governed by
 * the original ruling.
 */
export function useReadinessScan() {
  /**
   * What a component calls on mount. First visit → the scan; every later visit → the cheap
   * probe against the cached snapshot, which is the whole point of caching it.
   */
  async function ensureLoaded(): Promise<void> {
    if (snapshot() === null) {
      await runScan()
      return
    }
    await runProbe()
  }

  return {
    // `asReadonly()` is SHALLOW (unlike Vue's deep `readonly()`), so every `Group` inside a
    // flag keeps its own type at the call site — the signal is unwritable from outside, and
    // nothing mutates a snapshot in place.
    snapshot: snapshot.asReadonly(),
    scanning: scanning.asReadonly(),
    staleness: staleness.asReadonly(),
    /** True while the first scan of the session is still running (nothing to show yet). */
    initialising: computed(() => scanning() && snapshot() === null),
    ensureLoaded,
    /** Re-scan from scratch — the screen's one primary action. */
    refresh: runScan,
  }
}

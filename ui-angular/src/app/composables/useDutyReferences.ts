// Reference-name resolution for duties (UC-DUT-01) — the UC-GRP-06 batch-lookup
// pattern applied TWICE, once per referenced entity type.
//
// WHY it is needed at all: a `Duty` has NO displayName of its own (§5). Its entire
// human identity is two ObjectReferences — `person` and `dutyAt` — and on the
// ingest gateway those usually arrive with `displayName` ABSENT, because
// `expandReferenceNames` is accepted but its handling is DEFERRED server-side
// (REQ-BE-02). Binding the embedded references alone would render a table of
// UUIDs, so — exactly as UC-GRP-06 resolves a group's roster — the names come from
// batch lookups once the rows are on screen:
//   ONE POST /persons/lookup        for the distinct `person.id` values, and
//   ONE POST /organisations/lookup  for the distinct `dutyAt.id` values.
// Two calls for a whole page whatever N is; never a per-row GET (REQ-API-01/03).
// `expandReferenceNames=true` is deliberately NOT sent anywhere — it is the path
// that does not work on ingest; these lookups are the real one.
//
// ⚠ CONTRACT FACTS the code below depends on (the same three as UC-GRP-06):
//   - the lookup response is UNPAGED (the gateway emits `{data:[…]}` with no
//     `pageToken`), so ONE call returns the whole batch: we deliberately do not
//     chunk the ids and there is no page loop;
//   - the server merges + de-duplicates by id and SILENTLY OMITS ids it cannot
//     resolve, so the result is NOT 1:1 with the request (see isPersonMissing);
//   - only §7.1 standard params may be sent (REQ-API-00) — `{ids}` is the
//     documented body and no query param is needed.
//
// Shared by the duties LIST (useDutiesList) and the duty DETAIL view so both
// screens have ONE resolution precedence and ONE degradation story.

import { computed, signal } from '@angular/core'
import { organisations, persons } from '@/api'
import type { Duty, ObjectReference, Organisation, Person } from '@/api'
import { maskCivicNo, personFullName } from '@/utils/format'

/** Distinct, defined ids in this batch that no SUCCESSFUL lookup asked about yet. */
function unasked(ids: (string | undefined)[], asked: Set<string>): string[] {
  const distinct = new Set(ids.filter((id): id is string => Boolean(id)))
  return [...distinct].filter((id) => !asked.has(id))
}

function byId<T extends { id: string }>(items: T[]): Record<string, T> {
  const map: Record<string, T> = {}
  for (const item of items) map[item.id] = item
  return map
}

export function useDutyReferences() {
  /** Looked-up records, keyed by id. Read-only enrichment, never sent back. */
  const personById = signal<Record<string, Person>>({})
  const organisationById = signal<Record<string, Organisation>>({})

  /**
   * Ids a SUCCESSFUL lookup has already asked about, per entity type. This is what
   * scopes the call count to a PAGE rather than to a row or to the full accumulated
   * set: `resolve()` asks only about ids it has never asked about, so "load more"
   * looks up the NEW page's ids and nothing else, and a re-query (filter/sort
   * change) never re-asks about an id it already holds.
   *
   * Deliberately the ASKED set, not the RESOLVED set: the endpoint omits ids it
   * cannot resolve, and an omitted id must neither be re-requested by every later
   * page nor pass for an ordinary reference (see isPersonMissing). Ids from a
   * FAILED lookup are NOT recorded, so the next resolve() retries them for free.
   */
  const askedPersonIds = signal<Set<string>>(new Set())
  const askedOrganisationIds = signal<Set<string>>(new Set())

  /**
   * Outstanding lookups. `loading` is DERIVED from the count rather than being a
   * flag any single resolve() sets and clears, because overlapping resolves share
   * it: a flag assigned by whichever call happens to finish last is wrong whenever
   * two are in flight, and a flag cleared only on a non-early-return path can be
   * stranded true forever. A counter cannot be stranded — every increment has a
   * matching decrement in a `finally`.
   */
  const inFlight = signal(0)
  const loading = computed(() => inFlight() > 0)

  /**
   * Per-entity-type failure, so the quiet notice tracks what is ACTUALLY still
   * unresolved. Deliberately NOT reset at the top of resolve(): a call that finds
   * nothing new to ask about issues no request and therefore learns nothing, so it
   * must not clear a notice that is still true. Each flag is cleared only by a
   * SUCCESSFUL lookup for that same type — the one event that disproves it.
   *
   * "A SUCCESSFUL lookup for that same type" excludes the EMPTY-BATCH case, which is
   * why the clears in lookupBatches are guarded rather than unconditional: an empty
   * batch settles `fulfilled` from lookupPersons'/lookupOrganisations' OWN early
   * return, having issued no request and learned nothing. lookupBatches' early return
   * only catches the pass where BOTH batches are empty, so an empty batch does reach
   * the fulfilled branch whenever the other type has ids to ask about.
   */
  const personLookupFailed = signal(false)
  const organisationLookupFailed = signal(false)
  /** Quiet inline notice: an enrichment call failed, the rows still render. */
  const failed = computed(() => personLookupFailed() || organisationLookupFailed())

  async function lookupPersons(ids: string[]): Promise<Person[]> {
    if (ids.length === 0) return []
    const page = await persons.lookup({ ids })
    return page.data
  }

  async function lookupOrganisations(ids: string[]): Promise<Organisation[]> {
    if (ids.length === 0) return []
    const page = await organisations.lookup({ ids })
    return page.data
  }

  /**
   * Resolve the references of `duties` — AT MOST one call per entity type, for the
   * ids this batch adds. Call it after a page has been applied to state (never
   * from inside the list's `fetchPage`, or the core's speculative prefetch would
   * buy lookups for a page the user may never see).
   *
   * ⚠ There is deliberately NO monotonic stale-request guard here, unlike the lists
   * (REQ-UX-05) and UC-GRP-06's roster. The guard exists to stop a slow response
   * from a PREVIOUS query clobbering the rows now on screen — and it is load-bearing
   * there because the roster REPLACES a map scoped to one group, so a late reply
   * really can populate group Y with group X's members. These two maps are different
   * in kind: they are an append-only cache keyed by ENTITY ID, merged rather than
   * replaced, and an id's meaning never changes — `p1` is the same person under
   * every query. So a late result can only ADD correct entries; it cannot mislabel a
   * row belonging to the current query, which is the only harm a guard would prevent.
   * Keeping one would have thrown away correct, still-needed names for nothing.
   *
   * (Two overlapping resolves can ask about the same id, since `asked*` is written
   * only at settle time. That predates this change, is idempotent — a repeated read
   * merged into an id-keyed map — and costs at worst one redundant lookup, so it is
   * not worth reservation bookkeeping.)
   */
  async function resolve(duties: Duty[]): Promise<void> {
    await lookupBatches(
      unasked(
        duties.map((duty) => duty.person?.id),
        askedPersonIds(),
      ),
      unasked(
        duties.map((duty) => duty.dutyAt.id),
        askedOrganisationIds(),
      ),
    )
  }

  /**
   * Persons only — for a screen where the duties' `dutyAt` is ALREADY known.
   *
   * UC-ORG-05's duties panel is that screen: it lists `GET /duties?organisation={id}`,
   * so every row's `dutyAt` IS the organisation whose page the user is on. Asking
   * `organisations/lookup` about it would spend a request to learn a name already in the
   * `<h1>` above the panel. This is the same code path as `resolve` with an empty
   * organisation batch (`lookupOrganisations([])` issues no request), so the precedence,
   * the asked-registry, the in-flight counter and the no-toast rule are shared verbatim
   * rather than reimplemented — the panel does NOT get a second resolution path.
   */
  async function resolvePersons(duties: Duty[]): Promise<void> {
    await lookupBatches(
      unasked(
        duties.map((duty) => duty.person?.id),
        askedPersonIds(),
      ),
      [],
    )
  }

  /**
   * Organisations only — the exact mirror of `resolvePersons`, for a screen where the
   * duties' `person` is ALREADY known.
   *
   * UC-PER-09's duties panel is that screen: it lists `GET /duties?person={id}`, so every
   * row's `person` IS the person whose page the user is on, and asking `persons/lookup`
   * about them would spend a request to learn the name already in the `<h1>` — while the
   * name the rows actually need is their `dutyAt` (see `dutyRowForPerson` in
   * composables/useRelationRows.ts). Same code path as `resolve` with an empty person
   * batch (`lookupPersons([])` issues no request), so the precedence, the asked-registry,
   * the in-flight counter and the no-toast rule are shared verbatim rather than
   * reimplemented — the person screen does NOT get a second resolution path.
   */
  async function resolveOrganisations(duties: Duty[]): Promise<void> {
    await lookupBatches(
      [],
      unasked(
        duties.map((duty) => duty.dutyAt.id),
        askedOrganisationIds(),
      ),
    )
  }

  /** The shared pass all three entry points run: AT MOST one lookup per non-empty batch. */
  async function lookupBatches(personIds: string[], organisationIds: string[]): Promise<void> {
    // Nothing new on this page → ZERO calls (an empty page, a page whose
    // references an earlier page already resolved, or a duty that failed to load).
    // Note this returns WITHOUT touching `inFlight` or the failure flags: a call
    // that issues no request must not report loading, and must not clear a notice.
    if (personIds.length === 0 && organisationIds.length === 0) return

    inFlight.update((n) => n + 1)
    try {
      // Settled independently: one collection failing must not cost us the other's
      // names — they are two separate reads.
      const [personResult, organisationResult] = await Promise.allSettled([
        lookupPersons(personIds),
        lookupOrganisations(organisationIds),
      ])

      if (personResult.status === 'fulfilled') {
        personById.set({ ...personById(), ...byId(personResult.value) })
        askedPersonIds.set(new Set([...askedPersonIds(), ...personIds]))
        // Only a batch that actually WENT OUT can disprove the notice. An empty
        // `personIds` is `fulfilled` without a request (see the flags' docblock), and it
        // reaches here on every mixed pass: resolvePersons/resolveOrganisations always
        // pass [] for the other type, and resolve() does too whenever one type's ids
        // are all already asked about while the other's are not.
        if (personIds.length > 0) personLookupFailed.set(false)
      } else {
        // DECISION: no `presentError` here, so NO error toast — the same call the
        // UC-GRP-06 roster makes. This is secondary enrichment: the duties are
        // already on screen with working links, so a toast would overstate a
        // degraded read and pull attention off a page that still works. The quiet
        // inline notice says what is missing instead (REQ-UX-06).
        personLookupFailed.set(true)
      }

      if (organisationResult.status === 'fulfilled') {
        organisationById.set({ ...organisationById(), ...byId(organisationResult.value) })
        askedOrganisationIds.set(new Set([...askedOrganisationIds(), ...organisationIds]))
        // Same guard, mirrored — see the person branch above.
        if (organisationIds.length > 0) organisationLookupFailed.set(false)
      } else {
        organisationLookupFailed.set(true)
      }
    } finally {
      // Unconditional, so `loading` can never strand true — the whole point of
      // counting rather than flagging.
      inFlight.update((n) => n - 1)
    }
  }

  /**
   * The ONE resolution path for a reference's display label, most trustworthy
   * source first — UC-GRP-06's precedence, minus its step for names picked in the
   * current session (these screens have no picker: create/edit is UC-DUT-02/03):
   *
   *   1. the lookup result — the authoritative, freshest record;
   *   2. `displayName` embedded by the server (the EXPOSE read path /
   *      `expandReferenceNames`; usually absent on ingest, REQ-BE-02);
   *   3. the raw id — last resort, so a cell or chip is never blank.
   */
  function personLabel(reference: ObjectReference): string {
    const detail = personById()[reference.id]
    return (detail && personFullName(detail)) || reference.displayName || reference.id
  }

  function organisationLabel(reference: ObjectReference): string {
    const detail = organisationById()[reference.id]
    return detail?.displayName || reference.displayName || reference.id
  }

  /**
   * Quiet disambiguator for a person: the ALWAYS-masked personnummer, the same
   * treatment the persons list, the picker and the group roster give it (REQ-UX-09
   * — the raw value never reaches the DOM; there is no reveal control outside
   * UC-PER-02).
   *
   * Empty when the lookup gave us no Person: `maskCivicNo(undefined, …)` returns
   * the fully-masked placeholder, and a row of bullets that actually means "we know
   * nothing about this person" is noise rather than a disambiguator.
   */
  function personCivicNo(reference: ObjectReference): string {
    const detail = personById()[reference.id]
    if (!detail) return ''
    return maskCivicNo(detail.civicNo?.value, detail.securityMarking)
  }

  /**
   * A reference the lookup was asked about but did not return — the record is gone
   * (deleted), since the endpoint silently omits ids it cannot resolve. Marked
   * explicitly so a dangling reference never passes for an ordinary one.
   *
   * Deliberately narrow: a FAILED lookup says nothing about any individual id (the
   * page-level notice covers that), and a reference never asked about is not
   * "missing".
   */
  function isPersonMissing(reference: ObjectReference): boolean {
    return askedPersonIds().has(reference.id) && !personById()[reference.id]
  }

  function isOrganisationMissing(reference: ObjectReference): boolean {
    return askedOrganisationIds().has(reference.id) && !organisationById()[reference.id]
  }

  /**
   * Name-line loading affordance (REQ-UX-20), limited to a reference where nothing
   * better than the raw id is known yet: a label that already has an embedded name
   * must not flicker into a skeleton and back while the lookup is in flight.
   */
  function isPersonNamePending(reference: ObjectReference): boolean {
    if (!loading()) return false
    return !personById()[reference.id] && !reference.displayName
  }

  function isOrganisationNamePending(reference: ObjectReference): boolean {
    if (!loading()) return false
    return !organisationById()[reference.id] && !reference.displayName
  }

  return {
    // state
    loading,
    failed,
    // actions
    resolve,
    resolvePersons,
    resolveOrganisations,
    // display
    personLabel,
    organisationLabel,
    personCivicNo,
    isPersonMissing,
    isOrganisationMissing,
    isPersonNamePending,
    isOrganisationNamePending,
  }
}

// Reference-name resolution for activities (UC-ACT-01) — the same batch-lookup
// pattern `useDutyReferences` documents (itself UC-GRP-06 applied per referenced
// entity type), extended by the one thing no other screen needs: a CHAINED second
// hop.
//
// WHY a sibling composable rather than reusing/extending useDutyReferences:
//   - SHAPE. A duty references ONE person and ONE organisation; an activity
//     references a COLLECTION per row (`groups[]`, `teachers[]`) plus one
//     organisation, so every label helper takes a different argument and the id
//     harvesting is a flatMap, not a map.
//   - THE CHAIN. `teachers` is `DutyAssignment[]` and a `DutyAssignment` is
//     `{ duty }` — a reference to a DUTY, not to a person. Naming a teacher is
//     therefore TWO SEQUENTIAL hops: duties.lookup → the distinct `person.id` of
//     those duties → persons.lookup. Nothing in the duty composable expresses a
//     dependent second hop, and bolting one on would change the meaning of its
//     `resolve()` for the three duty screens whose tests must keep passing
//     unchanged.
//   - COST SPLIT. This screen resolves DIFFERENT sets on its two pages (see
//     `resolveOrganisations` vs `resolveAll`); the duty composable has one pass.
// What is deliberately NOT duplicated is the SEMANTICS: the precedence, the
// asked-registry, the in-flight counter, the per-type failure flags and the
// no-toast rule below are the duty composable's, kept identical so the two screens
// degrade the same way. A single shared abstraction over both is a plausible next
// step once a third entity needs collection resolution — it is not this task's
// (extraction on the rule of two/three, and the duty tests must not move).
//
// ⚠ CONTRACT FACTS the code below depends on:
//   - reference `displayName`s are usually ABSENT on ingest (`expandReferenceNames`
//     is accepted but its handling is DEFERRED server-side, REQ-BE-02), so binding
//     the embedded references alone would render UUIDs. These lookups are the real
//     path; `expandReferenceNames=true` is deliberately sent NOWHERE;
//   - the lookup response is UNPAGED (`{data:[…]}`, no `pageToken`), so ONE call
//     returns the whole batch: the ids are deliberately NOT chunked and there is no
//     page loop;
//   - the server merges + de-duplicates by id and SILENTLY OMITS ids it cannot
//     resolve, so the result is NOT 1:1 with the request (see `isMissing`);
//   - only §7.1 standard params may be sent (REQ-API-00) — `{ids}` is the
//     documented body and no query param is needed.
//
// Shared by the activities LIST (useActivitiesList) and the activity DETAIL view so
// both screens have ONE resolution precedence and ONE degradation story.

import { computed, signal } from '@angular/core'
import { t, te } from '@/i18n'
import { duties, groups, organisations, persons } from '@/api'
import type {
  Activity,
  Duty,
  DutyAssignment,
  Group,
  GroupType,
  ObjectReference,
  Organisation,
  Person,
} from '@/api'
import { referenceSlot } from './referenceSlot'
import { enumLabel } from '@/utils/enumLabel'
import { personFullName } from '@/utils/format'

export function useActivityReferences() {
  // `t` for the ONE step of the teacher precedence that is not a stored name: the
  // dutyRole LABEL (REQ-UX-13). It has to live here, next to the rest of the
  // precedence, or the "name a teacher" rule would be split between composable and
  // template — and a reference-resolution helper that can return a UUID but not the
  // human string it already holds would be the wrong trade.
  //
  // The composer is kept whole because that ONE step goes through `enumLabel`, which
  // needs `te()` as well — see utils/enumLabel.ts (UC-INF-45).
  const i18n = { t, te }

  // One slot per referenced entity type — the id-keyed cache, the asked-registry and
  // the failure flag `useDutyReferences` spells out once per type. Activities need
  // THREE of them (organisations, groups, duties) plus the chained persons hop, so
  // that bookkeeping is expressed ONCE and instantiated four times.
  //
  // ⚠ THERE IS NO ACTIVITY SLOT, and that is a contract fact rather than an omission.
  // The only activity→activity reference is `parentActivity`, whose id is issued by
  // Skolverket and names nothing in this database (`activity.schema.json` types it as
  // an objectReference, but the value is an external system's identifier). Resolving
  // it against `POST /activities/lookup` could only ever miss, so the call is not made
  // and no slot exists to hold the answer.
  //
  // ⚠ IT NO LONGER LIVES HERE. `referenceSlot` moved to composables/referenceSlot.ts
  // UNCHANGED (UC-INF-48) once a second consumer appeared — `useOrganisationNames`,
  // which gave the group and person detail screens the same lookup-first precedence
  // this file documents below, in place of the embedded-only rule that rendered a raw
  // UUID whenever the server had embedded no `displayName`. Nothing about these five
  // slots' behaviour changed with the move.
  const organisationSlot = referenceSlot<Organisation>((ids) => organisations.lookup({ ids }))
  const groupSlot = referenceSlot<Group>((ids) => groups.lookup({ ids }))
  const dutySlot = referenceSlot<Duty>((ids) => duties.lookup({ ids }))
  const personSlot = referenceSlot<Person>((ids) => persons.lookup({ ids }))

  /**
   * Outstanding passes. `loading` is DERIVED from the count rather than being a flag
   * any single pass sets and clears, because overlapping passes share it: a flag
   * assigned by whichever call happens to finish last is wrong whenever two are in
   * flight, and a flag cleared only on a non-early-return path can be stranded true
   * forever. A counter cannot be stranded — every increment has a matching decrement
   * in a `finally`. It is held across BOTH hops of the teacher chain, so a teacher
   * name counts as pending until the persons lookup has had its chance too.
   */
  const inFlight = signal(0)
  const loading = computed(() => inFlight() > 0)

  /** Quiet inline notice: an enrichment call failed, the rows/chips still render. */
  const failed = computed(
    () =>
      organisationSlot.failed() || groupSlot.failed() || dutySlot.failed() || personSlot.failed(),
  )

  function dutyIdsOf(list: Activity[]): string[] {
    return list.flatMap((activity) => (activity.teachers ?? []).map((teacher) => teacher.duty.id))
  }

  /**
   * The ONE resolution pass. Each batch is AT MOST one call, for the ids that batch
   * adds, and the three independent ones go out together. `Promise.all` is safe here
   * precisely because `fetch` never rejects — every slot turns its own failure into
   * its own flag — so nothing short-circuits and one batch failing never costs us
   * another's names.
   *
   * ⚠ There is deliberately NO monotonic stale-request guard here, for the reason
   * useDutyReferences spells out: these maps are an append-only cache keyed by
   * ENTITY ID, merged rather than replaced, and an id's meaning never changes — so a
   * late result can only ADD correct entries, never mislabel a row belonging to the
   * current query. (The UC-GRP-06 roster does need one: it REPLACES a map scoped to
   * one group.)
   */
  async function run(batch: {
    organisations?: string[]
    groups?: string[]
    duties?: string[]
    /** ALL duty ids on the activities, asked-about or not — see hop 2 below. */
    allDuties?: string[]
  }): Promise<void> {
    const organisationIds = organisationSlot.pending(batch.organisations ?? [])
    const groupIds = groupSlot.pending(batch.groups ?? [])
    const dutyIds = dutySlot.pending(batch.duties ?? [])

    // Nothing new → ZERO calls (an empty page, a page whose references an earlier
    // page already resolved, or an activity that failed to load). Returns WITHOUT
    // touching `inFlight`: a pass that issues no request must not report loading.
    if (!organisationIds.length && !groupIds.length && !dutyIds.length) {
      return
    }

    inFlight.update((n) => n + 1)
    try {
      // HOP 1 — the three independent batches, in parallel.
      await Promise.all([
        organisationSlot.fetch(organisationIds),
        groupSlot.fetch(groupIds),
        dutySlot.fetch(dutyIds),
      ])

      // HOP 2 — the teacher chain. It CANNOT start before hop 1 returns: a teacher
      // is a reference to a duty, and only the Duty record names the person to look
      // up. The person ids come from every duty we now HOLD for these teachers (not
      // just the ones this pass fetched), so a persons hop that failed earlier is
      // retried by the next pass instead of being stranded.
      const heldDuties = (batch.allDuties ?? [])
        .map((id) => dutySlot.byId()[id])
        .filter((duty): duty is Duty => Boolean(duty))
      await personSlot.fetch(personSlot.pending(heldDuties.map((duty) => duty.person?.id)))
    } finally {
      // Unconditional, so `loading` can never strand true — the whole point of
      // counting rather than flagging.
      inFlight.update((n) => n - 1)
    }
  }

  /**
   * The LIST pass: the `organisation` reference only, ONE call for a whole page.
   *
   * The group/teacher NAMES are deliberately not resolved here. The acceptance
   * criterion asks for them when an activity is OPENED, and a teacher costs two
   * SEQUENTIAL round trips — paying that on every page, and again on every "load
   * more", would double a list page's latency for names the list does not show
   * (it shows counts). See ActivityListView.
   */
  async function resolveOrganisations(list: Activity[]): Promise<void> {
    await run({ organisations: list.map((activity) => activity.organisation.id) })
  }

  /**
   * The DETAIL pass: everything the acceptance criterion names — `organisation`,
   * `groups`, `teachers` (both hops) — so no chip on that screen can fall back to a
   * UUID.
   *
   * ⚠ `parentActivity` IS DELIBERATELY NOT RESOLVED, and this used to add a fifth
   * batch (`POST /activities/lookup`) for exactly that. Its id is Skolverket's, so it
   * names no record in this database and the lookup could only ever come back empty —
   * a request per activity page whose answer was guaranteed to be "no". The detail
   * screen prints the id itself instead; see activity-detail-view.ts.
   */
  async function resolveAll(list: Activity[]): Promise<void> {
    const allDuties = dutyIdsOf(list)
    await run({
      organisations: list.map((activity) => activity.organisation.id),
      groups: list.flatMap((activity) => activity.groups.map((group) => group.id)),
      duties: allDuties,
      allDuties,
    })
  }

  // -------------------------------------------------------------------------
  // Display — the ONE resolution path for a reference's label, most trustworthy
  // source first (useDutyReferences' precedence):
  //   1. the lookup result — the authoritative, freshest record;
  //   2. `displayName` embedded by the server (the EXPOSE read path /
  //      `expandReferenceNames`; usually absent on ingest, REQ-BE-02);
  //   3. the raw id — last resort, so a cell or chip is never blank.
  // -------------------------------------------------------------------------

  function organisationLabel(reference: ObjectReference): string {
    return (
      organisationSlot.byId()[reference.id]?.displayName || reference.displayName || reference.id
    )
  }

  function groupLabel(reference: ObjectReference): string {
    return groupSlot.byId()[reference.id]?.displayName || reference.displayName || reference.id
  }

  /**
   * The resolved group's `groupType`, or undefined while the lookup is in flight, failed,
   * or omitted the id. D34 — the activity edit form reads this to refuse a save that
   * keeps a group of any other type than `Undervisning` linked. An `ObjectReference`
   * carries no type, so the lookup is the only place it can come from.
   */
  function groupTypeOf(reference: ObjectReference): GroupType | undefined {
    return groupSlot.byId()[reference.id]?.groupType
  }

  /**
   * A teacher's label. `teachers[]` holds references to DUTIES, so the same
   * precedence needs a step for each thing the two hops might have produced:
   *   1. the Person from hop 2 — the actual teacher's name;
   *   2. the `displayName` embedded on the resolved duty's `person` reference;
   *   3. the resolved duty's dutyRole LABEL — not a name, but a true and human
   *      statement about the record (what the duty picker already falls back to),
   *      and the reason a duty that resolved without a nameable person still reads
   *      as something rather than as a UUID;
   *   4. the `displayName` embedded on the duty reference itself;
   *   5. a plain "unknown teacher" — NOT the raw duty id.
   *
   * Step 5 is where this precedence deliberately differs from the organisation/group
   * one, which ends at the id. Those references' ids at least identify a record the
   * reader can look up; a teacher chip's id belongs to a DUTY, so printing it would
   * put a UUID where a person's name is expected — meaningless to the reader, and
   * indistinguishable from a real label. The id is still reachable: it is the chip's
   * link target, and the marker beside it (`teacherIssue`) says WHY there is no name.
   */
  function teacherLabel(assignment: DutyAssignment): string {
    const duty = dutySlot.byId()[assignment.duty.id]
    if (duty) {
      const person = duty.person ? personSlot.byId()[duty.person.id] : undefined
      if (person) return personFullName(person)
      if (duty.person?.displayName) return duty.person.displayName
      // Step 3 via `enumLabel` (UC-INF-45): the role came off the wire and
      // duty.schema.json puts no enum on it, so an unknown value must degrade to the
      // raw role — a chip reading `duties.dutyRole.<value>` would be worse than the
      // UUID this precedence exists to avoid.
      return enumLabel(i18n, 'duties.dutyRole', duty.dutyRole)
    }
    return assignment.duty.displayName || t('activities.detail.teachers.unknown')
  }

  /**
   * Why a teacher chip cannot show a person's name, or null when it can. Three
   * distinct honest answers, because collapsing them would either hide a dangling
   * reference or accuse the data of something that is not true:
   *   - 'duty'     — the duties lookup was asked about this id and omitted it: the
   *                  duty record is gone, so nothing about it can be shown;
   *   - 'noPerson' — we HOLD the duty and it has no `person` at all: a role with no
   *                  incumbent is a legal record (§5), not a failure;
   *   - 'person'   — we hold the duty and its person reference, but the persons
   *                  lookup omitted that id: the person record is gone.
   */
  function teacherIssue(assignment: DutyAssignment): 'duty' | 'noPerson' | 'person' | null {
    const duty = dutySlot.byId()[assignment.duty.id]
    if (!duty) return dutySlot.isMissing(assignment.duty.id) ? 'duty' : null
    if (!duty.person) return 'noPerson'
    return personSlot.isMissing(duty.person.id) ? 'person' : null
  }

  function isOrganisationMissing(reference: ObjectReference): boolean {
    return organisationSlot.isMissing(reference.id)
  }

  function isGroupMissing(reference: ObjectReference): boolean {
    return groupSlot.isMissing(reference.id)
  }

  /**
   * Name-line loading affordance (REQ-UX-20), limited to a reference where nothing
   * better than the raw id is known yet: a label that already has an embedded name
   * must not flicker into a skeleton and back while the lookup is in flight.
   */
  function isOrganisationNamePending(reference: ObjectReference): boolean {
    if (!loading()) return false
    return !organisationSlot.byId()[reference.id] && !reference.displayName
  }

  function isGroupNamePending(reference: ObjectReference): boolean {
    if (!loading()) return false
    return !groupSlot.byId()[reference.id] && !reference.displayName
  }

  /** Pending across BOTH hops: holding the duty but not yet its person is mid-chain. */
  function isTeacherNamePending(assignment: DutyAssignment): boolean {
    if (!loading()) return false
    const duty = dutySlot.byId()[assignment.duty.id]
    if (!duty) return !assignment.duty.displayName
    // Settled by the duty record itself: there is no person to wait for.
    if (!duty.person) return false
    return !personSlot.byId()[duty.person.id] && !duty.person.displayName
  }

  return {
    // state
    loading,
    failed,
    // actions
    resolveOrganisations,
    resolveAll,
    // display
    organisationLabel,
    groupLabel,
    groupTypeOf,
    teacherLabel,
    teacherIssue,
    isOrganisationMissing,
    isGroupMissing,
    isOrganisationNamePending,
    isGroupNamePending,
    isTeacherNamePending,
  }
}

// Per-endpoint query-parameter types (UC-INF-03, REQ-API-00 §7.1).
//
// Each list endpoint accepts ONLY the params THIS GATEWAY DECLARES for it. There is
// deliberately no free-form passthrough — invented params (no `?q=`, no `?groupId=`)
// cannot be expressed through these types. Property names are the EXACT wire names, so
// dotted keys (`meta.modified.after`) are quoted string keys serialized verbatim.
//
// ── WHICH FILE IS "THE CONTRACT": TWO CONTRACTS, TWO FILES ──────────────────────────
// This repo has two machine-readable sources and they govern DIFFERENT halves of the
// API, so the phrase "the schema the gateway validates against" belongs to exactly one
// of them. Comments across src/ cite both files; read every such citation against this.
//
//   src/main/resources/openapi/ingest/openapi/openapi.yml governs the REQUEST SURFACE —
//   which endpoints exist and which QUERY PARAMS each one accepts. Nothing checks a
//   request against it at runtime (it is the file that DESCRIBES), but for the request
//   surface it is still THIS gateway's own contract, which is why this file reads it
//   rather than the standard.
//
//   src/main/resources/schema/*.schema.json governs BODY VALIDATION ON WRITE. A body
//   really is run through these and really is rejected with 400 (C9/C10), so "the schema
//   the gateway validates against" names THESE files and only these. The scope is narrow
//   and worth knowing: common/ValidationHandlerFactory.java runs the validator for POST
//   and PUT only, so GET and DELETE bodies go unvalidated.
//
// The limit of that second rule — it is a rule about WRITES. A field never sent on write
// (`readOnly`, or one the server stamps itself) is never exercised by a JSON schema, so
// the schema is not its authority either; the runtime truth is then the Java.
// `ObjectReference.displayName` is the proof, and api/types.ts carries the
// DO-NOT-RENAME warning about it.
//
// So: cite the yml for endpoints and query params, the JSON schema for write-body
// fields, and the Java for what the server stamps or serialises.
//
// ── WHY A SENDABLE FILTER IS NOT THE SAME AS A §7.1 FILTER ──────────────────────────
// §7.1 is the standard. This gateway's own contract for QUERY PARAMS is
// src/main/resources/openapi/ingest/openapi/openapi.yml — the right source for this
// question, per the section above — and that file declares FEWER query params than the
// standard allows.
//
// A param that is valid §7.1 but undeclared there is NOT rejected: an unrecognised
// param falls through `RequestHelper.parseQueryOptions`' `default:` branch and is
// SILENTLY IGNORED, so the gateway answers with the UNFILTERED collection while the
// caller believes it filtered. That is worse than a 400 — nothing looks wrong, and a
// screen presents every record in a collection as one record's relations (the failure
// mode correction C4 caught in UC-PER-09's spec). Measured live against the running
// gateway: `GET /groups?nameContains=Zzzzzzzz` returns every group in the database
// (the measurement is recorded in composables/useQuickJump.ts).
//
// ── THE RULE THIS FILE NOW FOLLOWS ──────────────────────────────────────────────────
// AN UNDECLARED FILTER IS ABSENT HERE, NOT MARKED. A marked-but-present field is still
// the field autocomplete offers and still compiles; absence turns the same mistake into
// `error TS2353: Object literal may only specify known properties`, which is the point
// of this file existing at all. That argument was first made for `member` (below) when
// it was the only param measured; enumerating every `name:` under every path in the yml
// showed 21 more filters in exactly `member`'s position, so the argument is now applied
// as the rule rather than kept as an exception. Each interface below lists the §7.1
// filters it therefore does NOT carry, so the standard's surface is still recorded here
// — as prose, which cannot be sent, rather than as fields, which can.
//
// The CARVE-OUT, and the line that draws it: a field that is undeclared but is NOT a
// filter stays, carrying a ⚠ mark, because ignoring it yields the RIGHT SET OF RECORDS
// presented less well (`sortkey` — wrong order; `expand` / `expandReferenceNames` —
// thinner records, with a batch-lookup fallback already wired). Ignoring a FILTER yields
// the WRONG SET, silently. Only the second failure mode justifies deleting the field.
//
// THE RULE NOW HOLDS WITHOUT EXCEPTION. The pass that wrote this header removed 21
// undeclared filters and scoped out eight more it had already found — `identifier.*`
// and the six `relationship.*` params on `PersonListParams` — flagging them here rather
// than implying they were safer than the ones it removed. They were not, and they are
// now absent too, recorded as prose above `PersonListParams`. No undeclared FILTER is
// left as a field anywhere in this file.
//
// Before sending ANY filter from this file, grep the param name in that yml. That check
// is cheap; a silently unfiltered collection presented as a filtered one is not.

import type { DutyRole, GroupType, SchoolType } from './types'

/** Cross-cutting params common to all five entity list endpoints (§7.1). */
export interface CrossCuttingParams {
  'meta.created.before'?: string
  'meta.created.after'?: string
  'meta.modified.before'?: string
  'meta.modified.after'?: string
  /** ⚠ Inert server-side — already recorded as correction C2; sorting is client-side
   *  only (UC-INF-09 / decision D1). Not re-argued here. */
  sortkey?: string
  limit?: number
  pageToken?: string
  /** ⚠ Accepted but its handling is DEFERRED server-side — already recorded as
   *  REQ-BE-02. The batch lookups are the path that works (see
   *  composables/useDutyReferences.ts). Not re-argued here. */
  expandReferenceNames?: boolean
}

/**
 * /organisations declares exactly ONE filter of its own: `schoolUnitCode`. Plus `meta.*`,
 * `limit` and `pageToken` from `CrossCuttingParams`, that is the whole sendable surface.
 *
 * ABSENT BY THE RULE IN THE HEADER — §7.1 also defines `parent[]`, `organisationCode[]`,
 * `municipalityCode`, `type[]` and `schoolTypes[]` for this collection, and none of them
 * appears under /organisations in openapi.yml, so each would return every organisation
 * in the register while looking like a narrowing filter.
 *
 * What to do instead: there is no server-side name or code search here beyond
 * `schoolUnitCode`, so a screen that needs one loads a page and matches client-side —
 * see composables/useOrganisationsList.ts (`textFilter`), which is honest about being a
 * filter over LOADED rows only. To resolve organisations by id, use the batch lookup
 * (`POST /organisations/lookup`, composables/useOrganisationNames.ts), not a filter.
 */
export interface OrganisationListParams extends CrossCuttingParams {
  schoolUnitCode?: string[]
}

/** `expand` for persons is limited to the values in §7.1. */
export type PersonExpand =
  'duties' | 'responsibleFor' | 'placements' | 'ownedPlacements' | 'groupMemberships'

/**
 * MOSTLY ABSENT BY THE RULE IN THE HEADER — §7.1 also defines `identifier.value`,
 * `identifier.context` and a six-param `relationship.*` family for this collection
 * (`relationship.entity.type`, `relationship.organisation`,
 * `relationship.startDate.onOrBefore` / `.onOrAfter`, `relationship.endDate.onOrBefore`
 * / `.onOrAfter`). Of the eight, only `relationship.entity.type` and
 * `relationship.organisation` appear under /persons in
 * src/main/resources/openapi/ingest/openapi/openapi.yml — and for the `enrolment` entity
 * type alone (see the field comment below). The other six would return EVERY person in
 * the register while looking like a narrowing filter.
 *
 * What to do instead: there is no identifier search here, so a screen that needs one
 * goes through one of the three declared filters below, or matches client-side over
 * loaded rows (to resolve persons by civic number, the batch lookup
 * `POST /persons/lookup` takes `{ civicNos }` in the body — declared under that path in
 * the same yml, typed as `PersonLookupRequest` in api/types.ts). A screen that needs the
 * persons ENROLLED at school unit X has the `relationship.*` pair below; one that needs
 * its STAFF goes through `GET /duties?organisation=`, because the `duty` entity type is
 * not implemented.
 */
export interface PersonListParams extends CrossCuttingParams {
  // The three filters ingest DOES declare for /persons, alongside `meta.*`, `limit` and
  // `pageToken`. `personSearch.ts` maps a search box to exactly one of them, which is why
  // that path is sound.
  nameContains?: string
  civicNo?: string
  eduPersonPrincipalName?: string
  /**
   * The ONE implemented pair of the standard's `relationship.*` family (see the note above
   * the interface): the persons ENROLLED at a school unit. Declared under /persons in the
   * ingest yml for `enrolment` only, and the gateway answers 400 to
   * `relationship.organisation` without the type (the standard reads an absent type as
   * EVERY relation kind, which this API cannot answer) — so the two always travel together.
   */
  'relationship.entity.type'?: 'enrolment'
  'relationship.organisation'?: string
  /** ⚠ Not declared on ingest, on the LIST endpoint or on `/persons/{id}` (which takes
   *  no query params at all). Note especially that `expand=groupMemberships` cannot
   *  work: a Person has no such field — memberships live on `Group.groupMemberships[]`
   *  and point AT persons (correction C4). */
  expand?: PersonExpand[]
}

/**
 * ABSENT BY THE RULE IN THE HEADER — §7.1 defines a `startDate.*` / `endDate.*` window
 * for /groups; openapi.yml declares no date filter here beyond `meta.created.*` and
 * `meta.modified.*`. A validity window has to be applied client-side over loaded rows.
 */
export interface GroupListParams extends CrossCuttingParams {
  groupType?: GroupType[]
  schoolTypes?: SchoolType[]
  organisation?: string[]
  /** ⚠ Not declared on ingest — silently ignored. Note there is also no `person`
   *  filter on /groups at all, which is why UC-PER-09's memberships panel scans
   *  client-side (decision D2). */
  expand?: 'assignmentRoles'[]
}

/**
 * ABSENT BY THE RULE IN THE HEADER — §7.1 defines a `startDate.*` / `endDate.*` window
 * for /duties; openapi.yml declares no date filter here beyond `meta.created.*` and
 * `meta.modified.*`. A validity window has to be applied client-side over loaded rows.
 */
export interface DutyListParams extends CrossCuttingParams {
  organisation?: string
  dutyRole?: DutyRole
  person?: string
  /** ⚠ Not declared on ingest — silently ignored. A Duty has no displayName of its own,
   *  so its references are named by batch lookup instead
   *  (composables/useDutyReferences.ts). */
  expand?: string[]
}

export type ActivityExpand = 'groups' | 'teachers' | 'syllabus'

/**
 * ⚠ THERE IS DELIBERATELY NO `member` FIELD HERE, and it must not be added back.
 *
 * §7.1 defines `member` for /activities. It appears NOWHERE in
 * src/main/resources/openapi/ingest/openapi/openapi.yml (0 occurrences; correction C4),
 * which declares only `group`, `teacher`, `organisation`, `meta.*`, `limit` and
 * `pageToken` for /activities. Being unrecognised, it is silently ignored — so
 * `?member={personId}` returns EVERY activity in the system, presented as that one
 * person's. This is the field the header's rule was first argued from, back when it was
 * the only param that had been measured.
 *
 * The use case that wanted it (UC-PER-09, "a person's relations") filters client-side
 * instead, per decision D2 — see views/persons/person-detail-view.ts for that wiring
 * and the honesty story it owes the user as a result.
 *
 * ALSO ABSENT, for the same reason — §7.1's `startDate.*` / `endDate.*` window, which
 * openapi.yml does not declare here either.
 */
export interface ActivityListParams extends CrossCuttingParams {
  group?: string
  teacher?: string
  organisation?: string
  /** ⚠ Not declared on ingest (no `name: expand` anywhere in the yml) — silently
   *  ignored today, so the referenced records arrive unexpanded. Use a batch lookup
   *  (`POST /{resource}/lookup`) to resolve references instead. */
  expand?: ActivityExpand[]
}

/**
 * Cross-cutting params for the five `POST /{resource}/lookup` endpoints (§7.1).
 *
 * ⚠ BOTH ARE UNDECLARED: those five paths in openapi.yml carry no `parameters:` block at
 * all, so neither field narrows or expands anything today. They stay (rather than being
 * removed like the undeclared FILTERS elsewhere in this file) because ignoring an
 * expansion hint returns the RIGHT records merely unexpanded — the header's carve-out.
 * No call site passes either one; every lookup in the app sends only a body
 * (`{ ids }` / `{ civicNos }`) and resolves names from the records it gets back.
 */
export interface LookupParams {
  expand?: string[]
  expandReferenceNames?: boolean
}

/** Monitoring endpoints (`/log`, `/statistics`) accept only paging (§5). */
export interface PagingParams {
  limit?: number
  pageToken?: string
}

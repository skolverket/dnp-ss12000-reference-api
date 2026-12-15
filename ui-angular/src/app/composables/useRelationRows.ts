// Row projections for the shared relation panel (UC-DUT-05 + UC-ORG-05 / REQ-REL-01).
//
// `RelatedEntitiesPanel` owns the panel's BEHAVIOUR; this owns what a row SAYS. The two
// halves are split here rather than left in the views because the four panels do not
// divide evenly between the two use cases: an ACTIVITY row appears on both the duty
// page (activities taught) and the organisation page (activities at this organisation),
// so a projection left in the views would exist twice from day one — which is exactly
// how the three rule-of-N extraction tasks in documentation/ui-task-plan.md
// (UC-INF-11/-14/-16) started. Keeping all four in one file also makes their parallel
// structure checkable at a glance: label = what the record is, meta = its quiet
// qualifier, to = its detail route.
//
// UC-PER-09 proved the point twice over: the person screen reuses the group and activity
// projections verbatim, and it needs a duty row that reads DIFFERENTLY from the
// organisation screen's (see `dutyRowForPerson` for the rule — label = the counterparty).
// Both duty projections sit side by side here so that difference is a deliberate,
// reviewable pair rather than two views quietly disagreeing about what a duty is called.
//
// What is deliberately NOT here is the WIRE. Which filter a panel sends stays at the
// call site in the view, because `teacher` versus `organisation` is the one thing a
// reviewer has to be able to verify in one glance (REQ-API-00/04).

import { t, te } from '@/i18n'
import type { Activity, Duty, Group, ListResponse, Person } from '@/api'
import { enumLabel } from '@/utils/enumLabel'
import type { useDutyReferences } from './useDutyReferences'
import { personFullName } from '@/utils/format'

/**
 * One relation row's projection — the three props `RelatedEntitiesPanel` takes per row.
 * `meta` returns '' (never undefined) when a record has no qualifier: the panel renders
 * nothing for an empty string, so an optional field never leaves a dangling separator.
 */
export interface RelationRow<T> {
  label: (item: T) => string
  meta: (item: T) => string
  /** Router commands for `[routerLink]` (vue-router's named location before). */
  to: (item: T) => readonly string[]
}

/**
 * What a CLIENT-SCANNED panel additionally reports about the page it filtered
 * (UC-PER-09 / decision D2). Absent from a server-filtered panel's response, which is
 * why it is optional — the three UC-DUT-05/UC-ORG-05 panels are unchanged by it.
 *
 * ⚠ These two numbers are NOT interchangeable, and conflating them is the honesty bug
 * this type exists to prevent. `relations.scope` counts rows RENDERED, which is the
 * right number for a server-filtered panel: the server applied the filter, so the rows
 * it returned ARE the matches and "the first {n}" describes the whole answer. A scan
 * applies the filter HERE, over a page the server chose by recency, so the number that
 * describes the answer's reach is how many records were EXAMINED — rows rendered says
 * only how many survived, which tells the reader nothing about what was missed.
 *
 * Living in this file rather than in the panel is inherited from the Vue original
 * (`<script setup>` could not export a type), not a design statement; moving it would
 * change the import path every consumer uses.
 */
export interface RelatedScan {
  /**
   * How many records the scan actually looked at — the length of the fetched page, not
   * the `limit` asked for (a page may come back short and still carry a token) and not
   * the number of rows that matched.
   */
  examined: number
  /**
   * The scan did NOT see the whole collection, so an empty result is a claim about the
   * window we looked in and not about the record. Deliberately a flag rather than the
   * response's `pageToken`: UC-PER-09's activities panel is bounded by TWO scans (its
   * own page of /activities and the group set the memberships panel found), so its
   * honesty does not reduce to one token.
   */
  bounded: boolean
}

/** One page as a relation panel's fetcher returns it: a list response, plus — for a
 *  client-side scan — what that scan examined. */
export type RelatedPage<T> = ListResponse<T> & { scan?: RelatedScan }

/**
 * The subset of `useDutyReferences` a duty row needs. Deliberately a `Pick` rather than
 * the whole composable: a duty row names a PERSON, and typing the parameter this
 * narrowly documents that it never touches the organisation half of that composable —
 * which is the same fact that lets the organisation panel skip the organisations lookup
 * entirely (see `resolvePersons` there).
 */
export type DutyRowReferences = Pick<
  ReturnType<typeof useDutyReferences>,
  'personLabel' | 'isPersonMissing' | 'isPersonNamePending'
>

/**
 * The mirror subset, for the duty row as it reads on a PERSON's page (UC-PER-09): there
 * the counterparty is the ORGANISATION, so the row touches only the organisation half of
 * the composable — and the narrow `Pick` records that, exactly as the one above does.
 */
export type DutyOrganisationRowReferences = Pick<
  ReturnType<typeof useDutyReferences>,
  'organisationLabel' | 'isOrganisationMissing' | 'isOrganisationNamePending'
>

export function useRelationRows() {
  // The translator is passed as `{ t, te }` (not just `t`) because every enum qualifier below goes
  // through `enumLabel`, which needs `te()` too — see utils/enumLabel.ts (UC-INF-45).
  // Every `*Type`/`*Role` value in this file arrives off the WIRE. `dutyRole` and
  // `activityType` carry NO enum in the schemas the gateway validates against, so their
  // value space is unbounded; `groupType` does carry one (schema/group.schema.json), so
  // there the fallback is defence in depth for a record that was not written through
  // that validation.
  const i18n = { t, te }

  /**
   * An activity row. An `Activity` HAS a `displayName` (§5), so the label is the record
   * itself — no lookup, no resolution precedence, nothing that can arrive late. Used by
   * BOTH panels that list activities, which is why it lives here.
   *
   * `activityType` is OPTIONAL, so the qualifier is '' rather than an em dash: a '—'
   * beside a name reads as a missing value in a table CELL, but as noise on a chip row.
   */
  const activity: RelationRow<Activity> = {
    label: (item) => item.displayName,
    meta: (item) =>
      item.activityType ? enumLabel(i18n, 'activities.activityType', item.activityType) : '',
    to: (item) => ['/activities', item.id],
  }

  /**
   * A group row. Same shape as an activity: a `Group` has a `displayName`, and
   * `groupType` is REQUIRED so the qualifier is always present.
   */
  const group: RelationRow<Group> = {
    label: (item) => item.displayName,
    meta: (item) => enumLabel(i18n, 'groups.groupType', item.groupType),
    to: (item) => ['/groups', item.id],
  }

  /**
   * A duty row — the one relation whose rows CANNOT name themselves, which is why this
   * is a factory over the caller's own `useDutyReferences` instance instead of a
   * constant like the two above.
   *
   * A `Duty` has NO `displayName` (§5); its human identity is its person, and on ingest
   * that reference usually arrives with `displayName` ABSENT (`expandReferenceNames` is
   * accepted but deferred server-side, REQ-BE-02). So the label runs the SAME resolution
   * precedence the duties list and the duty detail screen use — lookup result → embedded
   * `displayName` → raw id — and never invents a third path (the task's explicit
   * constraint, and the reason this takes the composable rather than re-deriving names).
   *
   * The four states, in the order they are decided:
   *   1. no `person` at all — legal (§5: a role with no holder is a real record), and it
   *      gets the list's own wording rather than a blank or an "unknown";
   *   2. the lookup is still in flight and nothing better than the id is known — the
   *      quiet "Hämtar…" placeholder, because a UUID tells the reader nothing AND is
   *      indistinguishable from state 3;
   *   3. the lookup was asked and OMITTED the id — the record is gone, so the dangling
   *      reference is marked with the list's `unresolved` wording. It still LINKS, so
   *      the dangling reference can be inspected;
   *   4. resolved — the person's name.
   * `meta` is the dutyRole label, which is required on every Duty and needs no lookup —
   * so a row always says something true even in states 1–3.
   */
  function dutyRow(references: DutyRowReferences): RelationRow<Duty> {
    return {
      label: (item) => {
        if (!item.person) return t('duties.noPerson')
        if (references.isPersonNamePending(item.person)) return t('duties.resolving')
        const label = references.personLabel(item.person)
        return references.isPersonMissing(item.person)
          ? t('duties.unresolved', { value: label })
          : label
      },
      meta: (item) => enumLabel(i18n, 'duties.dutyRole', item.dutyRole),
      to: (item) => ['/duties', item.id],
    }
  }

  /**
   * The SAME duty, as it reads on a PERSON's page (UC-PER-09).
   *
   * ⚠ WHY THIS IS A SECOND PROJECTION AND NOT A CONTEXT FLAG ON `dutyRow`
   *
   * A duty row now appears on two screens, and the useful label is different on each,
   * because a row must name what the page does NOT already say. Both projections follow
   * ONE rule — label = the COUNTERPARTY, meta = the role:
   *
   *   organisation page   <h1> is the organisation → label = the person   (`dutyRow`)
   *   person page         <h1> is the person       → label = the organisation (here)
   *
   * Repeating the person's name in every row of the person screen would be five copies
   * of the `<h1>`; the role alone would not distinguish two duties held at different
   * organisations. `dutyAt` + `dutyRole` is what a reader on the person page cannot see
   * anywhere else.
   *
   * A `context: 'person' | 'organisation'` parameter on `dutyRow` was the alternative and
   * it is worse for two concrete reasons, both about honesty rather than taste:
   *   1. the two rows need DIFFERENT halves of `useDutyReferences`, so one function would
   *      have to take the UNION of both `Pick`s — typing the organisation page's row as
   *      needing the organisation lookup it deliberately never buys, which is precisely
   *      the fact `DutyRowReferences`' narrowness is there to record;
   *   2. the state lists are different lengths. `person` is OPTIONAL on a Duty (§5: a
   *      role with no holder is a real record), so `dutyRow` has FOUR states; `dutyAt` is
   *      REQUIRED, so this row has THREE. A shared branch would carry a dead
   *      "no counterparty" case for one of its two callers.
   *
   * `dutyRow` keeps its name rather than becoming `dutyRowForOrganisation`: renaming it
   * would edit organisation-detail-view.ts, which is out of scope for this task. The
   * asymmetry in the pair's names is therefore a known wart, not a distinction.
   *
   * The three states, in the order they are decided (the resolution PRECEDENCE is
   * `organisationLabel`'s — lookup → embedded `displayName` → raw id — never a fourth
   * path invented here):
   *   1. the lookup is still in flight and nothing better than the id is known — the
   *      quiet "Hämtar…" placeholder, because a UUID tells the reader nothing;
   *   2. the lookup was asked and OMITTED the id — the organisation is gone, so the
   *      dangling reference is marked. It still LINKS, so it can be inspected;
   *   3. resolved — the organisation's name.
   */
  function dutyRowForPerson(references: DutyOrganisationRowReferences): RelationRow<Duty> {
    return {
      label: (item) => {
        if (references.isOrganisationNamePending(item.dutyAt)) return t('duties.resolving')
        const label = references.organisationLabel(item.dutyAt)
        return references.isOrganisationMissing(item.dutyAt)
          ? t('duties.unresolved', { value: label })
          : label
      },
      meta: (item) => enumLabel(i18n, 'duties.dutyRole', item.dutyRole),
      to: (item) => ['/duties', item.id],
    }
  }

  /**
   * A person row on a SCHOOL UNIT's page: the persons ENROLLED there (the fourth
   * organisation panel, served by the standard `relationship.organisation` filter for the
   * `enrolment` entity type — see organisation-detail-view.ts for the wire).
   *
   * Label = the person's name, joined the way the lists and lookups already do it — and
   * NOTHING else: a civic number never enters a row, an attribute or a test-id (REQ-UX-09;
   * the person screen masks it, and this panel has no reason to show it at all).
   *
   * Meta = the enrolment AT THIS UNIT: `schoolType` as the exact enum passthrough the
   * person screen renders, plus the school year when set. A person can be enrolled at
   * several units, so the qualifier has to be the one enrolment that put the row on this
   * page — which is why `schoolUnitId` is a GETTER: the detail view re-fetches on in-place
   * navigation, and the id must follow the route, not the mount.
   */
  function enrolledPersonRow(schoolUnitId: () => string): RelationRow<Person> {
    return {
      label: personFullName,
      meta: (item) => {
        const enrolment = (item.enrolments ?? []).find((e) => e.enroledAt.id === schoolUnitId())
        if (!enrolment) return ''
        const year =
          enrolment.schoolYear != null
            ? `, ${t('persons.detail.enrolments.schoolYear', { year: enrolment.schoolYear })}`
            : ''
        return `${enrolment.schoolType}${year}`
      },
      to: (item) => ['/persons', item.id],
    }
  }

  return { activity, group, dutyRow, dutyRowForPerson, enrolledPersonRow }
}

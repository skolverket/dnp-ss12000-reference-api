// Reference-picker data sources (UC-X-01, REQ-VAL-03).
//
// A `PickerSource` is the ONLY thing that differs between one reference picker
// and another: how a query becomes a request, how a record becomes an option,
// and which prerequisite entity must exist first. `reference-picker.ts` owns all
// behaviour (debounce, stale-guard, paging, empty states) and knows nothing
// about entities.
//
// HARD CONSTRAINT (REQ-API-00 / §7.1): every factory below sends ONLY the
// standard query parameters its endpoint declares. There is no free-text `q`.
// The per-endpoint allowance (§7.1) is listed in each factory's comment; a
// query that no standard filter can express is narrowed CLIENT-SIDE over the
// fetched page and said so honestly — never by inventing a param.

import { t } from '@/i18n'
import { duties, groups, organisations, persons } from '@/api'
import type { Duty, Group, GroupType, ObjectReference, Organisation, Person } from '@/api'
import { personSearchParams } from '@/composables'
import { maskCivicNo, personFullName } from '@/utils/format'

/** Debounce for the picker's search input (REQ-UX-05), same cadence as the lists. */
export const PICKER_SEARCH_DEBOUNCE_MS = 250

/** Page size for one dropdown page (REQ-UX-04) — smaller than a list page. */
export const PICKER_PAGE_SIZE = 20

/** One selectable row: a human label plus a quiet disambiguator (REQ-VAL-03). */
export interface PickerOption {
  id: string
  label: string
  /** schoolUnitCode / masked civicNo / groupType / dutyRole — never a UUID. */
  disambiguator?: string
  /**
   * PERSON options only: the school types of the person's non-cancelled enrolments, for the
   * group forms' soft member check (`membersNotEnrolledIn`). Never rendered by the picker.
   */
  schoolTypes?: string[]
}

export interface PickerPage {
  options: PickerOption[]
  /** Opaque cursor for the next page, or null when exhausted. */
  pageToken: string | null
}

/**
 * Dependency-order empty state (UC-X-01): what to say, and where to go, when the
 * picker has no options at all. `createRoute` is the create route's PATH (Angular
 * has no named routes; it was the route NAME under vue-router) — following it
 * navigates away from the current form (the accepted interim "inline create";
 * see reference-picker.ts).
 */
export interface PickerPrerequisite {
  messageKey: string
  createRoute: string
  createLabelKey: string
}

export interface PickerSource {
  /**
   * One page of options. `pageToken` present → fetch that page; the caller must
   * send ONLY `{ pageToken }`. The 400 is narrower than it looks —
   * `RequestHelper.queryParamsValid` rejects a token only alongside the DATE
   * params, so a token sent with a search filter answers 200 and looks fine while
   * `parseQueryOptions` silently OVERRIDES the token's own encoded query with it.
   * See useEntityList for the full reasoning (decision C1).
   */
  search(query: string, pageToken?: string): Promise<PickerPage>
  emptyPrerequisite?: PickerPrerequisite
}

function includesCaseInsensitive(haystack: string, needle: string): boolean {
  return haystack.toLocaleLowerCase().includes(needle.toLocaleLowerCase())
}

// ---------------------------------------------------------------------------
// Organisations — §7.1 filters: parent[], schoolUnitCode[], organisationCode[],
// municipalityCode, type[], schoolTypes[], startDate/endDate.*
// ---------------------------------------------------------------------------

function organisationOption(org: Organisation): PickerOption {
  // `displayName` is optional in src/main/resources/schema/organisation.schema.json, so a
  // nameless row yields a BLANK label — deliberately, and it is not a new visual state: that
  // schema declares a plain `"type": "string"` with no `minLength`, so `displayName: ""` was
  // always legal and always rendered exactly this. The option is still distinguishable
  // because `disambiguator` carries `schoolUnitCode`, which the schema DOES require.
  //
  // No placeholder copy ("(namnlös)") on purpose: a nameless organisation being visibly
  // unusable here is the ARGUMENT for the save-time name requirement in
  // src/views/organisations/organisation-edit-view.ts. Papering over it would hide the defect
  // from the only user who can fix the record.
  //
  // ⚠ This `?? ''` is TYPE honesty, not a runtime guard, and it was mutation-tested to say so:
  // removing it changes nothing observable (Vue's interpolation and reka's display-value both
  // coerce `undefined` to ''), so no test can kill it. It stays because `PickerOption.label`
  // is declared `string` and the alternative is a `!` assertion that lies about a field
  // organisation.schema.json does not require. Contrast the `?? ''` in
  // src/composables/useOrganisationsList.ts, which prevents a real throw.
  return { id: org.id, label: org.displayName ?? '', disambiguator: org.schoolUnitCode }
}

/**
 * Organisation picker source (the enrolment `enroledAt`, group/activity
 * `organisation`, …).
 *
 * HONEST SEARCH: `schoolUnitCode` is the only text-ish standard filter for
 * organisations — there is NO name search in the standard. So a non-empty query:
 *   1. asks the server for an exact `schoolUnitCode` match, AND
 *   2. narrows the unfiltered FIRST PAGE by `displayName` client-side.
 * The options are the union (server match first, de-duplicated). The cursor is the
 * UNFILTERED list's: "load more" fetches its next page and narrows that by name too, so
 * a name beyond the first page can still be found.
 */
export function organisationSource(): PickerSource {
  return {
    async search(query, pageToken) {
      const trimmed = query.trim()
      // `?? ''` — a nameless organisation simply never matches a NAME query (the `byCode`
      // leg below still finds it by exact `schoolUnitCode`, the field
      // src/main/resources/schema/organisation.schema.json requires). Without the fallback
      // this threw on the first nameless row and took the whole dropdown down with it.
      const byName = (rows: Organisation[]) =>
        trimmed
          ? rows.filter((org) => includesCaseInsensitive(org.displayName ?? '', trimmed))
          : rows
      if (pageToken) {
        const page = await organisations.list({ pageToken })
        return { options: byName(page.data).map(organisationOption), pageToken: page.pageToken }
      }

      const first = await organisations.list({ limit: PICKER_PAGE_SIZE })
      if (!trimmed) {
        return { options: first.data.map(organisationOption), pageToken: first.pageToken }
      }

      const byCode = await organisations.list({
        limit: PICKER_PAGE_SIZE,
        schoolUnitCode: [trimmed],
      })
      const seen = new Set<string>()
      const union: Organisation[] = []
      for (const org of [...byCode.data, ...byName(first.data)]) {
        if (seen.has(org.id)) continue
        seen.add(org.id)
        union.push(org)
      }
      return { options: union.map(organisationOption), pageToken: first.pageToken }
    },
    emptyPrerequisite: {
      messageKey: 'picker.prerequisite.organisation',
      createRoute: '/organisations/new',
      createLabelKey: 'picker.create.organisation',
    },
  }
}

// ---------------------------------------------------------------------------
// Persons — §7.1 filters: nameContains, civicNo, eduPersonPrincipalName,
// identifier.*, relationship.*
// ---------------------------------------------------------------------------

function personOption(person: Person): PickerOption {
  return {
    id: person.id,
    label: personFullName(person),
    // ALWAYS masked (REQ-UX-09): the raw personnummer never reaches the DOM.
    disambiguator: maskCivicNo(person.civicNo?.value, person.securityMarking),
    schoolTypes: (person.enrolments ?? []).filter((e) => !e.cancelled).map((e) => e.schoolType),
  }
}

/**
 * Person picker source (duty `person`, group membership, …). Reuses the ONE
 * query→param heuristic the persons list already uses (personSearch.ts):
 * `@` → eduPersonPrincipalName, digits → civicNo, otherwise nameContains.
 */
export function personSource(): PickerSource {
  return {
    async search(query, pageToken) {
      const page = pageToken
        ? await persons.list({ pageToken })
        : await persons.list({ limit: PICKER_PAGE_SIZE, ...personSearchParams(query) })
      return { options: page.data.map(personOption), pageToken: page.pageToken }
    },
    emptyPrerequisite: {
      messageKey: 'picker.prerequisite.person',
      createRoute: '/persons/new',
      createLabelKey: 'picker.create.person',
    },
  }
}

// ---------------------------------------------------------------------------
// Groups — §7.1 filters: groupType[], schoolTypes[], organisation[],
// startDate/endDate.*
// ---------------------------------------------------------------------------

function groupOption(group: Group): PickerOption {
  return {
    id: group.id,
    label: group.displayName,
    disambiguator: t(`groups.groupType.${group.groupType}`),
  }
}

/**
 * Group picker source (activity `groups`, …), optionally scoped to one
 * organisation via the standard `organisation[]` filter, and/or to ONE group type via
 * the standard `groupType[]` filter (both §7.1).
 *
 * The type scope is D34's: an activity may only be linked to `Undervisning` groups, so
 * the two activity forms pass that type and no other kind of group is ever offered. The
 * persons list passes none. Like the org scope it is applied SERVER-SIDE; a paged request
 * sends only the token, which encodes both (decision C1, see the `PickerSource` doc).
 *
 * HONEST SEARCH: groups have NO text filter in the standard, so a non-empty
 * query narrows EACH fetched page by `displayName` CLIENT-SIDE and keeps the server's
 * cursor, so "load more" searches on; the org and type scopes are always applied
 * server-side.
 */
export function groupSource(organisationId?: string, groupType?: GroupType): PickerSource {
  return {
    async search(query, pageToken) {
      const page = pageToken
        ? await groups.list({ pageToken })
        : await groups.list({
            limit: PICKER_PAGE_SIZE,
            ...(organisationId ? { organisation: [organisationId] } : {}),
            ...(groupType ? { groupType: [groupType] } : {}),
          })
      const trimmed = query.trim()
      const rows = trimmed
        ? page.data.filter((group) => includesCaseInsensitive(group.displayName, trimmed))
        : page.data
      return { options: rows.map(groupOption), pageToken: page.pageToken }
    },
    emptyPrerequisite: {
      messageKey: 'picker.prerequisite.group',
      createRoute: '/groups/new',
      createLabelKey: 'picker.create.group',
    },
  }
}

// ---------------------------------------------------------------------------
// Duties — §7.1 filters: organisation, dutyRole, person, startDate/endDate.*
// ---------------------------------------------------------------------------

function dutyOption(duty: Duty, person: Person | undefined): PickerOption {
  // A Duty has no displayName. Its human label is the person's name, by the SAME
  // precedence `useActivityReferences.teacherLabel` uses: the looked-up Person, else the
  // name embedded on the reference, else the role (never the id). `person` is the lookup's
  // answer, resolved per page by `dutyOptions` below.
  //
  // ⚠ WHY THE LOOKUP EXISTS. On ingest `duty.person` is a bare `{ id }` —
  // `expandReferenceNames` is DEFERRED server-side (REQ-BE-02) — so this used to fall
  // straight through to the role, which the disambiguator ALSO shows: every row of the
  // activity forms' teacher picker read "Lärare · Lärare", and nothing on screen told two
  // teachers apart. The embedded-name fallback is kept for a server that does expand.
  const name = person ? personFullName(person) : duty.person?.displayName
  return {
    id: duty.id,
    label: name || duty.dutyRole,
    // DutyRole values are already the exact Swedish literals (REQ-UX-13); a label
    // catalog can be added with UC-DUT-01/02 without changing this contract.
    disambiguator: duty.dutyAt?.displayName
      ? `${duty.dutyRole} · ${duty.dutyAt.displayName}`
      : duty.dutyRole,
  }
}

/**
 * Name ONE page of duties: ONE `POST /persons/lookup` for the distinct person ids on it,
 * the same batch the duties list (useDutyReferences) and the activity screens
 * (useActivityReferences) already pay per page. A page naming no person issues no call.
 *
 * A FAILED lookup is quiet and degrades row by row (embedded name → role): the duties
 * themselves loaded, and the picker's failure state is for a page that did not. A
 * lookup that OMITS an id degrades the same way — `byId` simply has no entry.
 */
async function dutyOptions(dutyRows: Duty[]): Promise<PickerOption[]> {
  const ids = [...new Set(dutyRows.flatMap((duty) => (duty.person ? [duty.person.id] : [])))]
  let byId: Record<string, Person> = {}
  if (ids.length > 0) {
    try {
      const page = await persons.lookup({ ids })
      byId = Object.fromEntries(page.data.map((person) => [person.id, person]))
    } catch {
      // Degrade per row, see above.
    }
  }
  return dutyRows.map((duty) => dutyOption(duty, duty.person ? byId[duty.person.id] : undefined))
}

/**
 * Duty picker source (activity `teachers[].duty`), optionally scoped to one
 * organisation via the standard `organisation` filter.
 *
 * HONEST SEARCH: duties have NO text filter in the standard, so a non-empty query
 * narrows EACH fetched page by the option label CLIENT-SIDE and keeps the server's cursor.
 * The label is the teacher's NAME (see `dutyOptions`), so that is what a query matches.
 */
export function dutySource(organisationId?: string): PickerSource {
  return {
    async search(query, pageToken) {
      const page = pageToken
        ? await duties.list({ pageToken })
        : await duties.list({
            limit: PICKER_PAGE_SIZE,
            ...(organisationId ? { organisation: organisationId } : {}),
          })
      const options = await dutyOptions(page.data)
      const trimmed = query.trim()
      return {
        options: trimmed
          ? options.filter((option) => includesCaseInsensitive(option.label, trimmed))
          : options,
        pageToken: page.pageToken,
      }
    },
    emptyPrerequisite: {
      messageKey: 'picker.prerequisite.duty',
      createRoute: '/duties/new',
      createLabelKey: 'picker.create.duty',
    },
  }
}

/**
 * Display text for a picker whose value is still the one that was LOADED, so the field
 * reads as a name rather than a UUID. '' when only the raw id is known (the picker then
 * shows the id beside the input as an unresolved name, UC-INF-22), and '' once the user
 * has cleared or re-picked the field (the loaded name no longer describes the selection).
 */
export function seedLabel(
  reference: ObjectReference | undefined,
  pickedId: string,
  resolvedLabel: (reference: ObjectReference) => string,
): string {
  if (!reference || pickedId !== reference.id) return ''
  const label = resolvedLabel(reference)
  return label === reference.id ? '' : label
}

// The soft "does this school unit have that school type?" check for the group forms.
//
// Skolverket's open data lists the school types of every school unit, keyed by school unit
// code. A group whose school type is not among its school unit's is most likely a mistake —
// but only "most likely": the check is client-side and advisory, the gateway does not enforce
// it, and Skolverket may simply not know the unit. So it only ever WARNS, and every failure
// (no such unit, open data unreachable, the unit not found here) answers "unknown" = silence.
//
// Follows the browser's Skolverket environment (the shell's switcher), like the activity list.
import { computed, effect, signal, untracked } from '@angular/core'
import { groups, organisations, skolverketOpenData } from '@/api'
import { skolverketSource } from './useSkolverketActivities'

/**
 * Must be called in an injection context (a component field initialiser): it owns an effect.
 * `unitSchoolTypes`: what Skolverket lists for the unit, null while unknown (a form may inherit
 * from it). `mismatch`: those same types when `schoolType` is NOT among them, otherwise null.
 */
export function useSchoolTypeCheck(organisationId: () => string, schoolType: () => string) {
  /** What Skolverket lists for the chosen school unit; null while unknown. */
  const unitSchoolTypes = signal<string[] | null>(null)
  let latest = 0

  effect(() => {
    const id = organisationId()
    skolverketSource()
    untracked(() => {
      const request = ++latest
      // The previous unit's answer must not be held against the new one meanwhile.
      unitSchoolTypes.set(null)
      if (id === '') return
      organisations
        .get(id)
        .then((organisation) =>
          skolverketOpenData.schoolTypesOfSchoolUnit(organisation.schoolUnitCode),
        )
        .then(
          (types) => {
            // A slower answer for a school unit (or environment) since left must not win.
            if (request === latest) unitSchoolTypes.set(types)
          },
          () => {
            // Advisory only: unknown stays unknown.
          },
        )
    })
  })

  const mismatch = computed(() => {
    const types = unitSchoolTypes()
    return types !== null && schoolType() !== '' && !types.includes(schoolType()) ? types : null
  })
  return { unitSchoolTypes: unitSchoolTypes.asReadonly(), mismatch }
}

/**
 * The group forms' soft member check: which of `rows` (persons being added to a group) have NO
 * enrolment in `schoolType` (the group's)? Answers their labels.
 *
 * `schoolTypesById` is what the person picker said of each picked person
 * (`PickerOption.schoolTypes`, cancelled enrolments left out) — the picker has already read
 * the person, so there is no lookup here. A group without a school type and a person the
 * picker said nothing about are "unknown", which is not wrong. A person with no enrolment at
 * all (staff) IS named, which is why this only ever warns.
 */
export function membersNotEnrolledIn(
  rows: readonly { id: string; label: string }[],
  schoolTypesById: Record<string, string[] | undefined>,
  schoolType: string,
): string[] {
  if (schoolType === '') return []
  return rows
    .filter((row) => {
      const types = schoolTypesById[row.id]
      return types !== undefined && !types.includes(schoolType)
    })
    .map((row) => row.label)
}

/**
 * The activity forms' soft check: which of the picked groups have ANOTHER school type than
 * `schoolType` (the Skolverket test activity's)? Answers them as "name (school type)".
 *
 * ONE lookup for all rows, asked again only when the set of rows changes, and never while
 * there is no school type to compare with. A group the lookup omits, a group without a school
 * type and a failed lookup are all "unknown", which is not wrong. Needs an injection context.
 */
export function useGroupSchoolTypeCheck(
  rows: () => readonly { id: string; label: string }[],
  schoolType: () => string,
) {
  const schoolTypeById = signal<Record<string, string | undefined>>({})
  // A string, so the effect re-runs when the SET of rows changes, not on every new array.
  const ids = computed(() =>
    schoolType() === ''
      ? ''
      : rows()
          .map((row) => row.id)
          .join('|'),
  )
  let latest = 0

  effect(() => {
    const key = ids()
    untracked(() => {
      const request = ++latest
      if (key === '') return
      groups.lookup({ ids: key.split('|') }).then(
        (page) => {
          if (request !== latest) return
          schoolTypeById.set(
            Object.fromEntries(page.data.map((group) => [group.id, group.schoolType])),
          )
        },
        () => {
          // Advisory only: unknown stays unknown.
        },
      )
    })
  })

  return computed(() => {
    const wanted = schoolType()
    const known = schoolTypeById()
    if (wanted === '') return []
    return rows()
      .filter((row) => known[row.id] !== undefined && known[row.id] !== wanted)
      .map((row) => `${row.label} (${known[row.id]})`)
  })
}

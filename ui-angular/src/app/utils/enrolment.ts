// The enrolment row rules (UC-PER-03 / UC-PER-05), shared by the two person forms.
//
// WHY THIS IS A MODULE AND NOT TWO INLINE COPIES. Both the create form (enrolments
// created together with the person) and the edit form build enrolments, and the
// conditional rules below are a CONTRACT the server enforces — a form laxer than the
// validator 400s and loses what the user typed. They must not be able to drift between
// the two forms, the same argument src/utils/externalIdentifier.ts makes.
//
// WHAT IS DELIBERATELY *NOT* HERE: the markup and the messages. Each view inlines its
// own rows and keeps its own i18n namespace; the rule functions return the i18n KEY
// (under `persons.<form>.enrolments.errors.*`) or '' so each view localises it.
//
// --- Conditional enrolment rules: WHY each half of them exists (two DIFFERENT reasons). ---
//
// (1) THE CONDITIONAL `required` IS A CONTRACT — a D5 floor obligation, not a house
// preference. `src/main/resources/schema/enrolment.schema.json` carries, beyond
// `required: [enroledAt, schoolType]`, an `allOf` of two `if`/`then` clauses:
//   - `schoolType` in GY, VUXGY    ⇒  `educationCode` REQUIRED
//   - `schoolType` in GR, SP, SAM  ⇒  `schoolYear`    REQUIRED (number, 1–10)
// That schema really is enforced on write — `PersonsServiceVerticle` resolves
// `/schemas/persons`, whose items `$ref` `/schemas/person` and on to `/schemas/enrolment`,
// and `ValidationHandlerFactory` runs it on every POST and PUT. Verified live against the
// running gateway: a PUT of a GY row with `educationCode` omitted, and of a GR row with
// `schoolYear` omitted, are each rejected 400 with `Instance does not match "then" schema`
// / `Instance does not have required property "educationCode"` (resp. `"schoolYear"`);
// the same GY row WITH a code is accepted 201. Without these two rules the form would be
// LAXER than the validator — the one direction D5 forbids — and since `toEnrolments`
// prunes an empty optional field, the write would 400 and the user would lose what they
// just typed. Note the conditionals live ONLY in this JSON schema:
// `src/main/resources/openapi/ingest/openapi/openapi.yml`'s `Enrolment` lists the same two
// unconditional required entries and NO conditionals, which is how a sweep reading the
// describing file — or only the `required` array of the validating one — misses them.
//
// (2) REQUIRING A NON-EMPTY VALUE IS DELIBERATELY STRICTER THAN THAT SCHEMA, and this half
// is a house decision, NOT a contract — a future reader must not mistake it for one.
// The GY branch spells its non-empty intent as `{"type": "string", "minimum": 1}`, but
// `minimum` is a NUMERIC keyword and is a NO-OP on a string, so the validator does not
// actually reject a blank code. Verified live, not inferred: a PUT of a GY row with
// `educationCode: ""` is ACCEPTED 201. Sending `""` would therefore pass validation while
// storing a blank education code, so the forms demand a real value instead of a merely
// present key. The schema author plainly meant `minLength`; fixing that is a backend change
// and no API changes are possible, so the UI holds the stricter line here on purpose.
//
// Both rules defer to `enrolmentRowEmpty`: a fully-empty NEW row is pruned on submit, so it
// must stay silent. A row with only `schoolType: 'GY'` set is NOT empty and DOES fire.
// The school-year rule keys on `schoolType` alone: school types outside GR/SP/SAM
// legitimately have no school year, and an empty `schoolYear` must keep passing for them
// (verified live too — a PUT of an `FS` row with neither field is accepted 201).
import type { Enrolment, ObjectReference, SchoolType } from '@/api'

// Enrolment sub-form rows (REQ-UX-21). Each row keeps a reference to its ORIGINAL
// loaded enrolment so, on save, its payload spreads that original and overrides only
// the edited fields — fields the forms do not edit (notably `programme`) round-trip
// untouched. New rows (and every row on the create form) carry `original: null`.
export interface EnrolmentRow {
  key: number
  original: Enrolment | null
  /** enroledAt ObjectReference.id; '' until an organisation is picked. */
  enroledAt: string
  /** SchoolTypesEnum literal, held as a string for SelectField binding. */
  schoolType: string
  /** Optional integer 1–10, held as a string ('' = unset) for input binding. */
  schoolYear: string
  educationCode: string
  cancelled: boolean
  touched: boolean
}

/** The i18n key (under `persons.<form>.enrolments.errors`) of a row error. */
export type EnrolmentErrorKey =
  | 'enroledAtRequired'
  | 'schoolTypeRequired'
  | 'schoolYearRange'
  | 'schoolYearRequiredForGR'
  | 'educationCodeRequiredForGY'

/** A blank row for the add button. */
export function newEnrolmentRow(key: number): EnrolmentRow {
  return {
    key,
    original: null,
    enroledAt: '',
    schoolType: '',
    schoolYear: '',
    educationCode: '',
    cancelled: false,
    touched: false,
  }
}

// Each conditional field is SHOWN only for the school types that require it (rule (1)
// above): schoolYear for GR/SP/SAM, educationCode for GY/VUXGY. A hidden field is neither validated
// nor written — `toEnrolments` leaves its key to the `...original` spread, so a value
// loaded from the server round-trips untouched and a value typed before the school type
// changed is dropped.
const SCHOOL_YEAR_TYPES = ['GR', 'SP', 'SAM']
const EDUCATION_CODE_TYPES = ['GY', 'VUXGY']
export function showsSchoolYear(row: EnrolmentRow): boolean {
  return SCHOOL_YEAR_TYPES.includes(row.schoolType)
}
export function showsEducationCode(row: EnrolmentRow): boolean {
  return EDUCATION_CODE_TYPES.includes(row.schoolType)
}

export function enrolmentRowEmpty(row: EnrolmentRow): boolean {
  return (
    row.enroledAt === '' &&
    row.schoolType === '' &&
    row.schoolYear.trim() === '' &&
    row.educationCode.trim() === '' &&
    !row.cancelled
  )
}
export function enroledAtError(row: EnrolmentRow): EnrolmentErrorKey | '' {
  if (enrolmentRowEmpty(row)) return ''
  return row.enroledAt === '' ? 'enroledAtRequired' : ''
}
export function schoolTypeError(row: EnrolmentRow): EnrolmentErrorKey | '' {
  if (enrolmentRowEmpty(row)) return ''
  return row.schoolType === '' ? 'schoolTypeRequired' : ''
}
export function schoolYearError(row: EnrolmentRow): EnrolmentErrorKey | '' {
  // Rule (1) above: GR, SP and SAM — and ONLY those — must carry a school year; for every
  // other type the field is hidden and not validated.
  if (!showsSchoolYear(row)) return ''
  const value = row.schoolYear.trim()
  if (value === '') return 'schoolYearRequiredForGR'
  if (!/^\d+$/.test(value)) return 'schoolYearRange'
  const year = Number(value)
  return year >= 1 && year <= 10 ? '' : 'schoolYearRange'
}
// Rule (1) + (2) above: GY and VUXGY — and ONLY those — must carry an education code, and
// it must be a real value, not the empty string the validator would wrongly accept.
export function educationCodeError(row: EnrolmentRow): EnrolmentErrorKey | '' {
  if (!showsEducationCode(row)) return ''
  return row.educationCode.trim() === '' ? 'educationCodeRequiredForGY' : ''
}
export function enrolmentRowValid(row: EnrolmentRow): boolean {
  return (
    !enroledAtError(row) &&
    !schoolTypeError(row) &&
    !schoolYearError(row) &&
    !educationCodeError(row)
  )
}

/**
 * The `enrolments` array for a write body, built from the present rows per the
 * PRESERVATION rule — each row spreads its ORIGINAL loaded enrolment and overrides only
 * the edited fields, so fields the forms do not edit round-trip untouched.
 * - `programme` is NOT editable (no programmes endpoint to pick from; free-typing a UUID
 *   violates the picker rules, REQ-VAL-02/03) — it round-trips via the `...original`
 *   spread. TODO(UC-X-01): a programme reference picker.
 * - `specification` is deliberately NOT editable (product decision): a loaded value
 *   round-trips via the `...original` spread, and a new enrolment never carries one.
 * - There is deliberately NO startDate/endDate: the ingest Enrolment schema has none
 *   (UC-PER-05 notes; the sample payloads are out of spec).
 *
 * Returns `[]` for "no enrolments"; the CALLER omits the key in that case.
 */
export function toEnrolments(rows: EnrolmentRow[]): Enrolment[] {
  return rows
    .filter((row) => !enrolmentRowEmpty(row))
    .map((row) => {
      const original = row.original
      // Preserve the original enroledAt (incl. its readOnly displayName) ONLY when
      // the id is unchanged; a re-picked org becomes a fresh ObjectReference.
      const enroledAt: ObjectReference =
        original && original.enroledAt.id === row.enroledAt
          ? original.enroledAt
          : { id: row.enroledAt }
      const enrolment: Enrolment = {
        ...(original ?? {}),
        enroledAt,
        schoolType: row.schoolType as SchoolType,
      }
      // A hidden field (see `showsSchoolYear`) is not written: its key is whatever the
      // original carried, untouched. Unless the school type changed: the old type's field
      // describes an enrolment that no longer exists (a GY row with "Årskurs 9").
      if (original && original.schoolType !== row.schoolType) {
        delete enrolment.schoolYear
        delete enrolment.educationCode
      }
      if (showsSchoolYear(row)) {
        const year = row.schoolYear.trim()
        if (year !== '') enrolment.schoolYear = Number(year)
        else delete enrolment.schoolYear
      }
      if (showsEducationCode(row)) {
        const educationCode = row.educationCode.trim()
        if (educationCode) enrolment.educationCode = educationCode
        else delete enrolment.educationCode
      }
      if (row.cancelled) enrolment.cancelled = true
      else delete enrolment.cancelled
      return enrolment
    })
}

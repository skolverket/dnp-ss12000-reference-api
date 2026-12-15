// The rules the person CREATE and EDIT forms share: row types and factories, validation
// messages and the email payload. A rule that exists only in the UI must not be able to
// drift between the two forms that implement it. State, lifecycle, dirty tracking and the
// rest of the payload stay in each view: those genuinely differ.
//
// Each form keeps its own i18n namespace, so every message takes the `form` it is for.
import type { Email, EmailType, SecurityMarking } from '@/api'
import type { SelectOption } from '@/components/kit'
import { t } from '@/i18n'
import { EPPN_MAX_LENGTH, EPPN_RE } from '@/utils/eppn'
import { hasValidCivicNoCharacters, shouldWarnPersonnummer } from '@/utils/personnummer'
import { externalIdentifierRowEmpty, type ExternalIdentifierRow } from '@/utils/externalIdentifier'

export type PersonForm = 'createForm' | 'editForm'

// Pragmatic email format (REQ-VAL-01): non-empty local@domain.tld.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// ISO 3166-1 alpha-2 nationality: exactly two letters (REQ-VAL-01).
const ALPHA2_RE = /^[A-Za-z]{2}$/

export interface EmailRow {
  key: number
  value: string
  /** Held as a plain string for SelectField binding ('' = nothing selected). */
  type: string
  /**
   * D17 — did this email arrive from the SERVER with no `type` at all?
   *
   * `type` above cannot answer that: SelectField binds a string and '' already means
   * "nothing selected", so a loaded typeless email and a row the user has not filled in yet
   * are indistinguishable by value. They must not be treated alike — see `emailTypeError`,
   * the one place this flag is read.
   *
   * Set ONCE, at load, and never cleared: the exemption is a property of the RECORD, not of
   * what the user has done since. `false` for every row `newEmailRow()` creates, and so for
   * every row on the create form.
   */
  typeAbsentOnLoad: boolean
  touched: boolean
}

export function newEmailRow(key: number): EmailRow {
  // `typeAbsentOnLoad: false` — a row the USER adds is never exempt from the required rule
  // (D17). Nothing arrived without a type; nothing has been chosen yet.
  return { key, value: '', type: '', typeAbsentOnLoad: false, touched: false }
}

export function newExternalIdentifierRow(key: number): ExternalIdentifierRow {
  // `original: null` — nothing was loaded for a row the user adds. `globallyUnique: false`
  // is a real, saveable value, not a placeholder for "unset".
  return { key, original: null, context: '', value: '', globallyUnique: false, touched: false }
}

// Vue mutated the reactive row objects in place; signals need a new array, so every row
// edit replaces the one row (matched by its stable `key`) with a patched copy.
export function patchRow<T extends { key: number }>(
  rows: T[],
  key: number,
  patch: Partial<T>,
): T[] {
  return rows.map((row) => (row.key === key ? { ...row, ...patch } : row))
}

// --- Enum SelectField options: VALUES stay exact Swedish literals (REQ-UX-13), labels come
// from the shared i18n catalogs. ---
export function securityMarkingOptions(): SelectOption[] {
  return (['Ingen', 'Sekretessmarkering', 'Skyddad folkbokföring'] as SecurityMarking[]).map(
    (value) => ({ value, label: t(`persons.securityMarking.${value}`) }),
  )
}
// ⚠ KEEP `as EmailType[]`: it is the only check that these four literals ARE the
// vocabulary `EmailType` declares, so a typo fails to compile.
export function emailTypeOptions(): SelectOption[] {
  return (['Privat', 'Skola elev', 'Skola personal', 'Arbete övrigt'] as EmailType[]).map(
    (value) => ({ value, label: t(`persons.emailType.${value}`) }),
  )
}

// --- Validation (REQ-VAL-01). ---

// EPPN: required, well-formed (EPPN_RE) and at most EPPN_MAX_LENGTH characters — ONE input
// has no second entry to collide with; uniqueness across persons is the server's.
export function eppnError(form: PersonForm, eppn: string): string {
  const value = eppn.trim()
  if (value === '') return t(`persons.${form}.errors.eppnRequired`)
  if (!EPPN_RE.test(value)) return t(`persons.${form}.errors.eppnFormat`)
  return value.length > EPPN_MAX_LENGTH
    ? t(`persons.${form}.errors.eppnLength`, { max: EPPN_MAX_LENGTH })
    : ''
}

// D25 — an empty nationality is LEGAL and the save sends 'SE' for it: the schema types
// `nationality` as `["string", "null"]`, while ALPHA2_RE rejects '' as well as a malformed
// code — so only a NON-EMPTY value is format-checked here, and the empty one is resolved at
// payload assembly. The 'SE' literal MIRRORS the gateway default (PersonCivicNo.java) and
// MUST stay equal to it.
export function nationalityError(form: PersonForm, nationality: string): string {
  const value = nationality.trim()
  if (value === '') return ''
  return ALPHA2_RE.test(value) ? '' : t(`persons.${form}.errors.nationalityFormat`)
}

// civicNo is required non-empty, digits, "TF" and "-" only.
export function civicNoError(form: PersonForm, civicNo: string): string {
  const value = civicNo.trim()
  if (value === '') return t(`persons.${form}.errors.civicNoRequired`)
  return hasValidCivicNoCharacters(value) ? '' : t(`persons.${form}.errors.civicNoFormat`)
}

// Personnummer SOFT warning (policy): never gates submit; empty and disallowed characters
// are the blocking error's job. TF-numbers never warn.
export function civicNoWarning(form: PersonForm, civicNo: string): string {
  const value = civicNo.trim()
  if (value === '' || !hasValidCivicNoCharacters(value)) return ''
  return shouldWarnPersonnummer(value) ? t(`persons.${form}.errors.civicNoWarning`) : ''
}

// Emails: a row is "present" once value OR type is set; a present row needs a valid email
// AND a type (stricter than the schema on purpose, D5). Fully-empty rows are ignored
// (pruned on submit).
//
// D17 — a LOADED typeless row is present even with both fields empty: holding the absent
// type as '' would otherwise make it look never-filled-in once its address is cleared, so
// it would be pruned and the email would vanish from the PUT with no error shown.
// Removing an email is what the row's remove button is for.
export function emailRowPresent(row: EmailRow): boolean {
  return row.value.trim() !== '' || row.type !== '' || row.typeAbsentOnLoad
}
export function emailValueError(form: PersonForm, row: EmailRow): string {
  if (!emailRowPresent(row)) return ''
  const value = row.value.trim()
  if (value === '') return t(`persons.${form}.errors.emailValueRequired`)
  return EMAIL_RE.test(value) ? '' : t(`persons.${form}.errors.emailFormat`)
}
export function emailTypeError(form: PersonForm, row: EmailRow): string {
  if (!emailRowPresent(row)) return ''
  // D17 — a row whose email ARRIVED with no type is exempt from the required rule (the
  // schema permits one; the rule exists to stop a USER creating a typeless email). It needs
  // `typeAbsentOnLoad` AND an empty selection, so `newEmailRow()` rows are untouched and
  // picking a type leaves this branch for good.
  if (row.typeAbsentOnLoad && row.type === '') return ''
  return row.type === '' ? t(`persons.${form}.errors.emailTypeRequired`) : ''
}

// Present rows only (empty rows pruned; present rows are valid because the form's isValid
// gates the submit). D17 — `type` is OMITTED, not sent as `null` (or as `undefined`, which
// would still put the key on the object), for an email that arrived without one. An empty
// `row.type` can only be the exempt loaded case here.
export function toEmails(rows: EmailRow[]): Email[] {
  return rows.filter(emailRowPresent).map((row) => {
    const email: Email = { value: row.value.trim() }
    if (row.type !== '') email.type = row.type
    return email
  })
}

// External identifiers (UC-X-06). THE UI IS STRICTER THAN THE VALIDATOR HERE, ON PURPOSE:
// person.schema.json enforces PRESENCE only, so `{ context: "", value: "", globallyUnique:
// true }` is ACCEPTED 201 and stores a junk identifier. A fully-empty row stays SILENT and is
// pruned on submit; ticking the checkbox alone is an edit, so such a row DOES raise both
// required errors. No rule of any kind on `globallyUnique`: a checkbox is ALWAYS set, to
// `true` or to the equally legitimate `false`.
export function externalIdentifierContextError(
  form: PersonForm,
  row: ExternalIdentifierRow,
): string {
  if (externalIdentifierRowEmpty(row)) return ''
  return row.context.trim() === ''
    ? t(`persons.${form}.externalIdentifiers.errors.contextRequired`)
    : ''
}
export function externalIdentifierValueError(form: PersonForm, row: ExternalIdentifierRow): string {
  if (externalIdentifierRowEmpty(row)) return ''
  return row.value.trim() === ''
    ? t(`persons.${form}.externalIdentifiers.errors.valueRequired`)
    : ''
}

// Enrolments: the rules — and WHY each exists — live in src/app/utils/enrolment.ts; they
// return an i18n key, localised here.
export function enrolmentErrorMessage(form: PersonForm, key: string): string {
  return key ? t(`persons.${form}.enrolments.errors.${key}`) : ''
}

/** A row's message, shown once that row was touched or a submit was attempted. */
export function shownRowError(
  row: { touched: boolean },
  message: string,
  submitAttempted: boolean,
): string {
  if (!message) return ''
  return row.touched || submitAttempted ? message : ''
}

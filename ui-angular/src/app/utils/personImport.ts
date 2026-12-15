// UC-PER-07 — pure, side-effect-free helpers for the bulk person import flow.
// Kept out of PersonImportView so the CSV template, parsing, auto-mapping,
// chunking and payload building are unit-testable and the view stays thin.
//
// REQ-UX-09 (civicNo protection): this module NEVER logs. The raw civicNo cell
// lives only inside a parsed row's `raw` map; the view surfaces it solely through
// maskCivicNo and never renders it raw. buildPerson copies it straight into the
// wire payload without touching the console/telemetry.
//
// Scope (tech-lead decision): CSV only — no Excel. The downloadable template
// covers the whole workflow; a school admin exports CSV from their SIS.

import Papa from 'papaparse'
import type { Email, EmailType, Person, SecurityMarking } from '@/api'
import { normalizeCivicNo } from '@/utils/personnummer'

/** Target fields, in the exact order of the downloadable CSV template — its header row, and
 *  the exact strings auto-mapping matches on. */
export const IMPORT_FIELDS = [
  'givenName',
  'middleName',
  'familyName',
  'civicNo',
  'nationality',
  'eduPersonPrincipalNames',
  'email',
  'emailType',
  'securityMarking',
] as const

export type ImportField = (typeof IMPORT_FIELDS)[number]

/** Mappings a dry-run requires (the REQ-VAL-01 Person required set). */
export const REQUIRED_FIELDS: readonly ImportField[] = [
  'givenName',
  'familyName',
  'civicNo',
  'eduPersonPrincipalNames',
]

/**
 * Sentinel for an unmapped target field. SelectField needs a non-empty option
 * value (an empty string collides with reka-ui's placeholder state), so "not
 * mapped" is this token rather than ''.
 */
export const UNMAPPED = '__unmapped__'

/**
 * PRODUCT RULE: exactly ONE EPPN per person, so an EPPN cell holds ONE value.
 *
 * This constant is no longer a separator to split on — it is the character whose
 * presence REJECTS the row. A cell like 'a@skola.se;b@skola.se' is a row error
 * ('persons.import.rowErrors.eppnSingleOnly'), NOT a silent "take the first":
 * quietly discarding the second value would throw away data the user explicitly
 * typed, and a wrong-but-silent import is worse here than a loud row error.
 * Kept as a named constant so the check and the template copy agree on ';'.
 */
export const EPPN_SEPARATOR = ';'

/** Default chunk size and its clamp range (§4.4: no documented server cap). */
export const DEFAULT_CHUNK_SIZE = 100
export const MIN_CHUNK_SIZE = 10
export const MAX_CHUNK_SIZE = 500

export type FieldMapping = Record<ImportField, string>

export interface ParsedCsv {
  /** File header row, in file order. */
  headers: string[]
  /** One record per data row, keyed by file header. */
  records: Record<string, string>[]
}

/**
 * Build the downloadable CSV template: the header row + two example rows. One
 * email(+type) column pair only — a multi-email person is edited afterwards in
 * the person form; the import covers the bulk-create workflow.
 *
 * The eduPersonPrincipalNames cell holds exactly ONE EPPN (product rule) — both
 * example rows demonstrate a single value. The header keeps its PLURAL name: it
 * is both the API field name and the exact string auto-mapping matches on
 * (IMPORT_FIELDS), so renaming it would break every CSV users
 * already have. Only its semantics narrowed, not its spelling.
 */
export function buildTemplateCsv(): string {
  const rows: string[][] = [
    [...IMPORT_FIELDS],
    [
      'Anna',
      '',
      'Andersson',
      '20180113-2398',
      'SE',
      'anna@skola.se',
      'anna@privat.se',
      'Privat',
      'Ingen',
    ],
    ['Bruno', 'Karl', 'Bergström', '20170822-2391', 'SE', 'bruno@skola.se', '', '', 'Ingen'],
  ]
  return Papa.unparse(rows)
}

/**
 * Parse a CSV string in header-row mode. papaparse owns the quoting/delimiter
 * handling; empty lines are skipped. `headers` is the file's header row (in file
 * order); `records` are the data rows keyed by header. All values are coerced to
 * string (papaparse can hand back non-strings for numeric-looking cells only with
 * dynamicTyping, which we do NOT enable).
 */
export function parseCsv(text: string): ParsedCsv {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  })
  const headers = result.meta.fields ?? []
  const records = result.data.map((record) => {
    const row: Record<string, string> = {}
    for (const header of headers) {
      const value = record[header]
      row[header] = value == null ? '' : String(value)
    }
    return row
  })
  return { headers, records }
}

/**
 * Auto-map file headers to target fields by EXACT template-header match; every
 * unmatched field starts UNMAPPED. A file produced from the template maps every
 * field automatically; a renamed header leaves its field unmapped (and, if
 * required, blocks the dry-run).
 */
export function autoMap(headers: string[]): FieldMapping {
  const present = new Set(headers)
  const mapping = {} as FieldMapping
  for (const field of IMPORT_FIELDS) {
    mapping[field] = present.has(field) ? field : UNMAPPED
  }
  return mapping
}

/** Required fields still unmapped — a non-empty result blocks the dry-run. */
export function missingRequiredMappings(mapping: FieldMapping): ImportField[] {
  return REQUIRED_FIELDS.filter((field) => mapping[field] === UNMAPPED)
}

/** Resolve one target field's trimmed cell value for a row via the mapping. */
export function resolveValue(
  raw: Record<string, string>,
  mapping: FieldMapping,
  field: ImportField,
): string {
  const header = mapping[field]
  if (header === UNMAPPED) return ''
  return (raw[header] ?? '').trim()
}

/** Split `items` into consecutive chunks of at most `size` (last may be smaller). */
export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

/** Clamp a (possibly NaN) chunk size to the 10–500 range, falling back to default. */
export function clampChunkSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CHUNK_SIZE
  const rounded = Math.round(value)
  return Math.min(MAX_CHUNK_SIZE, Math.max(MIN_CHUNK_SIZE, rounded))
}

/**
 * Build the Person wire payload for one row, mirroring PersonCreateView.onSubmit:
 * required scalars + EPPN array + grouped civicNo (nationality defaults 'SE') +
 * securityMarking (defaults 'Ingen'); optional middleName and a single email are
 * omitted when empty. `id` is the row's STABLE UUID (idempotent-retry safety).
 *
 * Assumes the row already passed validation — enum casts here are safe because
 * validateRow rejected any out-of-enum value before import, and the EPPN cell is
 * guaranteed non-empty and free of ';' (see EPPN_SEPARATOR).
 */
export function buildPerson(
  id: string,
  raw: Record<string, string>,
  mapping: FieldMapping,
): Person {
  const nationality = resolveValue(raw, mapping, 'nationality') || 'SE'
  const securityMarking = (resolveValue(raw, mapping, 'securityMarking') ||
    'Ingen') as SecurityMarking

  const person: Person = {
    id,
    givenName: resolveValue(raw, mapping, 'givenName'),
    familyName: resolveValue(raw, mapping, 'familyName'),
    // ONE EPPN per person (product rule), but the wire field stays an ARRAY:
    // Person.eduPersonPrincipalNames is `string[]` in the SS 12000 schema with
    // minItems: 1 (see src/api/types.ts) — so we send a one-element array.
    eduPersonPrincipalNames: [resolveValue(raw, mapping, 'eduPersonPrincipalNames')],
    // The hyphen is allowed in the file but stripped before sending.
    civicNo: { value: normalizeCivicNo(resolveValue(raw, mapping, 'civicNo')), nationality },
    securityMarking,
  }

  const middleName = resolveValue(raw, mapping, 'middleName')
  if (middleName) person.middleName = middleName

  const emailValue = resolveValue(raw, mapping, 'email')
  if (emailValue) {
    const email: Email = {
      value: emailValue,
      // No `as EmailType`: UC-INF-59 widened `Email['type']` in src/api/types.ts to the
      // `string | null` src/main/resources/schema/email.schema.json declares, so the cast
      // asserted nothing. Membership of `EMAIL_TYPES` is CHECKED (not asserted) before a row
      // ever reaches here — src/views/persons/person-import-view.ts rejects an unlisted type.
      type: resolveValue(raw, mapping, 'emailType'),
    }
    person.emails = [email]
  }

  return person
}

/**
 * The email-type vocabulary this APP offers (exact Swedish literals, REQ-UX-13).
 *
 * NOT an enum off the wire: src/main/resources/schema/email.schema.json puts no `enum` on
 * `email.type` (UC-INF-59), so this list bounds what the import ACCEPTS, not what a stored
 * record may hold. The `readonly EmailType[]` annotation is load-bearing — it is what makes a
 * typo here a compile error instead of a value the import silently rejects at runtime.
 */
export const EMAIL_TYPES: readonly EmailType[] = [
  'Privat',
  'Skola elev',
  'Skola personal',
  'Arbete övrigt',
]

/** securityMarking enum values (exact Swedish literals, REQ-UX-13). */
export const SECURITY_MARKINGS: readonly SecurityMarking[] = [
  'Ingen',
  'Sekretessmarkering',
  'Skyddad folkbokföring',
]

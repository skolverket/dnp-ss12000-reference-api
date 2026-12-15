// The external-identifier TRIPLET rule (UC-X-06), shared by the two person forms.
//
// WHY THIS IS A MODULE AND NOT TWO INLINE COPIES. The non-emptiness rule below is the
// ONLY thing standing between a user and a junk identifier, because the server does not
// enforce it: `src/main/resources/schema/person.schema.json` — the schema that validates
// writes — declares each `externalIdentifiers` item with
// `required: ["value", "context", "globallyUnique"]` and NO `minLength` on either string.
// It therefore enforces PRESENCE, not non-emptiness, and a PUT carrying
// `{ context: "", value: "", globallyUnique: true }` is ACCEPTED 201 (probed live against
// the running gateway). A rule that exists only in the UI must not be able to drift
// between the two forms that implement it — the same argument src/utils/personnummer.ts
// makes for the soft civicNo check, and the third time this codebase has met this exact
// schema pattern after `educationCode: ''` and `groups: []`.
//
// WHAT IS DELIBERATELY *NOT* HERE: the markup. Each view inlines its own rows, matching
// the email and enrolment row editors those views already carry (and keeping each form's
// own i18n namespace), so this module holds the rule and nothing else.
import type { ExternalIdentifier } from '@/api'

/**
 * One editable row. Carries `key` so add/remove keeps each input bound to the right row
 * (index keys would rebind on splice) — the same shape as EmailRow/EnrolmentRow.
 */
export interface ExternalIdentifierRow {
  key: number
  /**
   * The identifier as the SERVER sent it, or null for a row the user added. Spread on
   * save so any field this form does not edit round-trips untouched — the per-row
   * preservation rule person-edit-view.ts already applies to enrolments. Always null on
   * the create form: nothing was loaded there.
   */
  original: ExternalIdentifier | null
  context: string
  value: string
  /**
   * A REAL boolean, never a string: `globallyUnique: "true"` is rejected 400 by the
   * gateway (probed live), which is why this binds a checkbox and not a SelectField —
   * a select binds strings, and `"true"` would reach the wire.
   */
  globallyUnique: boolean
  touched: boolean
}

/**
 * A row the user has not filled in AT ALL — pruned on submit and silent in validation,
 * exactly like an empty email or enrolment row.
 *
 * Ticking the checkbox alone makes a row non-empty, so it raises its two required errors
 * instead of vanishing. That is the point: a tick is an edit, and silently discarding it
 * would be the data loss this project treats as worse than a loud error.
 */
export function externalIdentifierRowEmpty(row: ExternalIdentifierRow): boolean {
  return row.context.trim() === '' && row.value.trim() === '' && !row.globallyUnique
}

/**
 * THE ACCEPTANCE RULE, verbatim: an identifier is included in `PUT /persons` "only if all
 * three of `context`, `globallyUnique`, `value` are set".
 *
 * `globallyUnique` is deliberately NOT tested for truthiness. `false` is a SET value and a
 * legitimate one — a PUT with `globallyUnique: false` alongside a real context and value
 * is accepted 201 (probed live) — and a checkbox can only ever be `true` or `false`, so
 * "set" is unconditional for it. Treating `false` as missing would silently delete a saved
 * identifier the next time its person was edited. The two STRINGS are the whole test.
 */
export function externalIdentifierRowComplete(row: ExternalIdentifierRow): boolean {
  return row.context.trim() !== '' && row.value.trim() !== ''
}

/**
 * The `externalIdentifiers` array for a PUT body — complete rows only, trimmed.
 *
 * Filtering on COMPLETE rather than merely non-EMPTY is the acceptance rule stated where
 * it is observable: at payload assembly. Both person forms also BLOCK submit on a
 * half-filled row (see their `*Valid` computeds), so in practice a partial row never
 * reaches here — it stops at a visible required error rather than being dropped behind the
 * user's back. This filter is what makes the blank triplet the schema would accept
 * unreachable even so.
 *
 * Returns `[]` for "no identifiers"; the CALLER decides between omitting the key and
 * sending the array, because `PUT` replaces the whole document. Never emit `null` for an
 * empty set: `externalIdentifiers: null` is rejected 400 by the gateway (probed live),
 * while omitting the key entirely is accepted 201.
 */
export function toExternalIdentifiers(rows: ExternalIdentifierRow[]): ExternalIdentifier[] {
  return rows.filter(externalIdentifierRowComplete).map((row) => ({
    // Preserve anything the server sent that this form does not edit, then override the
    // three fields it does — the enrolment preservation idiom, applied per row.
    ...(row.original ?? {}),
    context: row.context.trim(),
    value: row.value.trim(),
    globallyUnique: row.globallyUnique,
  }))
}

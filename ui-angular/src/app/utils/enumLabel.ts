// UC-INF-45 — the runtime fallback for an enum label whose VALUE arrived off the WIRE.
//
// WHY THIS EXISTS. `src/main/resources/schema/duty.schema.json` — the schema the gateway
// validates writes against — declares `dutyRole` as a plain `"type": "string"` with NO
// `enum`. Any ingest client may therefore store any string, while `src/api/types.ts` types
// the field as a CLOSED string union. That type is a promise the contract does not make: a
// duty stored with `dutyRole: "Teacher"` type-checks as `DutyRole` all the way into `t()`,
// and vue-i18n answers a missing key with the KEY ITSELF — so the duty detail page
// rendered the literal string `duties.dutyRole.Teacher` as its <h1> and in the breadcrumb.
// Found by monkey-testing the built jar.
//
// HOW WIDE THE HOLE IS — read off the schema files rather than assumed, because the five
// namespaces this UI labels WIRE values through do NOT all behave the same way:
//   * no `enum` at all, so the value space is genuinely unbounded —
//     `dutyRole` (schema/duty.schema.json), `activityType` (schema/activity.schema.json),
//     `resourceType` (schema/log.schema.json declares `["string","null"]`,
//     schema/statistics.schema.json declares `"string"`);
//   * `enum` PRESENT, so the gateway rejects an unlisted value on WRITE —
//     `groupType` (schema/group.schema.json, 8 values) and `severityLevel`
//     (schema/log.schema.json, [Info, Warning, Error]).
// Both groups are routed through this function anyway. A validated write path is not a
// guarantee about a READ: a record that predates an enum, or one written into the store by
// another system, comes back unvalidated — and a key path in a group's qualifier is exactly
// as unreadable as one in a duty's <h1>. What the schema does buy those two is that here
// the fallback is defence in depth rather than the primary answer.
//
// ⚠ DO NOT "FIX" A REPORT OF THIS BY ADDING THE OFFENDING VALUE TO THE CATALOGS — not for
// the three fields above that have no enum. Their value space cannot be enumerated, so the
// next unknown value is one ingest call away and the catalogs can never be complete. They
// stay exactly the contract literals (REQ-UX-13); this function is what keeps an unlisted
// value readable. (For `groupType` and `severityLevel` the judgement is the opposite: a
// value their schema enum LISTS but the catalogs do not is a real catalog gap, and the fix
// is to add it to BOTH locales.)
//
// tests/i18nEnumCoverage.spec.ts is the separate, opposite guard: the values the APP itself
// offers in a select are bounded and app-owned, so a missing key THERE is our bug and must
// fail the build rather than fall back quietly.
//
// WHAT IT RENDERS: the RAW WIRE VALUE (`Teacher`), never a neutral "unknown role"
// stand-in and never a decorated one. Precedent C7 / UC-ACT-03 — an unresolvable value is
// reported HONESTLY rather than papered over: `Teacher` tells the reader, and whoever they
// escalate to, what the record actually holds, while "Okänd roll" destroys exactly that
// information and leaves nobody able to act on it.
//
// ⚠ WHY `te()` AND NOT `t(key) === key`. Both spot the missing key, but only `te()` leaves
// the TEST-TIME guard intact. tests/helpers/mountWithI18n.ts installs a vue-i18n `missing`
// handler that THROWS, so any spec rendering a key absent from BOTH catalogs fails loudly
// instead of quietly asserting on a dotted path. Measured against vue-i18n 10: `te()` never
// invokes that handler, while `t()` always does — including `t(key, {}, { default })`, which
// does NOT suppress it. Probing with `t()` first would make this fallback untestable and the
// guard unusable in the same stroke.

/**
 * The i18n surface an enum label needs: an existence check and a lookup, nothing else.
 *
 * Declared structurally rather than as vue-i18n's `Composer` so this stays a PURE function
 * of its arguments — the same reason utils/format.ts takes `locale` instead of reaching for
 * `useI18n()`. A `Composer` satisfies it, so a view or a composable passes its `useI18n()`
 * result straight in, and a unit test passes `createTestI18n().global` with no component
 * mounted at all.
 */
export interface EnumLabelI18n {
  t: (key: string) => string
  te: (key: string) => boolean
}

/**
 * The localised label for `value` inside `namespace`, or `value` itself when neither
 * catalog knows it.
 *
 * `namespace` is the catalog path WITHOUT the trailing dot, e.g. `'duties.dutyRole'`.
 *
 * `value` is a required non-empty string: every optional field is guarded at the CALL SITE
 * because the empty rendering differs by surface (a table cell shows '—', a chip qualifier
 * shows '', a sort value is `undefined`), and centralising that here would force one of
 * those three on the other two.
 *
 * NB `te()` asks the CURRENT locale only. A key present in `en` but missing from `sv-SE`
 * would therefore render as the raw value rather than as the English string — a state
 * tests/i18nKeyParity.spec.ts exists to make impossible, and the reason this function is
 * not the place to re-check the fallback chain.
 */
export function enumLabel(i18n: EnumLabelI18n, namespace: string, value: string): string {
  const key = `${namespace}.${value}`
  return i18n.te(key) ? i18n.t(key) : value
}

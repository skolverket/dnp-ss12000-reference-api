// Date-picker value → query-parameter value (REQ-API-00).
//
// A SIBLING of format.ts rather than a function inside it, deliberately. format.ts is
// INBOUND display formatting: it turns a wire timestamp into display text. This is the
// OUTBOUND direction — a UI control's value turned into the exact literal the gateway
// will parse (RFC 3339 is the contract's format, not the reader's). `utils/` already
// holds one single-purpose module per concern (sort, personnummer, personImport), so a
// named sibling is the pattern here.
//
// WHY THIS EXISTS AT ALL — a real 400, twice over.
//
// `RequestHelper.parseQueryOptions` (src/main/java/.../common/helper/RequestHelper.java)
// runs `OffsetDateTime.parse(value)` on ONE case group and turns a
// `DateTimeParseException` into an IllegalArgumentException → 400. The group is:
//
//   meta.created.before   meta.created.after
//   meta.modified.before  meta.modified.after
//   before                after
//
// `OffsetDateTime.parse` needs a date AND a time AND an offset. A native
// `<input type="date">` yields `YYYY-MM-DD`, which it REJECTS — so any picker wired
// straight into one of those six params 400s on every use. That is exactly how it
// shipped for `meta.modified.after` in the organisation list (UC-ORG-01) and survived
// review: the spec asserted the param was SENT, never that its value was parseable.
//
// Params NOT in that group fall to `parseQueryOptions`' `default:` branch, so they never
// reach `OffsetDateTime.parse` and do not need this. Read that as a warning, not a
// convenience: that same `default:` branch is where an UNDECLARED param is silently
// dropped. The date windows this note used to cite as examples (`startDate.onOrBefore`,
// `endDate.onOrAfter`, …) are undeclared on every collection and are therefore no longer
// present in src/api/params.ts at all — they cannot be sent. Only add a call here for a
// param in the group above.

/**
 * A `<input type="date">` value (`YYYY-MM-DD`) → the full RFC 3339 offset date-time the
 * parse-group params require, at the START of that day.
 *
 * MIDNIGHT IS TAKEN IN THE BROWSER'S OWN ZONE, with that zone's offset written out
 * (`2026-07-01T00:00:00+02:00`), not as UTC midnight. `<input type="date">` yields a
 * floating calendar date — the day the user reads off their own calendar — so
 * interpreting it in their zone is the faithful reading. UTC midnight is LATER than
 * local midnight everywhere east of Greenwich (two hours later in Swedish summer time),
 * so it would silently drop records from the early hours of the very day that was asked
 * for. Over-including a few hours is visible in the result; silently under-including is
 * the failure mode this project treats as the worse one.
 *
 * The offset is read from a Date built AT that local date, so it is the offset in force
 * THEN — summer/winter time is handled rather than assumed. That is why the conversion
 * cannot be a template string: the same picker value maps to `+01:00` in January and
 * `+02:00` in July for a Swedish reader.
 *
 * The result is fed to `buildQuery`, which percent-encodes it — required, because a bare
 * `+` in a query string decodes to a space and `…T00:00:00 02:00` is a 400.
 */
export function startOfDayOffsetDateTime(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const localMidnight = new Date(year, month - 1, day)
  // getTimezoneOffset() counts minutes BEHIND UTC (CEST → -120), so negate it.
  const offsetMinutes = -localMidnight.getTimezoneOffset()
  const sign = offsetMinutes < 0 ? '-' : '+'
  const absolute = Math.abs(offsetMinutes)
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0')
  const minutes = String(absolute % 60).padStart(2, '0')
  return `${date}T00:00:00${sign}${hours}:${minutes}`
}

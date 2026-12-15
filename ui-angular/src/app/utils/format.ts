// Value formatting (REQ-UX-13/16). Dates are NOT locale-aware: every timestamp
// renders as `YYYY-MM-DD HH:mm` in every locale (project rule — ISO date order,
// never anything else). Numbers/ids/dates use tabular figures at the call site
// (the `.tabular-nums` utility / DataTable numeric flag).

import type { Person, SecurityMarking } from '@/api'

/** Fully-masked personnummer — never leaks any digit (REQ-UX-09). */
const CIVIC_NO_FULLY_MASKED = '••••••••-••••'

/**
 * Format an ISO-8601 timestamp as `YYYY-MM-DD HH:mm` in the browser's own timezone,
 * regardless of the active locale. Returns '' for missing or unparseable input so
 * table cells and detail rows degrade quietly (REQ-UX-06).
 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Mask a personnummer for display in lists (REQ-UX-09, policy hard rules). The
 * FULL civicNo is NEVER rendered anywhere in a list; this always returns a masked
 * form. Branches:
 *
 *   - protected identity (`securityMarking` ≠ 'Ingen') OR a missing value →
 *     FULLY masked (`••••••••-••••`): no birth-date is leaked for a protected
 *     person, and there is nothing to show for a missing value.
 *   - otherwise → keep the birth-date, mask the last 4: normalise to digits only,
 *     then `<first 8 digits>-••••` (e.g. `197508121234` or `19750812-1234` →
 *     `19750812-••••`).
 *   - a value with fewer than 12 digits (too short / malformed) is FULLY masked
 *     rather than exposing a partial birth-date we cannot trust.
 *
 * Never log the input — callers must not pass it to console/telemetry either.
 */
export function maskCivicNo(
  value: string | undefined,
  securityMarking: SecurityMarking | undefined,
): string {
  if (!value) return CIVIC_NO_FULLY_MASKED
  // Protected identities never expose even the birth-date part.
  if (securityMarking && securityMarking !== 'Ingen') return CIVIC_NO_FULLY_MASKED

  const digits = value.replace(/\D/g, '')
  // A Swedish personnummer's birth-date part is 8 digits (YYYYMMDD) with a 4-digit
  // suffix. Anything shorter/odd is fully masked rather than half-revealed.
  if (digits.length < 12) return CIVIC_NO_FULLY_MASKED
  return `${digits.slice(0, 8)}-••••`
}

/** A person's full name: given, middle and family name in that order, skipping absent parts. */
export function personFullName(
  person: Pick<Person, 'givenName' | 'middleName' | 'familyName'>,
): string {
  return [person.givenName, person.middleName, person.familyName].filter(Boolean).join(' ')
}

// Person search-box → server param mapping (UC-PER-01).
//
// There is NO free-text `q` param on /persons (REQ-API-00). The one scoped
// search box maps a single query to EXACTLY ONE of the three standard §7.1
// person filters, using this honest heuristic:
//
//   1. contains `@`        → `eduPersonPrincipalName` (EPPN, an email-shaped id)
//   2. digits only (with   → `civicNo` (personnummer). The gateway matches all
//      optional `-`)          three params as case-insensitive substrings, so a
//                             digit fragment is a prefix/infix personnummer
//                             search. Hyphens are stripped before sending, since
//                             stored values are hyphen-free (utils/personnummer).
//   3. otherwise           → `nameContains`
//
// Only ONE param is ever produced per query, so a token-bearing next-page fetch
// (which must send only `{ pageToken }`) is never contaminated by search params.

import type { PersonListParams } from '@/api'
import { normalizeCivicNo } from '@/utils/personnummer'

/** The three standard person search params (mutually exclusive here). */
export type PersonSearchParam = 'nameContains' | 'civicNo' | 'eduPersonPrincipalName'

/** Digits with optional `-` separators, at least one digit once stripped. */
function looksLikeCivicNo(query: string): boolean {
  return /^\d+$/.test(normalizeCivicNo(query))
}

/**
 * Map a trimmed, non-empty search query to the single §7.1 param it targets.
 * Callers guard the empty case (an empty query means "no filter", not a param).
 */
export function personSearchParam(query: string): PersonSearchParam {
  if (query.includes('@')) return 'eduPersonPrincipalName'
  if (looksLikeCivicNo(query)) return 'civicNo'
  return 'nameContains'
}

/**
 * Build the `{ [param]: query }` fragment for a search query. Returns an empty
 * object for a blank query (the list is then unfiltered).
 */
export function personSearchParams(query: string): Partial<PersonListParams> {
  const trimmed = query.trim()
  if (!trimmed) return {}
  const param = personSearchParam(trimmed)
  return { [param]: param === 'civicNo' ? normalizeCivicNo(trimmed) : trimmed }
}

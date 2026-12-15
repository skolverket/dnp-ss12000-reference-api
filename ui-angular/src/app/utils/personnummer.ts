// Swedish personnummer format + Luhn checksum validation (UC-PER-03, policy).
//
// This is a UI NICETY only: the ingest schema types `civicNo.value` as a plain
// string and does NOT guarantee a server 400 on a bad format (UC-PER-03 business
// rules / REQ-VAL-01). The person create form uses this to show a soft, NON-
// blocking warning; it never gates submission.
//
// REQ-UX-09: never log the input. This module does no logging of any kind, so a
// personnummer never reaches the console/telemetry through it.

/**
 * Luhn (modulus-10) checksum over exactly 10 digits (the `YYMMDDNNNC` form). The
 * leftmost digit is weighted ×2; the sum of all digit-products must be ≡ 0 (mod 10).
 */
function luhnValid(tenDigits: string): boolean {
  let sum = 0
  for (let i = 0; i < 10; i++) {
    let digit = Number(tenDigits[i])
    // Weights alternate 2,1,2,1,… starting with ×2 on the first digit.
    if (i % 2 === 0) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

/**
 * Validate a Swedish personnummer's format + control digit.
 *
 * Accepts the 10-digit `YYMMDDNNNN` and 12-digit `YYYYMMDDNNNN` forms, with an
 * optional `-`/`+` separator before the last four digits. The Luhn check runs over
 * the 10-digit form (the century prefix of a 12-digit value is dropped first).
 *
 * This checks structure + checksum only — not that the birth date is a real
 * calendar date (coordination numbers add 60 to the day, etc.), which keeps the
 * soft warning from flagging otherwise-legitimate values.
 */
export function isValidPersonnummer(input: string): boolean {
  // Strip the optional separator; anything else non-digit makes it invalid.
  const cleaned = input.trim().replace(/[-+]/g, '')
  if (!/^\d{10}$/.test(cleaned) && !/^\d{12}$/.test(cleaned)) return false

  // Reduce to the 10-digit form the checksum is defined over.
  const tenDigits = cleaned.length === 12 ? cleaned.slice(2) : cleaned
  return luhnValid(tenDigits)
}

/**
 * BLOCKING character rule for a civicNo value: only digits, the literal "TF"
 * (uppercase) and "-" are allowed — no "+", spaces or other letters. The hyphen is
 * accepted as typed but never stored: see `normalizeCivicNo`.
 */
export function hasValidCivicNoCharacters(input: string): boolean {
  return /^(?:\d|TF|-)+$/.test(input.trim())
}

/** The civicNo value as sent to the backend: trimmed, every "-" removed. */
export function normalizeCivicNo(input: string): string {
  return input.trim().replace(/-/g, '')
}

/**
 * Whether the soft personnummer warning should be shown for a civicNo value.
 *
 * A value containing "TF" is a TF-number — a temporary identifier, not a
 * personnummer — so it is exempt from the format/checksum check and never warns.
 */
export function shouldWarnPersonnummer(input: string): boolean {
  if (input.includes('TF')) return false
  return !isValidPersonnummer(input)
}

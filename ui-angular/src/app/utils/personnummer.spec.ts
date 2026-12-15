import { describe, it, expect } from 'vitest'
import {
  hasValidCivicNoCharacters,
  isValidPersonnummer,
  normalizeCivicNo,
  shouldWarnPersonnummer,
} from '@/utils/personnummer'

// UC-PER-03 (policy): format + Luhn checksum, soft-warning helper. The known-valid
// test number 811218-9876 has a correct control digit; mutating the last digit
// breaks the checksum.
describe('isValidPersonnummer (UC-PER-03)', () => {
  it('accepts a valid 10-digit number with a hyphen separator', () => {
    expect(isValidPersonnummer('811218-9876')).toBe(true)
  })

  it('accepts a valid 10-digit number with no separator', () => {
    expect(isValidPersonnummer('8112189876')).toBe(true)
  })

  it('accepts a valid 10-digit number with a + separator (age 100+)', () => {
    expect(isValidPersonnummer('811218+9876')).toBe(true)
  })

  it('accepts a valid 12-digit number with and without a separator', () => {
    expect(isValidPersonnummer('198112189876')).toBe(true)
    expect(isValidPersonnummer('19811218-9876')).toBe(true)
  })

  it('rejects a wrong control digit (Luhn fails) in both lengths', () => {
    expect(isValidPersonnummer('811218-9875')).toBe(false)
    expect(isValidPersonnummer('198112189875')).toBe(false)
  })

  it('rejects the wrong length', () => {
    expect(isValidPersonnummer('81121898')).toBe(false)
    expect(isValidPersonnummer('81121898765')).toBe(false)
    expect(isValidPersonnummer('1981121898761')).toBe(false)
  })

  it('rejects garbage / non-digit input', () => {
    expect(isValidPersonnummer('')).toBe(false)
    expect(isValidPersonnummer('abc')).toBe(false)
    expect(isValidPersonnummer('not-a-number')).toBe(false)
    expect(isValidPersonnummer('8112189876x')).toBe(false)
  })
})

describe('shouldWarnPersonnummer (UC-PER-03)', () => {
  it('warns for an invalid personnummer and not for a valid one', () => {
    expect(shouldWarnPersonnummer('811218-9875')).toBe(true)
    expect(shouldWarnPersonnummer('811218-9876')).toBe(false)
  })

  it('never warns for a TF-number', () => {
    expect(shouldWarnPersonnummer('20100101TF01')).toBe(false)
    expect(shouldWarnPersonnummer('100101TF01')).toBe(false)
  })
})

describe('hasValidCivicNoCharacters (UC-PER-03, blocking)', () => {
  it('accepts digits, "-" and "TF"', () => {
    expect(hasValidCivicNoCharacters('198112189876')).toBe(true)
    expect(hasValidCivicNoCharacters('19811218-9876')).toBe(true)
    expect(hasValidCivicNoCharacters('20100101TF01')).toBe(true)
    expect(hasValidCivicNoCharacters('20100101-TF01')).toBe(true)
    expect(hasValidCivicNoCharacters(' 198112189876 ')).toBe(true)
  })

  it('rejects "+", spaces and any other letters', () => {
    expect(hasValidCivicNoCharacters('811218+9876')).toBe(false)
    expect(hasValidCivicNoCharacters('811218 9876')).toBe(false)
    expect(hasValidCivicNoCharacters('20100101tf01')).toBe(false)
    expect(hasValidCivicNoCharacters('20100101T01')).toBe(false)
    expect(hasValidCivicNoCharacters('20100101AB01')).toBe(false)
  })
})

describe('normalizeCivicNo (UC-PER-03)', () => {
  it('trims and removes every "-" before the value is sent', () => {
    expect(normalizeCivicNo(' 19811218-9876 ')).toBe('198112189876')
    expect(normalizeCivicNo('20100101-TF01')).toBe('20100101TF01')
    expect(normalizeCivicNo('198112189876')).toBe('198112189876')
  })
})

import { describe, it, expect } from 'vitest'
import { personSearchParam, personSearchParams } from '@/composables/personSearch'

// UC-PER-01 search heuristic: one query → exactly ONE §7.1 param. No invented `q`.
describe('personSearchParam heuristic', () => {
  it('maps an @-bearing query to eduPersonPrincipalName (EPPN)', () => {
    expect(personSearchParam('anna@skola.se')).toBe('eduPersonPrincipalName')
    expect(personSearchParam('@partial')).toBe('eduPersonPrincipalName')
  })

  it('maps a digits-only query to civicNo', () => {
    expect(personSearchParam('197508121234')).toBe('civicNo')
    expect(personSearchParam('750812')).toBe('civicNo')
  })

  it('maps a hyphenated personnummer to civicNo (hyphens ignored)', () => {
    expect(personSearchParam('19750812-1234')).toBe('civicNo')
  })

  it('maps a plain-text name to nameContains', () => {
    expect(personSearchParam('Anna')).toBe('nameContains')
    expect(personSearchParam('Anna Andersson')).toBe('nameContains')
  })

  it('treats a short digit run as a partial civicNo (the gateway substring-matches)', () => {
    expect(personSearchParam('123')).toBe('civicNo')
    expect(personSearchParam('1')).toBe('civicNo')
  })

  it('a hyphen alone is not a civicNo', () => {
    expect(personSearchParam('-')).toBe('nameContains')
  })

  it('an @ takes precedence even over a digit-heavy query', () => {
    expect(personSearchParam('123456@x')).toBe('eduPersonPrincipalName')
  })
})

describe('personSearchParams builder', () => {
  it('returns an empty object for a blank query (unfiltered list)', () => {
    expect(personSearchParams('')).toEqual({})
    expect(personSearchParams('   ')).toEqual({})
  })

  it('produces exactly one param keyed by the heuristic', () => {
    expect(personSearchParams('Anna')).toEqual({ nameContains: 'Anna' })
    expect(personSearchParams('197508121234')).toEqual({ civicNo: '197508121234' })
    expect(personSearchParams('a@b.se')).toEqual({ eduPersonPrincipalName: 'a@b.se' })
  })

  it('sends a civicNo query without hyphens, matching the stored format', () => {
    expect(personSearchParams('19750812-1234')).toEqual({ civicNo: '197508121234' })
    expect(personSearchParams('0812-12')).toEqual({ civicNo: '081212' })
  })

  it('trims the query before mapping', () => {
    expect(personSearchParams('  Anna  ')).toEqual({ nameContains: 'Anna' })
  })
})

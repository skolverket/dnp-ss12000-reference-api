import { describe, it, expect } from 'vitest'
import { maskCivicNo } from '@/utils/format'

// REQ-UX-09 (policy hard rules): the FULL personnummer is never rendered. All
// branches of maskCivicNo are covered here.
describe('maskCivicNo (REQ-UX-09)', () => {
  const FULL = '••••••••-••••'

  it('masks the last 4 but keeps the birth-date for an unmarked person (12 digits)', () => {
    expect(maskCivicNo('197508121234', 'Ingen')).toBe('19750812-••••')
  })

  it('normalises a hyphenated value to the same masked form', () => {
    expect(maskCivicNo('19750812-1234', 'Ingen')).toBe('19750812-••••')
  })

  it('treats undefined securityMarking as unmarked (birth-date kept)', () => {
    expect(maskCivicNo('197508121234', undefined)).toBe('19750812-••••')
  })

  it('FULLY masks a Sekretessmarkering identity (no birth-date leak)', () => {
    expect(maskCivicNo('197508121234', 'Sekretessmarkering')).toBe(FULL)
  })

  it('FULLY masks a Skyddad folkbokföring identity', () => {
    expect(maskCivicNo('19750812-1234', 'Skyddad folkbokföring')).toBe(FULL)
  })

  it('FULLY masks a missing value', () => {
    expect(maskCivicNo(undefined, 'Ingen')).toBe(FULL)
    expect(maskCivicNo('', 'Ingen')).toBe(FULL)
  })

  it('FULLY masks a too-short / malformed value (fewer than 12 digits)', () => {
    expect(maskCivicNo('1975', 'Ingen')).toBe(FULL)
    expect(maskCivicNo('19750812', 'Ingen')).toBe(FULL)
    expect(maskCivicNo('abc', 'Ingen')).toBe(FULL)
  })

  it('never returns the full input value', () => {
    const value = '197508121234'
    expect(maskCivicNo(value, 'Ingen')).not.toContain('1234')
    expect(maskCivicNo(value, 'Sekretessmarkering')).not.toContain('19750812')
  })
})

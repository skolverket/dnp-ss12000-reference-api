import { describe, it, expect } from 'vitest'
import {
  newEnrolmentRow,
  showsSchoolYear,
  showsEducationCode,
  schoolYearError,
  educationCodeError,
  toEnrolments,
} from '@/utils/enrolment'

// The conditional enrolment rules mirror src/main/resources/schema/enrolment.schema.json:
// GR/SP/SAM require a school year (1–10), GY/VUXGY require an education code.
function row(overrides: Partial<ReturnType<typeof newEnrolmentRow>>) {
  return { ...newEnrolmentRow(1), enroledAt: 'org-1', ...overrides }
}

describe('enrolment school-type rules', () => {
  it.each(['GR', 'SP', 'SAM'])('%s shows and requires a school year', (schoolType) => {
    expect(showsSchoolYear(row({ schoolType }))).toBe(true)
    expect(schoolYearError(row({ schoolType }))).toBe('schoolYearRequiredForGR')
    expect(schoolYearError(row({ schoolType, schoolYear: '5' }))).toBe('')
  })

  it.each(['GY', 'VUXGY'])('%s shows and requires an education code', (schoolType) => {
    expect(showsEducationCode(row({ schoolType }))).toBe(true)
    expect(educationCodeError(row({ schoolType }))).toBe('educationCodeRequiredForGY')
    expect(educationCodeError(row({ schoolType, educationCode: 'NA' }))).toBe('')
  })

  it.each(['FS', 'GY', 'VUXGY'])('%s has no school year rule', (schoolType) => {
    expect(showsSchoolYear(row({ schoolType }))).toBe(false)
    expect(schoolYearError(row({ schoolType }))).toBe('')
  })

  it.each(['FS', 'GR', 'SP', 'SAM'])('%s has no education code rule', (schoolType) => {
    expect(showsEducationCode(row({ schoolType }))).toBe(false)
    expect(educationCodeError(row({ schoolType }))).toBe('')
  })

  it('accepts school years 1–10 and rejects 0 and 11', () => {
    expect(schoolYearError(row({ schoolType: 'GR', schoolYear: '1' }))).toBe('')
    expect(schoolYearError(row({ schoolType: 'GR', schoolYear: '10' }))).toBe('')
    expect(schoolYearError(row({ schoolType: 'GR', schoolYear: '0' }))).toBe('schoolYearRange')
    expect(schoolYearError(row({ schoolType: 'GR', schoolYear: '11' }))).toBe('schoolYearRange')
  })
})

describe('toEnrolments', () => {
  const loaded = { enroledAt: { id: 'org-1' }, schoolType: 'GR' as const, schoolYear: 9 }

  it('keeps a loaded hidden field while the school type is unchanged', () => {
    const fs = { enroledAt: { id: 'org-1' }, schoolType: 'FS' as const, schoolYear: 1 }
    expect(toEnrolments([row({ original: fs, schoolType: 'FS' })])).toEqual([fs])
  })

  it('drops the old school type’s field when the type changes', () => {
    const saved = toEnrolments([row({ original: loaded, schoolType: 'GY', educationCode: 'NA' })])
    expect(saved).toEqual([{ enroledAt: { id: 'org-1' }, schoolType: 'GY', educationCode: 'NA' }])
  })
})

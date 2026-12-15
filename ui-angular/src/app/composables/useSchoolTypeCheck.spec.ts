import { signal } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { groups, organisations, skolverketOpenData, type Group, type Organisation } from '@/api'
import { useGroupSchoolTypeCheck, useSchoolTypeCheck } from './useSchoolTypeCheck'
import { setSkolverketEnvironment } from './useSkolverketActivities'
import { stubLocalStorage } from '../../testing/helpers'

let schoolTypesMock: MockInstance<typeof skolverketOpenData.schoolTypesOfSchoolUnit>

/** Let the two chained lookups settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve))

const organisationId = signal('')
const schoolType = signal('')

/** The check owns an effect: create it in an injection context, then let the effect run. */
function create() {
  const { mismatch } = TestBed.runInInjectionContext(() =>
    useSchoolTypeCheck(organisationId, schoolType),
  )
  TestBed.tick()
  return mismatch
}

beforeEach(() => {
  stubLocalStorage()
  setSkolverketEnvironment('prod')
  organisationId.set('org-1')
  schoolType.set('GR')
  vi.spyOn(organisations, 'get').mockImplementation(
    async (id) => ({ id, schoolUnitCode: `code-of-${id}` }) as Organisation,
  )
  schoolTypesMock = vi
    .spyOn(skolverketOpenData, 'schoolTypesOfSchoolUnit')
    .mockResolvedValue(['GY'])
})

describe('useSchoolTypeCheck', () => {
  it('answers the unit’s school types on a mismatch, and null on a match or with nothing chosen', async () => {
    const mismatch = create()
    // Unknown until Skolverket has answered: never a verdict in the meantime.
    expect(mismatch()).toBeNull()
    await settled()

    expect(schoolTypesMock).toHaveBeenCalledWith('code-of-org-1')
    expect(mismatch()).toEqual(['GY'])

    schoolType.set('GY')
    expect(mismatch()).toBeNull()
    schoolType.set('')
    expect(mismatch()).toBeNull()
  })

  it('asks again for another school unit and for another environment, dropping the old answer', async () => {
    const mismatch = create()
    await settled()
    expect(mismatch()).toEqual(['GY'])

    organisationId.set('org-2')
    TestBed.tick()
    expect(mismatch()).toBeNull()
    await settled()
    expect(schoolTypesMock).toHaveBeenLastCalledWith('code-of-org-2')

    setSkolverketEnvironment('dev')
    TestBed.tick()
    await settled()
    expect(schoolTypesMock).toHaveBeenCalledTimes(3)

    // No school unit chosen: nothing to ask.
    organisationId.set('')
    TestBed.tick()
    await settled()
    expect(schoolTypesMock).toHaveBeenCalledTimes(3)
    expect(mismatch()).toBeNull()
  })

  it('ignores a slow answer for the school unit the user has left', async () => {
    let answerFirst!: (types: string[]) => void
    schoolTypesMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    const mismatch = create()
    await settled()

    schoolTypesMock.mockResolvedValue(['GR'])
    organisationId.set('org-2')
    TestBed.tick()
    await settled()
    answerFirst(['GY'])
    await settled()

    // org-2 has GR, so there is no mismatch — the late 'GY' for org-1 did not win.
    expect(mismatch()).toBeNull()
  })
})

describe('useGroupSchoolTypeCheck', () => {
  const rows = signal<{ id: string; label: string }[]>([])
  const wanted = signal('')
  let lookupMock: MockInstance<typeof groups.lookup>

  const found = (...data: Partial<Group>[]) => ({ data: data as Group[], pageToken: null })

  function create() {
    const others = TestBed.runInInjectionContext(() => useGroupSchoolTypeCheck(rows, wanted))
    TestBed.tick()
    return others
  }

  beforeEach(() => {
    rows.set([
      { id: 'g-1', label: '7A' },
      { id: 'g-2', label: '7B' },
    ])
    wanted.set('GR')
    lookupMock = vi
      .spyOn(groups, 'lookup')
      .mockResolvedValue(found({ id: 'g-1', schoolType: 'GY' }, { id: 'g-2', schoolType: 'GR' }))
  })

  it('names the groups of another school type from ONE lookup, asked again only when the rows change', async () => {
    const others = create()
    expect(others()).toEqual([])
    await settled()

    expect(lookupMock).toHaveBeenCalledTimes(1)
    expect(lookupMock).toHaveBeenCalledWith({ ids: ['g-1', 'g-2'] })
    expect(others()).toEqual(['7A (GY)'])

    // Another school type to compare with is answered from what is already known.
    wanted.set('GY')
    TestBed.tick()
    await settled()
    expect(lookupMock).toHaveBeenCalledTimes(1)
    expect(others()).toEqual(['7B (GR)'])

    rows.set([{ id: 'g-2', label: '7B' }])
    TestBed.tick()
    await settled()
    expect(lookupMock).toHaveBeenCalledTimes(2)
    expect(lookupMock).toHaveBeenLastCalledWith({ ids: ['g-2'] })
    expect(others()).toEqual(['7B (GR)'])
  })

  it('treats unknown as not wrong, and asks nothing without a school type to compare with', async () => {
    // g-1 is stored without a school type; the lookup omits g-2.
    lookupMock.mockResolvedValue(found({ id: 'g-1' }))
    const others = create()
    await settled()
    expect(others()).toEqual([])

    // A failed lookup leaves everything unknown.
    lookupMock.mockRejectedValue(new Error('gateway down'))
    rows.set([{ id: 'g-3', label: '7C' }])
    TestBed.tick()
    await settled()
    expect(others()).toEqual([])

    lookupMock.mockClear()
    wanted.set('')
    rows.set([{ id: 'g-4', label: '7D' }])
    TestBed.tick()
    await settled()
    expect(lookupMock).not.toHaveBeenCalled()
    expect(others()).toEqual([])
  })
})

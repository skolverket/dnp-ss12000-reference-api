import { TestBed } from '@angular/core/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { skolverketOpenData, type SkolverketActivity } from '@/api'
import {
  setSkolverketCustomUrl,
  setSkolverketEnvironment,
  skolverketCustomUrl,
  skolverketEnvironment,
  useSkolverketActivities,
} from './useSkolverketActivities'
import { stubLocalStorage } from '../../testing/helpers'

let listMock: MockInstance<typeof skolverketOpenData.activities>

const MATH_9: SkolverketActivity = {
  id: 'fb0d51bc-909a-5e94-9dcf-a7049fc17563',
  displayName: 'GRGRMAT01_9',
  activityType: 'Provaktivitet',
  schoolType: 'GR',
  schoolYear: 9,
}
const GERMAN_GY: SkolverketActivity = {
  id: '0a81cf1b-cf90-5f9c-8cb2-f7fd78b3f353',
  displayName: 'MODDEU02_GY',
  activityType: 'Provaktivitet',
  schoolType: 'GY',
}

/** Let a pending load settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve))

/** The composable owns an effect: create it in an injection context, then let the effect run. */
function create() {
  const skolverket = TestBed.runInInjectionContext(() => useSkolverketActivities())
  TestBed.tick()
  return skolverket
}

beforeEach(() => {
  // The environment is one module-level value and is stored: start every test on PROD, and
  // keep what a test stores away from the next one.
  stubLocalStorage()
  setSkolverketEnvironment('prod')
  listMock = vi.spyOn(skolverketOpenData, 'activities').mockResolvedValue([GERMAN_GY, MATH_9])
})

describe('useSkolverketActivities', () => {
  it('loads once up front and finds an id whatever its case or padding', async () => {
    const skolverket = create()
    expect(skolverket.loaded()).toBe(false)
    await settled()

    expect(skolverket.loaded()).toBe(true)
    expect(skolverket.find(`  ${MATH_9.id.toUpperCase()} `)).toEqual(MATH_9)
    expect(skolverket.find('c232ab00-9414-11ec-b909-0242ac120002')).toBeUndefined()

    // The picker reuses the same load: still one request.
    await skolverket.source.search('')
    expect(listMock).toHaveBeenCalledTimes(1)
  })

  it('searches by code, case-insensitively, sorted, with the school type as disambiguator', async () => {
    const { source } = create()

    expect(await source.search('')).toEqual({
      options: [
        { id: MATH_9.id, label: 'GRGRMAT01_9', disambiguator: 'GR 9' },
        { id: GERMAN_GY.id, label: 'MODDEU02_GY', disambiguator: 'GY' },
      ],
      pageToken: null,
    })
    expect((await source.search(' deu ')).options.map((option) => option.label)).toEqual([
      'MODDEU02_GY',
    ])
  })

  it('answers "unknown" while the list is unavailable, and the picker retry fetches again', async () => {
    listMock.mockRejectedValueOnce(new Error('offline'))
    const skolverket = create()
    await settled()

    expect(skolverket.loaded()).toBe(false)
    expect(skolverket.find(MATH_9.id)).toBeUndefined()

    // The retry: a fresh request, and the lookup comes alive with it.
    expect((await skolverket.source.search('')).options).toHaveLength(2)
    expect(listMock).toHaveBeenCalledTimes(2)
    expect(skolverket.find(MATH_9.id)).toEqual(MATH_9)
  })
})

describe('useSkolverketActivities — the Skolverket environment', () => {
  const TEST_ONLY: SkolverketActivity = { ...MATH_9, id: 'aaaaaaaa-2222-5222-8222-000000000002' }

  it('a change drops the list and loads the other environment; junk is ignored', async () => {
    const skolverket = create()
    await settled()
    expect(skolverket.find(MATH_9.id)).toEqual(MATH_9)

    listMock.mockResolvedValue([TEST_ONLY])
    setSkolverketEnvironment('test')
    TestBed.tick()
    // Dropped at once: the old environment's answer must not vouch for an id meanwhile.
    expect(skolverket.loaded()).toBe(false)
    await settled()

    expect(skolverketEnvironment()).toBe('test')
    expect(skolverket.find(MATH_9.id)).toBeUndefined()
    expect(skolverket.find(TEST_ONLY.id)).toEqual(TEST_ONLY)
    expect(listMock).toHaveBeenCalledTimes(2)

    // A URL is the tempting thing to store; as an environment only the names count.
    setSkolverketEnvironment('https://evil.example')
    setSkolverketEnvironment(undefined)
    TestBed.tick()
    expect(skolverketEnvironment()).toBe('test')
    expect(listMock).toHaveBeenCalledTimes(2)
  })

  it('ignores a slow answer for the environment the user has left', async () => {
    let answerProd!: (list: SkolverketActivity[]) => void
    listMock.mockReturnValueOnce(new Promise((resolve) => (answerProd = resolve)))
    const skolverket = create()

    listMock.mockResolvedValue([TEST_ONLY])
    setSkolverketEnvironment('test')
    TestBed.tick()
    await settled()
    answerProd([MATH_9])
    await settled()

    expect(skolverket.find(TEST_ONLY.id)).toEqual(TEST_ONLY)
    expect(skolverket.find(MATH_9.id)).toBeUndefined()
  })
})

describe('useSkolverketActivities — a custom address', () => {
  it('reloads an open screen when the address changes while `custom` is chosen, and only then', async () => {
    create()
    await settled()
    expect(listMock).toHaveBeenCalledTimes(1)

    // Given while PROD is chosen: remembered, but not what is being read.
    expect(setSkolverketCustomUrl('https://one.example.test/v1/')).toBe(true)
    TestBed.tick()
    await settled()
    expect(skolverketCustomUrl()).toBe('https://one.example.test/v1')
    expect(listMock).toHaveBeenCalledTimes(1)

    setSkolverketEnvironment('custom')
    TestBed.tick()
    await settled()
    expect(listMock).toHaveBeenCalledTimes(2)

    setSkolverketCustomUrl('https://two.example.test/v1')
    TestBed.tick()
    await settled()
    expect(listMock).toHaveBeenCalledTimes(3)

    // Not an address: refused, nothing changes, nothing reloads.
    expect(setSkolverketCustomUrl('two.example.test')).toBe(false)
    TestBed.tick()
    await settled()
    expect(skolverketCustomUrl()).toBe('https://two.example.test/v1')
    expect(listMock).toHaveBeenCalledTimes(3)
  })
})

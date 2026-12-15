import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  OPEN_DATA_ENVIRONMENT_KEY,
  OPEN_DATA_CUSTOM_URL_KEY,
  OPEN_DATA_ENVIRONMENTS,
  openDataCustomUrl,
  openDataEnvironment,
  setOpenDataCustomUrl,
  setOpenDataEnvironment,
  skolverketOpenData,
} from './openData'
import { stubLocalStorage } from '../../testing/helpers'

const MATH_9 = {
  id: 'fb0d51bc-909a-5e94-9dcf-a7049fc17563',
  displayName: 'GRGRMAT01_9',
  activityType: 'Provaktivitet',
  schoolType: 'GR',
  schoolYear: 9,
}
const HOUR = 60 * 60 * 1000

let fetchMock: Mock<(url: string, init?: RequestInit) => Promise<Response>>

/** The URLs requested so far. */
const requested = () => fetchMock.mock.calls.map(([url]) => url)

beforeEach(() => {
  stubLocalStorage()
  fetchMock = vi.fn(async () => new Response(JSON.stringify([MATH_9])))
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T08:00:00Z'))
})

describe('Skolverket open data — which environment', () => {
  it('is PROD by default, and an override is remembered', async () => {
    expect(openDataEnvironment()).toBe('prod')
    await skolverketOpenData.activities()
    expect(requested()).toEqual([`${OPEN_DATA_ENVIRONMENTS.prod}/activities`])

    setOpenDataEnvironment('dev')
    expect(openDataEnvironment()).toBe('dev')
    await skolverketOpenData.activities()
    expect(requested()[1]).toBe(`${OPEN_DATA_ENVIRONMENTS.dev}/activities`)
  })

  it('falls back to PROD for a stored value that is not one of the names', () => {
    // A URL is the tempting thing to paste here; as a NAME it must never become a request
    // target (an address of one's own goes through `custom`, which checks it).
    for (const junk of ['https://evil.example/open-data', 'PROD', 'toString', '']) {
      localStorage.setItem(OPEN_DATA_ENVIRONMENT_KEY, junk)
      expect(openDataEnvironment()).toBe('prod')
    }
  })

  it('sends a plain cross-origin GET: no credentials, no custom headers', async () => {
    await skolverketOpenData.activities()

    const init = fetchMock.mock.calls[0][1]!
    expect(init.credentials).toBe('omit')
    expect(init.headers).toEqual({ Accept: 'application/json' })
  })
})

describe('Skolverket open data — fetched once, refreshed once a day', () => {
  it('serves the stored copy for 24 hours, then fetches again', async () => {
    expect(await skolverketOpenData.activities()).toEqual([MATH_9])

    vi.setSystemTime(Date.now() + 23 * HOUR)
    expect(await skolverketOpenData.activities()).toEqual([MATH_9])
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 2 * HOUR)
    await skolverketOpenData.activities()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps one copy PER environment', async () => {
    await skolverketOpenData.activities()
    setOpenDataEnvironment('test')
    await skolverketOpenData.activities()
    expect(requested()).toEqual([
      `${OPEN_DATA_ENVIRONMENTS.prod}/activities`,
      `${OPEN_DATA_ENVIRONMENTS.test}/activities`,
    ])

    // Back to PROD inside the day: its own copy, no request.
    setOpenDataEnvironment('prod')
    await skolverketOpenData.activities()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('falls back to the expired copy when the refresh fails, and rejects when there is none', async () => {
    await skolverketOpenData.activities()
    vi.setSystemTime(Date.now() + 25 * HOUR)
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    expect(await skolverketOpenData.activities()).toEqual([MATH_9])

    setOpenDataEnvironment('dev')
    await expect(skolverketOpenData.activities()).rejects.toThrow('Failed to fetch')
  })

  it('treats an empty list as a failed fetch: never stored, and an older copy is kept', async () => {
    fetchMock.mockResolvedValueOnce(new Response('[]'))
    await expect(skolverketOpenData.activities()).rejects.toThrow('no activities')

    // Not stored: the next call asks again.
    expect(await skolverketOpenData.activities()).toEqual([MATH_9])
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // On a refresh, the expired copy beats an empty answer.
    vi.setSystemTime(Date.now() + 25 * HOUR)
    fetchMock.mockResolvedValueOnce(new Response('[]'))
    expect(await skolverketOpenData.activities()).toEqual([MATH_9])
  })

  it('rejects an answer that is not a list, and drops rows without id or displayName', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'nope' })))
    await expect(skolverketOpenData.activities()).rejects.toThrow('did not return a list')

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([MATH_9, { id: 7 }, null])))
    expect(await skolverketOpenData.activities()).toEqual([MATH_9])

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }))
    setOpenDataEnvironment('test')
    await expect(skolverketOpenData.activities()).rejects.toThrow('503')
  })
})

describe('Skolverket open data — the school types of a school unit', () => {
  const unit = (schoolTypes: unknown) =>
    new Response(JSON.stringify({ schoolUnitCode: '12187987', schoolTypes }))

  it('asks by school unit code in the environment in force, and returns the listed types', async () => {
    fetchMock.mockResolvedValue(
      unit([
        { schoolType: 'GR', dnpStatus: true },
        { schoolType: 'FKLASS', dnpStatus: false },
        { dnpStatus: false },
      ]),
    )
    setOpenDataEnvironment('dev')

    expect(await skolverketOpenData.schoolTypesOfSchoolUnit(' 12187987 ')).toEqual(['GR', 'FKLASS'])
    expect(requested()).toEqual([`${OPEN_DATA_ENVIRONMENTS.dev}/schoolUnits/code/12187987`])
  })

  it('cannot be steered to another path by the code', async () => {
    fetchMock.mockResolvedValue(unit([]))

    await skolverketOpenData.schoolTypesOfSchoolUnit('../../activities?x=1')

    expect(requested()[0]).toBe(
      `${OPEN_DATA_ENVIRONMENTS.prod}/schoolUnits/code/..%2F..%2Factivities%3Fx%3D1`,
    )
  })

  it('answers null — unknown, not "no school types" — for an unknown unit, a silent one and no code', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }))
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('99999901')).toBeNull()

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ schoolUnitCode: '1' })))
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('1')).toBeNull()

    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('  ')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    await expect(skolverketOpenData.schoolTypesOfSchoolUnit('2')).rejects.toThrow('500')
  })
})

describe('Skolverket open data — school unit answers are cached for a day too', () => {
  const unit = (...types: string[]) =>
    new Response(JSON.stringify({ schoolTypes: types.map((schoolType) => ({ schoolType })) }))

  it('asks once per school unit and environment inside 24 hours, the "unknown" answer included', async () => {
    fetchMock.mockImplementation(async () => unit('GR'))

    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('111')).toEqual(['GR'])
    vi.setSystemTime(Date.now() + 23 * HOUR)
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('111')).toEqual(['GR'])
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Another school unit, and the same one in another environment, are their own questions.
    await skolverketOpenData.schoolTypesOfSchoolUnit('222')
    setOpenDataEnvironment('dev')
    await skolverketOpenData.schoolTypesOfSchoolUnit('111')
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Skolverket not knowing a unit is an answer, and is not asked again either.
    fetchMock.mockImplementation(async () => new Response('{}', { status: 404 }))
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('333')).toBeNull()
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('333')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('asks again after a day, keeps the expired answer if that fails, and never stores a failure', async () => {
    fetchMock.mockImplementation(async () => unit('GR'))
    await skolverketOpenData.schoolTypesOfSchoolUnit('111')

    vi.setSystemTime(Date.now() + 25 * HOUR)
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('111')).toEqual(['GR'])
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await expect(skolverketOpenData.schoolTypesOfSchoolUnit('444')).rejects.toThrow(
      'Failed to fetch',
    )
    fetchMock.mockImplementation(async () => unit('GY'))
    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('444')).toEqual(['GY'])
  })

  it('treats a stored copy it cannot read as no copy', async () => {
    fetchMock.mockImplementation(async () => unit('GR'))
    await skolverketOpenData.schoolTypesOfSchoolUnit('111')
    const key = `skolverket-open-data.schoolTypes.${OPEN_DATA_ENVIRONMENTS.prod}/111`
    expect(localStorage.getItem(key)).not.toBeNull()
    localStorage.setItem(key, JSON.stringify({ fetchedAt: Date.now(), value: [7] }))

    expect(await skolverketOpenData.schoolTypesOfSchoolUnit('111')).toEqual(['GR'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('Skolverket open data — a custom address', () => {
  const CUSTOM = 'https://open-data.example.test/provtjanst/open-data/v1'

  it('stores a usable http(s) address without query, fragment, credentials or trailing slash', () => {
    expect(openDataCustomUrl()).toBe('')
    expect(
      setOpenDataCustomUrl(
        `  https://user:secret@open-data.example.test/provtjanst/open-data/v1/?x=1#top `,
      ),
    ).toBe(true)
    expect(openDataCustomUrl()).toBe(CUSTOM)

    expect(setOpenDataCustomUrl('http://localhost:8080/v1')).toBe(true)
    expect(openDataCustomUrl()).toBe('http://localhost:8080/v1')
  })

  it('refuses what is not an http(s) address, keeping the one in force', () => {
    setOpenDataCustomUrl(CUSTOM)

    for (const junk of [
      '',
      'open-data.example.test/v1',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'ftp://x.test',
    ])
      expect(setOpenDataCustomUrl(junk)).toBe(false)
    expect(openDataCustomUrl()).toBe(CUSTOM)

    // A hand-edited stored value is checked on the way out as well.
    localStorage.setItem(OPEN_DATA_CUSTOM_URL_KEY, 'javascript:alert(1)')
    expect(openDataCustomUrl()).toBe('')
  })

  it('is what `custom` reads from, with its own cached copy per address', async () => {
    setOpenDataCustomUrl(CUSTOM)
    setOpenDataEnvironment('custom')
    expect(openDataEnvironment()).toBe('custom')

    await skolverketOpenData.activities()
    await skolverketOpenData.schoolTypesOfSchoolUnit('111')
    await skolverketOpenData.activities()
    expect(requested()).toEqual([`${CUSTOM}/activities`, `${CUSTOM}/schoolUnits/code/111`])

    // Another address is another source: the first one's copy must not answer for it.
    setOpenDataCustomUrl('http://localhost:8080/v1')
    await skolverketOpenData.activities()
    expect(requested()[2]).toBe('http://localhost:8080/v1/activities')

    // The address is kept while a named environment is chosen, and that one is used.
    setOpenDataEnvironment('prod')
    await skolverketOpenData.activities()
    expect(requested()[3]).toBe(`${OPEN_DATA_ENVIRONMENTS.prod}/activities`)
    expect(openDataCustomUrl()).toBe('http://localhost:8080/v1')
  })

  it('has nowhere to ask while `custom` is chosen without an address: rejects, requests nothing', async () => {
    setOpenDataEnvironment('custom')

    await expect(skolverketOpenData.activities()).rejects.toThrow('No custom')
    await expect(skolverketOpenData.schoolTypesOfSchoolUnit('111')).rejects.toThrow('No custom')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

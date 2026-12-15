// Skolverket's provtjänst open-data API: the public, read-only list of test activities
// whose `id` an activity's `parentActivity` must reference. Called cross-origin straight from
// the browser (the API answers `Access-Control-Allow-Origin: *`), never through the gateway,
// so it uses neither `request` nor `API_BASE_URL`.
//
// WHICH SKOLVERKET ENVIRONMENT: PROD unless this browser has been told otherwise. The choice
// is a NAME in localStorage: one of the three hosts below, or `custom`, which reads from the
// address stored beside it (typed into the shell's switcher; http/https only).
//
// HOW OFTEN: the data changes rarely, so every answer is kept in localStorage per address and
// asked for again only once the copy is older than a day.

/** The Skolverket environments this UI knows by name. `prod` is the default. */
export const OPEN_DATA_ENVIRONMENTS = {
  prod: 'https://provisioning-data-api-iop-prod.apps.ocp-prodext.skolverket.se/provtjanst/open-data/v1',
  test: 'https://provisioning-data-api-iop-test.apps.ocp-nonprod.skolverket.se/provtjanst/open-data/v1',
  dev: 'https://provisioning-data-api-iop-dev.apps.ocp-nonprod.skolverket.se/provtjanst/open-data/v1',
} as const

/** `custom` reads from the address under OPEN_DATA_CUSTOM_URL_KEY. */
export type OpenDataEnvironment = keyof typeof OPEN_DATA_ENVIRONMENTS | 'custom'

export const OPEN_DATA_ENVIRONMENT_KEY = 'skolverket-open-data.environment'
export const OPEN_DATA_CUSTOM_URL_KEY = 'skolverket-open-data.custom-url'
const CACHE_KEY_PREFIX = 'skolverket-open-data.'
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** One test activity as the open-data API returns it (its OpenAPI `Activity`). */
export interface SkolverketActivity {
  /** UUID v5 of `displayName`, issued by Skolverket. */
  id: string
  /** The activity code, e.g. `GRGRMAT01_9`. */
  displayName: string
  activityType: string
  schoolType: string
  schoolYear?: number
}

// localStorage can THROW on access (storage blocked for the origin) and does not exist under
// vitest — the same two reasons i18n/index.ts wraps it. A failed write only means the setting
// or the cached answer does not outlive the page.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Deliberately swallowed — see above.
  }
}

export function isOpenDataEnvironment(value: unknown): value is OpenDataEnvironment {
  return (
    typeof value === 'string' &&
    (value === 'custom' || Object.hasOwn(OPEN_DATA_ENVIRONMENTS, value))
  )
}

/** The environment in force: the stored name when it is one of ours, otherwise PROD. */
export function openDataEnvironment(): OpenDataEnvironment {
  // Stored content is untrusted (hand-edited, or left by an older build).
  const stored = read(OPEN_DATA_ENVIRONMENT_KEY)
  return isOpenDataEnvironment(stored) ? stored : 'prod'
}

export function setOpenDataEnvironment(environment: OpenDataEnvironment): void {
  write(OPEN_DATA_ENVIRONMENT_KEY, environment)
}

/**
 * A base address out of free text: http(s) only, without credentials, query, fragment or
 * trailing slash (paths are appended to it). '' when the text is not such an address.
 */
function baseAddress(text: string): string {
  try {
    const url = new URL(text.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
    return (url.origin + url.pathname).replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/** The custom address, '' when none (or nothing usable) is stored. Kept while another environment is chosen. */
export function openDataCustomUrl(): string {
  // Stored content is untrusted: checked again on the way out.
  return baseAddress(read(OPEN_DATA_CUSTOM_URL_KEY) ?? '')
}

/** Stores a usable address and answers true; stores nothing and answers false otherwise. */
export function setOpenDataCustomUrl(text: string): boolean {
  const url = baseAddress(text)
  if (url === '') return false
  write(OPEN_DATA_CUSTOM_URL_KEY, url)
  return true
}

/** The address in force. Throws for `custom` with no address: there is nowhere to ask. */
function baseUrl(): string {
  const environment = openDataEnvironment()
  if (environment !== 'custom') return OPEN_DATA_ENVIRONMENTS[environment]
  const url = openDataCustomUrl()
  if (url === '') throw new Error('No custom Skolverket open-data address is set')
  return url
}

/**
 * `load()`'s answer, kept in localStorage under `key` for a day, so most calls make no
 * request. `parse` answers undefined for a stored value it does not accept (hand-edited, or an
 * older build's), which then counts as no copy. The data changes rarely: an expired copy
 * beats none while Skolverket is unreachable.
 */
async function cached<T>(
  key: string,
  parse: (stored: unknown) => T | undefined,
  load: () => Promise<T>,
): Promise<T> {
  let copy: { fetchedAt: number; value: T } | undefined
  try {
    const stored = JSON.parse(read(key) ?? 'null') as {
      fetchedAt?: unknown
      value?: unknown
    } | null
    const value = parse(stored?.value)
    if (value !== undefined && typeof stored?.fetchedAt === 'number')
      copy = { fetchedAt: stored.fetchedAt, value }
  } catch {
    // An unreadable copy is no copy.
  }
  if (copy && Date.now() - copy.fetchedAt < CACHE_MAX_AGE_MS) return copy.value
  try {
    const value = await load()
    write(key, JSON.stringify({ fetchedAt: Date.now(), value }))
    return value
  } catch (error) {
    if (copy) return copy.value
    throw error
  }
}

// Someone else's data (and, from the cache, possibly hand-edited): keep only rows that carry
// the two fields this app reads.
function rows(body: unknown): SkolverketActivity[] | undefined {
  if (!Array.isArray(body)) return undefined
  return body.filter(
    (row): row is SkolverketActivity =>
      typeof row?.id === 'string' && typeof row?.displayName === 'string',
  )
}

/** A cached school-types answer: a list of strings, or null for "Skolverket does not say". */
function schoolTypes(stored: unknown): string[] | null | undefined {
  if (stored === null) return null
  return Array.isArray(stored) && stored.every((type) => typeof type === 'string')
    ? (stored as string[])
    : undefined
}

/** A plain cross-origin GET: no credentials (the API allows none), no custom headers. */
function get(url: string): Promise<Response> {
  return fetch(url, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    signal: AbortSignal.timeout(15_000),
  })
}

// An object, not a bare function, so specs can spy on it like the other clients.
export const skolverketOpenData = {
  /**
   * The whole list of test activities at the address in force (GET /activities: a bare array,
   * the API has no paging). Cached for a day.
   */
  async activities(): Promise<SkolverketActivity[]> {
    const base = baseUrl()
    return cached(`${CACHE_KEY_PREFIX}activities.${base}`, rows, async () => {
      const response = await get(`${base}/activities`)
      if (!response.ok) throw new Error(`Skolverket open data answered ${response.status}`)
      const activities = rows(await response.json())
      if (!activities) throw new Error('Skolverket open data did not return a list')
      // Never legitimately empty, and keeping it would turn one bad answer into a day of
      // "unknown id" warnings: a failed fetch, so nothing is stored and an older copy stays.
      if (activities.length === 0) throw new Error('Skolverket open data returned no activities')
      return activities
    })
  },

  /**
   * The school types (`GR`, `GY`, …) Skolverket lists for a school unit, by its school unit
   * code (GET /schoolUnits/code/{code}), at the address in force. `null` when Skolverket has
   * no such school unit or says nothing about its school types — "unknown", never "none".
   * Cached for a day per school unit, the "unknown" answer included.
   */
  async schoolTypesOfSchoolUnit(schoolUnitCode: string): Promise<string[] | null> {
    const code = schoolUnitCode.trim()
    if (code === '') return null
    const base = baseUrl()
    return cached(`${CACHE_KEY_PREFIX}schoolTypes.${base}/${code}`, schoolTypes, async () => {
      // The code is free text from our own records: it must not be able to change the path.
      const response = await get(`${base}/schoolUnits/code/${encodeURIComponent(code)}`)
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`Skolverket open data answered ${response.status}`)
      const body = (await response.json()) as { schoolTypes?: unknown } | null
      if (!Array.isArray(body?.schoolTypes)) return null
      return body.schoolTypes
        .map((entry: { schoolType?: unknown } | null) => entry?.schoolType)
        .filter((schoolType): schoolType is string => typeof schoolType === 'string')
    })
  },
}

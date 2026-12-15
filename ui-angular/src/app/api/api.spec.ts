import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  organisations,
  persons,
  groups,
  duties,
  activities,
  log,
  statistics,
  ApiError,
  ApiTimeoutError,
  REQUEST_TIMEOUT_MS,
  request,
  accumulatePages,
  buildQuery,
  type ListResponse,
  type Person,
} from '@/api'

// --- fetch mock plumbing ---------------------------------------------------

interface MockResponse {
  status?: number
  ok?: boolean
  body?: unknown
  /** raw text body (overrides `body`); used for the non-JSON error case */
  text?: string
}

const fetchMock = vi.fn()

function jsonResponse({ status = 200, body, text }: MockResponse): Response {
  const payload = text !== undefined ? text : body === undefined ? '' : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(payload),
  } as unknown as Response
}

function mockOnce(res: MockResponse) {
  fetchMock.mockResolvedValueOnce(jsonResponse(res))
}

/** URL of the Nth fetch call. */
function calledUrl(n = 0): string {
  return fetchMock.mock.calls[n][0] as string
}

/** RequestInit of the Nth fetch call. */
function calledInit(n = 0): RequestInit {
  return fetchMock.mock.calls[n][1] as RequestInit
}

function calledBody(n = 0): unknown {
  return JSON.parse(calledInit(n).body as string)
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
})

// --- envelope binding ------------------------------------------------------

describe('list envelope binding ({data, pageToken}) for all five entities', () => {
  const cases = [
    { name: 'organisations', client: organisations, path: '/api/organisations' },
    { name: 'persons', client: persons, path: '/api/persons' },
    { name: 'groups', client: groups, path: '/api/groups' },
    { name: 'duties', client: duties, path: '/api/duties' },
    { name: 'activities', client: activities, path: '/api/activities' },
  ] as const

  for (const { name, client, path } of cases) {
    it(`${name}.list reads body.data + body.pageToken`, async () => {
      mockOnce({ body: { data: [{ id: '1' }, { id: '2' }], pageToken: 'next' } })
      const res = await client.list()
      expect(calledUrl()).toBe(path)
      expect(res.data).toHaveLength(2)
      expect(res.pageToken).toBe('next')
    })
  }

  it('organisations.list also tolerates the OpenAPI {organisations:[…]} shape', async () => {
    mockOnce({ body: { organisations: [{ id: 'a' }] } })
    const res = await organisations.list()
    expect(res.data).toEqual([{ id: 'a' }])
    expect(res.pageToken).toBeNull()
  })

  it('missing pageToken normalises to null', async () => {
    mockOnce({ body: { data: [] } })
    const res = await persons.list()
    expect(res.pageToken).toBeNull()
  })
})

describe('monitoring envelope binding', () => {
  it('log.list reads body.logs', async () => {
    mockOnce({ body: { logs: [{ message: 'x', severityLevel: 'Error' }], pageToken: 't' } })
    const res = await log.list({ limit: 10 })
    expect(res.data).toHaveLength(1)
    expect(res.data[0].message).toBe('x')
    expect(res.pageToken).toBe('t')
  })

  // UC-INF-30. The assertion this REPLACES was `statistics.list reads body.logs
  // (contract quirk key)`, and it encoded the defect as correct behaviour: it served a
  // body keyed `logs` and asserted the rows came through. The gateway has never sent
  // that key — StatisticsHandler.java line 35 puts `statistics`, since the commit that
  // added the endpoint — and `logs` was verified ABSENT at runtime on 2026-08-13. The
  // old binding therefore read nothing from a 200: one row existed on the gateway and
  // the Statistik tab said "Ingen statistik ännu" with no toast.
  //
  // The two tests below are a PAIR and must stay one: the first pins the key the service
  // actually sends, the second pins the fallback as a fallback. Neither may be deleted
  // in favour of the other — that is how the two endpoints got conflated in the first
  // place. See src/api/monitoring.ts for the four sources that disagree.
  it('statistics.list reads body.statistics — the key the gateway actually sends', async () => {
    mockOnce({
      body: { statistics: [{ resourceType: 'Person', newCount: 3 }], pageToken: null },
    })
    const res = await statistics.list()
    expect(res.data).toHaveLength(1)
    expect(res.data[0].newCount).toBe(3)
  })

  it('statistics.list still tolerates the spec key body.logs as a fallback', async () => {
    // What openapi.yml and ui-use-cases.md §5 declare, so anything generated FROM the
    // spec serves this shape. Read ONLY when no `statistics` array is present.
    mockOnce({
      body: { logs: [{ resourceType: 'Person', newCount: 3 }], pageToken: null },
    })
    const res = await statistics.list()
    expect(res.data).toHaveLength(1)
    expect(res.data[0].newCount).toBe(3)
  })

  it('statistics.list prefers body.statistics when a body carries BOTH keys', async () => {
    // The ORDER is the safety property: tolerance must never be able to make the live
    // service read wrong. Without it a service that emitted both (or a proxy that added
    // one) could serve the spec's shape over the real one.
    mockOnce({
      body: {
        statistics: [{ resourceType: 'Person', newCount: 7 }],
        logs: [{ resourceType: 'Group', newCount: 99 }],
        pageToken: null,
      },
    })
    const res = await statistics.list()
    expect(res.data).toHaveLength(1)
    expect(res.data[0].newCount).toBe(7)
  })

  it('log.list does NOT read body.statistics — the two endpoints are not interchangeable', async () => {
    // The other half of UC-INF-30: /log's `logs` is REAL (LoggingHandler.java line 38),
    // so /log must not grow the statistics key. If this ever goes green with rows, the
    // shared envelope reader has been handed the wrong key again.
    mockOnce({ body: { statistics: [{ message: 'x', severityLevel: 'Error' }], pageToken: null } })
    const res = await log.list()
    expect(res.data).toHaveLength(0)
  })

  // There is no `deletedEntities.list` test any more, and no client to test: UC-INF-33
  // removed both. The binding it pinned — the contract's misspelled `data.activitites` —
  // had no consumer left once the deleted-entities view went, and the endpoint is
  // expose-only, so it answers 404 on this gateway anyway (UC-INF-28). See the note at the
  // top of src/api/monitoring.ts before adding a client back.
})

// --- writes ----------------------------------------------------------------

describe('writes: wrapper key, array body, success codes', () => {
  it('create wraps items under the plural key and POSTs', async () => {
    mockOnce({ status: 201 })
    await persons.create([{ id: 'p1' } as Person])
    expect(calledUrl()).toBe('/api/persons')
    expect(calledInit().method).toBe('POST')
    expect(calledBody()).toEqual({ persons: [{ id: 'p1' }] })
  })

  it('update uses PUT with the same wrapper', async () => {
    mockOnce({ status: 201 })
    await groups.update([{ id: 'g1' } as never])
    expect(calledInit().method).toBe('PUT')
    expect(calledBody()).toEqual({ groups: [{ id: 'g1' }] })
  })

  it('remove sends ObjectReference arrays via DELETE', async () => {
    mockOnce({ status: 202 })
    await activities.remove([{ id: 'a1' }, { id: 'a2' }])
    expect(calledInit().method).toBe('DELETE')
    expect(calledBody()).toEqual({ activities: [{ id: 'a1' }, { id: 'a2' }] })
  })

  it('accepts 202 for delete', async () => {
    mockOnce({ status: 202 })
    await expect(duties.remove([{ id: 'd1' }])).resolves.toBeUndefined()
  })

  it('is lenient: an unexpected 200 on a write still resolves', async () => {
    mockOnce({ status: 200 })
    await expect(organisations.create([{ id: 'o1' } as never])).resolves.toBeUndefined()
  })

  it('a non-2xx write rejects', async () => {
    mockOnce({ status: 400, body: { code: 'BAD', message: 'nope' } })
    await expect(persons.create([{ id: 'p1' } as Person])).rejects.toBeInstanceOf(ApiError)
  })
})

// --- error path ------------------------------------------------------------

describe('error path', () => {
  it('non-2xx with {code, message} → ApiError with those fields', async () => {
    mockOnce({ status: 400, body: { code: 'REF_MISSING', message: 'organisation missing' } })
    await expect(groups.list()).rejects.toMatchObject({
      status: 400,
      code: 'REF_MISSING',
      message: 'organisation missing',
    })
  })

  it('nested runtime {error:{code:number, message}} → ApiError with stringified code', async () => {
    mockOnce({ status: 400, body: { error: { code: 400, message: 'Bad request.' } } })
    const err = await groups.list().then(
      () => undefined,
      (e) => e as ApiError,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect(err?.status).toBe(400)
    expect(err?.code).toBe('400')
    expect(err?.message).toBe('Bad request.')
    expect(err?.body?.message).toBe('Bad request.')
  })

  it('nested runtime shape with a string code is handled the same', async () => {
    mockOnce({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Not found.' } } })
    await expect(persons.get('x')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Not found.',
    })
  })

  it('nested shape missing message → ApiError with status only, no throw', async () => {
    mockOnce({ status: 500, body: { error: { code: 500 } } })
    const err = await organisations.get('x').then(
      () => undefined,
      (e) => e as ApiError,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect(err?.status).toBe(500)
    expect(err?.code).toBeUndefined()
    expect(err?.body).toBeUndefined()
  })

  it('non-JSON error body → ApiError with status only', async () => {
    mockOnce({ status: 500, text: '<html>oops</html>' })
    const err = await organisations.get('x').then(
      () => undefined,
      (e) => e as ApiError,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect(err?.status).toBe(500)
    expect(err?.code).toBeUndefined()
    expect(err?.body).toBeUndefined()
  })

  it('empty error body → ApiError with status only', async () => {
    mockOnce({ status: 404, text: '' })
    const err = await persons.get('x').then(
      () => undefined,
      (e) => e as ApiError,
    )
    expect(err?.status).toBe(404)
    expect(err?.body).toBeUndefined()
  })
})

// --- param serialization ---------------------------------------------------

describe('query serialization (buildQuery)', () => {
  it('serializes dotted keys verbatim', () => {
    expect(buildQuery({ 'meta.modified.after': '2020-01-01T00:00:00Z' })).toBe(
      'meta.modified.after=2020-01-01T00%3A00%3A00Z',
    )
  })

  it('serializes arrays as repeated keys', () => {
    expect(buildQuery({ groupType: ['Klass', 'Mentor'] })).toBe('groupType=Klass&groupType=Mentor')
  })

  it('omits undefined and null params', () => {
    expect(buildQuery({ a: '1', b: undefined, c: null, d: 2 })).toBe('a=1&d=2')
  })

  it('passes pageToken through', () => {
    expect(buildQuery({ pageToken: 'abc', limit: 50 })).toBe('pageToken=abc&limit=50')
  })
})

describe('list params reach the URL', () => {
  it('groups.list sends repeated groupType and a dotted meta filter', async () => {
    mockOnce({ body: { data: [], pageToken: null } })
    await groups.list({
      groupType: ['Klass', 'Mentor'],
      'meta.modified.after': '2020-01-01T00:00:00Z',
    })
    const url = calledUrl()
    expect(url).toContain('groupType=Klass')
    expect(url).toContain('groupType=Mentor')
    expect(url).toContain('meta.modified.after=2020-01-01T00%3A00%3A00Z')
  })

  it('list with no params issues no query string', async () => {
    mockOnce({ body: { data: [], pageToken: null } })
    await persons.list()
    expect(calledUrl()).toBe('/api/persons')
  })
})

// --- lookup ----------------------------------------------------------------

describe('lookup', () => {
  it('persons.lookup POSTs the {ids, civicNos} body and binds {data, pageToken}', async () => {
    mockOnce({ body: { data: [{ id: 'p1' }], pageToken: null } })
    const res = await persons.lookup({ ids: ['p1'], civicNos: ['x'] })
    expect(calledUrl()).toBe('/api/persons/lookup')
    expect(calledInit().method).toBe('POST')
    expect(calledBody()).toEqual({ ids: ['p1'], civicNos: ['x'] })
    expect(res.data).toHaveLength(1)
  })

  it('groups.lookup normalises the OpenAPI GroupsList shape', async () => {
    mockOnce({ body: { data: [{ id: 'g1' }], pageToken: 't' } })
    const res = await groups.lookup({ ids: ['g1'] })
    expect(res.pageToken).toBe('t')
  })
})

// --- paging helper ---------------------------------------------------------

describe('paging helper', () => {
  it('accumulates pages until pageToken is null', async () => {
    const pages: Record<string, ListResponse<{ id: string }>> = {
      '': { data: [{ id: '1' }, { id: '2' }], pageToken: 'p2' },
      p2: { data: [{ id: '3' }], pageToken: 'p3' },
      p3: { data: [{ id: '4' }], pageToken: null },
    }
    const fetchPage = vi.fn((token?: string) => Promise.resolve(pages[token ?? '']))
    const all = await accumulatePages(fetchPage)
    expect(all.map((x) => x.id)).toEqual(['1', '2', '3', '4'])
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })

  it('stops after one page when pageToken is null', async () => {
    const fetchPage = vi.fn(() => Promise.resolve({ data: [{ id: '1' }], pageToken: null }))
    const all = await accumulatePages(fetchPage)
    expect(all).toHaveLength(1)
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })
})

// --- request deadline (UC-INF-26) -------------------------------------------
//
// The defect these tests pin is NOT "fetch never resolves". With MongoDB unreachable
// the gateway answers `200 OK` + `transfer-encoding: chunked`, writes `{"data":[` and
// never terminates the stream — so `fetch` RESOLVES (the headers arrived) and the BODY
// read is what hangs. Every test below therefore stalls the BODY, not the fetch: a
// stub that never resolved the fetch would stay green against a fix that clears the
// timer straight after `await fetch(...)`, and so would prove nothing.

/**
 * A fetch stub that behaves like the stalled gateway AND like the platform:
 *   - headers resolve immediately (200, ok);
 *   - `text()` never settles on its own — the stream is never terminated;
 *   - aborting the request's signal rejects both, which is `fetch`'s own contract
 *     (aborting the fetch controller errors the response body stream).
 *
 * That last part is the guarantee the fix leans on and the one piece a stubbed `fetch`
 * cannot supply for free, so the stub states it explicitly. A stub whose `text()`
 * settled under NO condition would be unfalsifiable — no implementation could pass it.
 */
function stallingFetch() {
  fetchMock.mockImplementation((_url: string, init: RequestInit) => {
    const signal = init.signal as AbortSignal
    // `fetch` rejects up front if the signal is already aborted when it is called.
    if (signal.aborted) return Promise.reject(signal.reason)
    return Promise.resolve({
      ok: true,
      status: 200,
      text: () =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    } as unknown as Response)
  })
}

/**
 * Record whether a promise has settled, so an assertion can say "still pending"
 * without the test hanging on it. A bare `await expect(p).rejects…` against a promise
 * that never settles reports only a test timeout.
 */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; reason: unknown } = { settled: false, reason: undefined }
  promise.then(
    () => {
      state.settled = true
    },
    (reason: unknown) => {
      state.settled = true
      state.reason = reason
    },
  )
  return state
}

/** Let queued microtasks drain so a rejection can propagate out of `request`. */
async function settleMicrotasks() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
}

describe('request deadline (UC-INF-26)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('sets the deadline beyond the gateway’s own 30 s serverSelectionTimeout', () => {
    // Shorter than the server's own ceiling would report a request that was still
    // going to succeed as failed — a false failure, which is the worse defect.
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThan(30_000)
  })

  it('rejects when the headers arrive at once but the body never finishes streaming', async () => {
    stallingFetch()
    const state = track(organisations.list({ limit: 1 }))

    // The headers have resolved and the body read is pending: the exact state the real
    // UI sat in for 12 s. Nothing has failed yet, and nothing may be claimed yet.
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1)
    await settleMicrotasks()
    expect(state.settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await settleMicrotasks()
    expect(state.settled).toBe(true)
    expect(state.reason).toBeInstanceOf(ApiTimeoutError)
  })

  it('carries the method, so a timed-out write can be described honestly', async () => {
    stallingFetch()
    const state = track(persons.create([{ id: 'p1' } as Person]))

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    await settleMicrotasks()
    expect(state.reason).toBeInstanceOf(ApiTimeoutError)
    expect((state.reason as ApiTimeoutError).method).toBe('POST')
    expect((state.reason as ApiTimeoutError).timeoutMs).toBe(REQUEST_TIMEOUT_MS)
  })

  it('invents no HTTP status: the timeout is not an ApiError', async () => {
    stallingFetch()
    const state = track(organisations.list())

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    await settleMicrotasks()
    // A timeout has no status the server sent. 408/0 on an ApiError would fabricate one.
    expect(state.reason).not.toBeInstanceOf(ApiError)
    expect(state.reason).not.toHaveProperty('status')
  })

  it('clears the deadline after a normal response, leaving no dangling timer', async () => {
    mockOnce({ body: { data: [], pageToken: null } })
    await organisations.list()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the deadline after a failed response too', async () => {
    mockOnce({ status: 500, body: { error: { code: 500, message: 'boom' } } })
    await expect(organisations.list()).rejects.toBeInstanceOf(ApiError)
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('composition with a caller-supplied signal', () => {
    it('aborts on the deadline even when the caller signal never fires', async () => {
      stallingFetch()
      const controller = new AbortController()
      const state = track(request('/organisations', { signal: controller.signal }))

      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
      await settleMicrotasks()
      expect(state.reason).toBeInstanceOf(ApiTimeoutError)
    })

    it('aborts when the caller signal fires, and does not relabel that as a timeout', async () => {
      stallingFetch()
      const controller = new AbortController()
      const state = track(request('/organisations', { signal: controller.signal }))

      await settleMicrotasks()
      expect(state.settled).toBe(false)

      controller.abort()
      await settleMicrotasks()
      expect(state.settled).toBe(true)
      // The caller's own abort is their intent, not a server that failed to answer.
      expect(state.reason).not.toBeInstanceOf(ApiTimeoutError)
      // And it must not leave the deadline armed behind it.
      expect(vi.getTimerCount()).toBe(0)
    })

    it('rejects up front for a signal that is already aborted', async () => {
      stallingFetch()
      const controller = new AbortController()
      controller.abort()
      const state = track(request('/organisations', { signal: controller.signal }))

      await settleMicrotasks()
      expect(state.settled).toBe(true)
      expect(state.reason).not.toBeInstanceOf(ApiTimeoutError)
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})

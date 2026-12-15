import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useEntityList } from '@/composables/useEntityList'
import { useToast } from '@/components/kit/useToast'
import type { ListResponse } from '@/api'

// UC-INF-29 — the shared list core's `failed` flag, tested at the core rather than
// seven times over in the views (each view spec pins the RENDERING, both directions).
// It was eight until UC-INF-33 removed the deleted-entities list.
//
// What is under test is one distinction: BEFORE this flag existed, `load()` cleared
// `rows` before fetching and its catch did nothing but `presentError`, so a FAILED load
// left `rows: []` + `loading: false` — byte for byte the state a SUCCESSFUL empty load
// leaves. Every consumer therefore fell through to its empty state, and a 404 became the
// claim "nothing has been deleted yet" five seconds after the toast dismissed itself.
//
// `useEntityList` is called directly, outside a component: it takes no i18n and
// `presentError` binds to the GLOBAL i18n instance precisely so it works off a setup
// path. The toast that `presentError` pushes is real and is drained between tests.

interface Row {
  id: string
}

function page(data: Row[], pageToken: string | null = null): ListResponse<Row> {
  return { data, pageToken }
}

beforeEach(() => {
  // `presentError` logs a diagnostic line; keep the run quiet.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('useEntityList — failed semantics (UC-INF-29)', () => {
  it('starts not-failed, so a list that has never loaded is not an error state', async () => {
    const core = useEntityList<Row>(() => Promise.resolve(page([])))

    expect(core.failed()).toBe(false)
  })

  it('flags a FAILED initial load — the state a successful empty load must not share', async () => {
    const core = useEntityList<Row>(() => Promise.reject(new Error('network down')))
    await core.load()

    expect(core.failed()).toBe(true)
    // The other two observables are IDENTICAL to the empty-success case below, which is
    // the whole reason this flag has to exist: nothing else distinguishes them.
    expect(core.rows()).toEqual([])
    expect(core.loading()).toBe(false)
  })

  it('does NOT flag a successful EMPTY load — an empty answer is an answer', async () => {
    const core = useEntityList<Row>(() => Promise.resolve(page([])))
    await core.load()

    expect(core.failed()).toBe(false)
    expect(core.rows()).toEqual([])
    expect(core.loading()).toBe(false)
  })

  it('still reports the failure as a toast — `failed` is what OUTLIVES it, not a replacement', async () => {
    const core = useEntityList<Row>(() => Promise.reject(new Error('network down')))
    await core.load()

    // The UC-INF-29 decision: a list view IS the page and the load is the user's own
    // action, so `presentError` stays (unlike the SECONDARY panels, which are silent).
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    expect(core.failed()).toBe(true)
  })

  it('clears the flag when a retry succeeds', async () => {
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(page([{ id: 'a' }]))
    const core = useEntityList<Row>(fetchPage)

    await core.load()
    expect(core.failed()).toBe(true)

    await core.load()
    expect(core.failed()).toBe(false)
    expect(core.rows()).toEqual([{ id: 'a' }])
  })

  it('clears the flag at the START of a retry, so the error state never sits over a skeleton', async () => {
    let release: ((value: ListResponse<Row>) => void) | undefined
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockRejectedValueOnce(new Error('network down'))
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    const core = useEntityList<Row>(fetchPage)

    await core.load()
    expect(core.failed()).toBe(true)

    const second = core.load()
    // Mid-flight: the spinner is up, so the previous attempt's error state must be gone —
    // a view branching on `failed` before `loading` would otherwise render both.
    expect(core.loading()).toBe(true)
    expect(core.failed()).toBe(false)

    release?.(page([{ id: 'a' }]))
    await second
  })

  it('discards a SUPERSEDED failure — a stale rejection must not flag the live query', async () => {
    // The `useRequestGuard` rule ("guard every write, not just the record"): persons
    // debounce their search, so an older load can reject after a newer one started.
    // Flagging `failed` from it would render the error state over the live skeleton.
    let requestId = 0
    let current = 0
    const core = useEntityList<Row>(
      () =>
        requestId === 1
          ? Promise.reject(new Error('the superseded query'))
          : Promise.resolve(page([{ id: 'a' }])),
      {
        nextRequestId: () => {
          current = ++requestId
          return current
        },
        isCurrent: (id) => id === current,
      },
    )

    const first = core.load()
    const second = core.load()
    await Promise.all([first, second])

    expect(core.failed()).toBe(false)
    expect(core.rows()).toEqual([{ id: 'a' }])
  })

  it('leaves the loaded rows alone when loadMore fails, and does NOT flag the list', async () => {
    // A failed APPEND is not a failed list. The rows already rendered are exactly as
    // valid as they were, `nextToken` is untouched, so "Hämta fler" is still there and
    // still correct — it IS the retry. Blanking the list here would turn a working
    // screen into an error state and lose data the user already had.
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      // First page, then the core's speculative PREFETCH of page two — both fail after
      // that, so the explicit load-more re-fetches and reports (the prefetch itself is
      // silent by design).
      .mockResolvedValueOnce(page([{ id: 'a' }], 'CURSOR-2'))
      .mockRejectedValue(new Error('page two is gone'))
    const core = useEntityList<Row>(fetchPage)

    await core.load()
    expect(core.rows()).toEqual([{ id: 'a' }])
    expect(core.failed()).toBe(false)

    await core.loadMore()

    expect(core.failed()).toBe(false)
    expect(core.rows()).toEqual([{ id: 'a' }])
    // Still offered, and still the retry affordance for this failure.
    expect(core.hasMore()).toBe(true)
    expect(core.loadingMore()).toBe(false)
    // It DID report: the toast is the transient half, exactly as for a failed load.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
  })

  it('does not clear an existing `failed` on a loadMore that cannot run', async () => {
    // Belt and braces on the one-way relationship: `loadMore` never writes the flag in
    // either direction. After a failed load there is no cursor, so this is a no-op —
    // and the error state must survive it.
    const core = useEntityList<Row>(() => Promise.reject(new Error('network down')))
    await core.load()

    await core.loadMore()

    expect(core.failed()).toBe(true)
  })
})

// Not in the Vue suite: the Vue core had this race too (found in review). A page that answers
// for an earlier query must not reach the rows of the current one.
describe('useEntityList — pages of a superseded query', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => (resolve = r))
    return { promise, resolve }
  }

  it('drops a superseded prefetch, so load-more appends the CURRENT query', async () => {
    const slowPrefetch = deferred<ListResponse<Row>>()
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockResolvedValueOnce(page([{ id: 'old-1' }], 'OLD-2'))
      .mockReturnValueOnce(slowPrefetch.promise)
      .mockResolvedValueOnce(page([{ id: 'new-1' }], 'NEW-2'))
      .mockResolvedValueOnce(page([{ id: 'new-2' }]))
    const core = useEntityList<Row>(fetchPage)

    const first = core.load()
    await vi.waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2))
    await core.load()
    slowPrefetch.resolve(page([{ id: 'old-2' }]))
    await first

    await core.loadMore()

    expect(core.rows()).toEqual([{ id: 'new-1' }, { id: 'new-2' }])
  })

  it('drops an explicit load-more page that answers after a new load', async () => {
    const slowPage = deferred<ListResponse<Row>>()
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockResolvedValueOnce(page([{ id: 'old-1' }], 'OLD-2'))
      .mockRejectedValueOnce(new Error('prefetch missed'))
      .mockReturnValueOnce(slowPage.promise)
      .mockResolvedValueOnce(page([{ id: 'new-1' }]))
    const core = useEntityList<Row>(fetchPage)

    await core.load()
    const more = core.loadMore()
    await core.load()
    slowPage.resolve(page([{ id: 'old-2' }]))
    await more

    expect(core.rows()).toEqual([{ id: 'new-1' }])
    expect(core.loadingMore()).toBe(false)
  })

  // Six of the seven lists pass no `isCurrent`; two quick filter changes raced their loads.
  it('drops a superseded FIRST page, for a list without its own guard', async () => {
    const slowFirst = deferred<ListResponse<Row>>()
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockReturnValueOnce(slowFirst.promise)
      .mockResolvedValueOnce(page([{ id: 'new-1' }]))
    const core = useEntityList<Row>(fetchPage)

    const first = core.load()
    await core.load()
    slowFirst.resolve(page([{ id: 'old-1' }]))
    await first

    expect(core.rows()).toEqual([{ id: 'new-1' }])
    expect(core.loading()).toBe(false)
  })

  it('shows the first page without waiting for the prefetch of the next', async () => {
    const slowPrefetch = deferred<ListResponse<Row>>()
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockResolvedValueOnce(page([{ id: 'a-1' }], 'A-2'))
      .mockReturnValueOnce(slowPrefetch.promise)
    const core = useEntityList<Row>(fetchPage)

    await core.load()

    expect(core.rows()).toEqual([{ id: 'a-1' }])
    expect(core.loading()).toBe(false)
    expect(core.hasMore()).toBe(true)
  })

  it('does not append a page twice when load-more overtakes its prefetch', async () => {
    const slowPrefetch = deferred<ListResponse<Row>>()
    const fetchPage = vi
      .fn<(pageToken?: string) => Promise<ListResponse<Row>>>()
      .mockResolvedValueOnce(page([{ id: 'a-1' }], 'A-2'))
      .mockReturnValueOnce(slowPrefetch.promise)
      .mockResolvedValueOnce(page([{ id: 'a-2' }], 'A-3'))
      .mockResolvedValueOnce(page([{ id: 'a-3' }]))
    const core = useEntityList<Row>(fetchPage)

    await core.load()
    await core.loadMore()
    slowPrefetch.resolve(page([{ id: 'a-2' }], 'A-3'))
    await slowPrefetch.promise
    await core.loadMore()

    expect(core.rows()).toEqual([{ id: 'a-1' }, { id: 'a-2' }, { id: 'a-3' }])
  })
})

import { describe, it, expect } from 'vitest'
import { useRequestGuard } from '@/composables'

// UC-INF-06 / REQ-UX-05 — the shared monotonic stale-response guard. Its BEHAVIOUR in
// a real load() is pinned per view (the five *DetailView.spec files gate the first
// response until after the second has rendered); what belongs here is the counter's
// own contract, including the two properties the five call sites silently rely on:
// ids are never reused, and two guards never see each other's requests.
describe('useRequestGuard (UC-INF-06 / REQ-UX-05)', () => {
  it('treats the only claimed request as current', () => {
    const guard = useRequestGuard()
    const id = guard.nextRequestId()

    expect(guard.isCurrent(id)).toBe(true)
  })

  it('supersedes the earlier claim as soon as a newer one is made', () => {
    const guard = useRequestGuard()
    const first = guard.nextRequestId()
    const second = guard.nextRequestId()

    // The whole point: the FIRST request's response, arriving last, must be
    // discardable — so the first id has to test false while the second is live.
    expect(guard.isCurrent(first)).toBe(false)
    expect(guard.isCurrent(second)).toBe(true)
  })

  it('never revives a superseded request, however many claims follow', () => {
    const guard = useRequestGuard()
    const first = guard.nextRequestId()
    guard.nextRequestId()
    guard.nextRequestId()

    // Monotonic, so no id is ever handed out twice: A → B → C leaves A stale for
    // good, and cannot wrap round to make it current again.
    expect(guard.isCurrent(first)).toBe(false)
    expect(new Set([first, guard.nextRequestId(), guard.nextRequestId()]).size).toBe(3)
  })

  it('scopes the counter per owner — one guard never supersedes another', () => {
    // Why this is a factory and not module-level state: two owners (two mounted
    // views, or two instances of one component) each hold their own in-flight
    // request, and a shared counter would let either silently discard the other's.
    const first = useRequestGuard()
    const second = useRequestGuard()
    const firstId = first.nextRequestId()

    second.nextRequestId()
    second.nextRequestId()

    expect(first.isCurrent(firstId)).toBe(true)
  })
})

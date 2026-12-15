// UC-X-04 — unit coverage for the SHARED stale-edit guard. The decision matrix
// (present/absent timestamps, refetch failure, re-entrancy) lives here so the five
// view specs only have to prove the wiring, not re-derive the logic five times.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useStaleEditGuard } from '@/composables'
import { ApiError } from '@/api'
import type { Meta } from '@/api'
import { useToast } from '@/components/kit/useToast'

interface Record {
  id: string
  meta?: Meta
  value?: string
}

function rec(modified: string | undefined, value = 'v'): Record {
  // `undefined` here means the whole `meta` object is absent — the only absent
  // shape the ingest contract allows, since `Meta` requires both of its fields.
  return modified === undefined
    ? { id: 'r1', value }
    : { id: 'r1', meta: { created: '2024-01-01T00:00:00Z', modified }, value }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

/** A guard wired to spies, so each test can assert what was called. */
function makeGuard(fresh: () => Promise<Record>) {
  const save = vi.fn<(loaded: Record) => Promise<void>>(async () => {})
  const reload = vi.fn(async () => {})
  const guard = useStaleEditGuard<Record>({ refetch: fresh, save, reload })
  return { guard, save, reload }
}

describe('useStaleEditGuard (UC-X-04) — the comparison', () => {
  it('saves without warning when meta.modified is UNCHANGED', async () => {
    const { guard, save } = makeGuard(async () => rec('2024-06-01T09:30:00Z'))

    const loaded = rec('2024-06-01T09:30:00Z')
    await guard.submit(loaded)

    expect(guard.dialogOpen()).toBe(false)
    // The write receives the SAME record object it was given — the payload is
    // provably built from the version that was compared.
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toBe(loaded)
  })

  it('warns and sends NOTHING when meta.modified CHANGED (the acceptance criterion)', async () => {
    const { guard, save } = makeGuard(async () => rec('2024-06-02T11:00:00Z'))

    await guard.submit(rec('2024-06-01T09:30:00Z'))

    expect(guard.dialogOpen()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  it('treats an ABSENT meta on BOTH sides as not stale — saves, unprotected', async () => {
    // The documented decision (a): "absent" equals only itself, so two records the
    // server described without any timestamp compare EQUAL and the save proceeds
    // with no warning and no protection. The alternative — warning every time —
    // would be a 100%-false-positive prompt on such records.
    const { guard, save } = makeGuard(async () => rec(undefined))

    await guard.submit(rec(undefined))

    expect(guard.dialogOpen()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('warns when the timestamp APPEARED (absent at load, present now)', async () => {
    const { guard, save } = makeGuard(async () => rec('2024-06-02T11:00:00Z'))

    await guard.submit(rec(undefined))

    expect(guard.dialogOpen()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  it('warns when the timestamp DISAPPEARED (present at load, absent now)', async () => {
    const { guard, save } = makeGuard(async () => rec(undefined))

    await guard.submit(rec('2024-06-01T09:30:00Z'))

    expect(guard.dialogOpen()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })
})

describe('useStaleEditGuard (UC-X-04) — the three outcomes', () => {
  it('"save anyway" writes the version that was compared and closes the warning', async () => {
    const { guard, save, reload } = makeGuard(async () => rec('2024-06-02T11:00:00Z'))

    const loaded = rec('2024-06-01T09:30:00Z')
    await guard.submit(loaded)
    expect(save).not.toHaveBeenCalled()

    await guard.onSaveAnyway()

    expect(guard.dialogOpen()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toBe(loaded)
    expect(reload).not.toHaveBeenCalled()
  })

  it('"reload" refreshes the form and sends NO write', async () => {
    const { guard, save, reload } = makeGuard(async () => rec('2024-06-02T11:00:00Z'))

    await guard.submit(rec('2024-06-01T09:30:00Z'))
    await guard.onReload()

    expect(guard.dialogOpen()).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })

  it('closing the warning without choosing (cancel/Escape) writes nothing and re-arms', async () => {
    // "Keep editing" is the ABSENCE of an action, so the guard exposes no cancel
    // handler: AppDialog closes itself. Nothing must be written, and a second
    // submit must warn again rather than fall through.
    const { guard, save } = makeGuard(async () => rec('2024-06-02T11:00:00Z'))

    const loaded = rec('2024-06-01T09:30:00Z')
    await guard.submit(loaded)
    guard.dialogOpen.set(false)
    expect(save).not.toHaveBeenCalled()

    await guard.submit(loaded)
    expect(guard.dialogOpen()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })
})

describe('useStaleEditGuard (UC-X-04) — a failed check', () => {
  it('ABORTS the save and reports the error; never falls through to the write', async () => {
    const { guard, save } = makeGuard(async () => {
      throw new ApiError(500, { code: 'BOOM', message: 'Serverfel.' })
    })

    await guard.submit(rec('2024-06-01T09:30:00Z'))

    // No write, no warning (we do not know that it changed — only that we could
    // not find out), and the standard UC-X-05 error surface instead.
    expect(save).not.toHaveBeenCalled()
    expect(guard.dialogOpen()).toBe(false)
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].message).toBe('Serverfel.')
    expect(toasts[0].variant).toBe('error')
  })

  it('clears `checking` after a failure so a retry is possible', async () => {
    let fail = true
    const { guard, save } = makeGuard(async () => {
      if (fail) throw new Error('network')
      return rec('2024-06-01T09:30:00Z')
    })

    await guard.submit(rec('2024-06-01T09:30:00Z'))
    expect(guard.checking()).toBe(false)
    expect(save).not.toHaveBeenCalled()

    fail = false
    await guard.submit(rec('2024-06-01T09:30:00Z'))
    expect(save).toHaveBeenCalledTimes(1)
  })
})

describe('useStaleEditGuard (UC-X-04) — the cost', () => {
  it('checks once per submit and ignores a re-entrant submit while the GET is in flight', async () => {
    let release!: (record: Record) => void
    const refetch = vi.fn(() => new Promise<Record>((r) => (release = r)))
    const save = vi.fn<(loaded: Record) => Promise<void>>(async () => {})
    const guard = useStaleEditGuard<Record>({ refetch, save, reload: async () => {} })

    const loaded = rec('2024-06-01T09:30:00Z')
    const first = guard.submit(loaded)
    expect(guard.checking()).toBe(true)

    // A second submit (Enter can still reach the form while Save is disabled) must
    // NOT issue a second GET.
    await guard.submit(loaded)
    expect(refetch).toHaveBeenCalledTimes(1)

    release(rec('2024-06-01T09:30:00Z'))
    await first

    expect(guard.checking()).toBe(false)
    expect(refetch).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('costs NOTHING when the warning is answered with "save anyway" (no second check)', async () => {
    const refetch = vi.fn(async () => rec('2024-06-02T11:00:00Z'))
    const save = vi.fn<(loaded: Record) => Promise<void>>(async () => {})
    const guard = useStaleEditGuard<Record>({ refetch, save, reload: async () => {} })

    await guard.submit(rec('2024-06-01T09:30:00Z'))
    await guard.onSaveAnyway()

    // One GET for the whole save attempt, warning included — re-checking after the
    // user has already decided to overwrite would ask a question with no answer.
    expect(refetch).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledTimes(1)
  })
})

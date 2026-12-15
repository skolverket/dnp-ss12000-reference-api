import { TestBed } from '@angular/core/testing'
import { describe, it, expect } from 'vitest'
import { useLeaveGuard } from '@/composables'

// Not a Vue port (there was no useLeaveGuard spec): pins the one piece of new logic, the
// `effect` that replaced Vue's `watch(dialogOpen)` — a close without confirm/cancel must
// release the held navigation as "stay", and confirm must not be double-resolved.
function guardFor(dirty: boolean) {
  return TestBed.runInInjectionContext(() => useLeaveGuard(() => dirty))
}

describe('useLeaveGuard (Angular port)', () => {
  it('lets a clean form leave without asking', () => {
    expect(guardFor(false).canLeave()).toBe(true)
  })

  it('holds a dirty form until confirm, then leaves', async () => {
    const guard = guardFor(true)
    const decision = guard.canLeave()
    expect(guard.dialogOpen()).toBe(true)

    guard.onConfirm()
    TestBed.tick()

    await expect(decision).resolves.toBe(true)
    expect(guard.dialogOpen()).toBe(false)
  })

  it('treats a dialog close without confirm (Escape/overlay) as stay', async () => {
    const guard = guardFor(true)
    const decision = guard.canLeave()
    TestBed.tick()

    guard.dialogOpen.set(false)
    TestBed.tick()

    await expect(decision).resolves.toBe(false)
  })

  it('never blocks after markSaved', () => {
    const guard = guardFor(true)
    guard.markSaved()
    expect(guard.canLeave()).toBe(true)
  })
})

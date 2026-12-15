import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ApiError, ApiTimeoutError, REQUEST_TIMEOUT_MS } from '@/api'
import { useToast } from '@/components/kit/useToast'
import { presentError, performWrite, type FieldErrors } from '@/composables'
import { clearToasts } from '../../testing/helpers'

function currentToasts() {
  return useToast().toasts()
}

describe('presentError (UC-X-05)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('shows the server message from an ApiError body (error variant)', () => {
    presentError(new ApiError(404, { code: 'NOT_FOUND', message: 'Personen hittades inte.' }))
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
    expect(toast.message).toBe('Personen hittades inte.')
  })

  it('shows a generic message containing the status when the ApiError has no body', () => {
    presentError(new ApiError(404))
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
    expect(toast.message).toContain('404')
  })

  it.each([
    ['TypeError', new TypeError('Failed to fetch')],
    ['plain string', 'boom' as unknown],
    ['undefined', undefined],
    ['null', null],
  ])('shows a generic toast and does not crash for a %s throw', (_label, thrown) => {
    expect(() => presentError(thrown)).not.toThrow()
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
    expect(toast.message).toBe('Något gick fel. Försök igen.')
  })

  it('logs code + status but never the error body object (REQ-UX-09)', () => {
    const body = { code: 'BAD', message: 'contains civicNo 199001011234' }
    presentError(new ApiError(400, body))
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = errorSpy.mock.calls[0]
    expect(logged.join(' ')).toContain('code=BAD')
    expect(logged.join(' ')).toContain('status=400')
    // The body object must never be passed to console.error.
    expect(logged).not.toContain(body)
    // And no argument should be the message string carrying sensitive data.
    expect(logged.join(' ')).not.toContain('civicNo')
  })

  describe('onFieldErrors seam (UC-X-01)', () => {
    it('invokes the callback for a 400 with { _form: message }', () => {
      const onFieldErrors = vi.fn<(e: FieldErrors) => boolean>(() => false)
      presentError(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }), {
        onFieldErrors,
      })
      expect(onFieldErrors).toHaveBeenCalledWith({ _form: 'Ogiltig referens.' })
    })

    it('suppresses the toast when the callback returns true', () => {
      presentError(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }), {
        onFieldErrors: () => true,
      })
      expect(currentToasts()).toHaveLength(0)
    })

    it('still toasts when the callback returns false', () => {
      presentError(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }), {
        onFieldErrors: () => false,
      })
      expect(currentToasts()).toHaveLength(1)
    })

    it('does not invoke the callback for a non-400 error', () => {
      const onFieldErrors = vi.fn<(e: FieldErrors) => boolean>(() => true)
      presentError(new ApiError(404, { code: 'X', message: 'Ej hittad.' }), { onFieldErrors })
      expect(onFieldErrors).not.toHaveBeenCalled()
      expect(currentToasts()).toHaveLength(1)
    })
  })
})

// UC-INF-26 — copy for a request that never came back. The point of these tests is
// what the copy must NOT say: a timed-out write is ambiguous, so claiming either
// outcome would be a fabrication about whether the user's change took effect.
describe('presentError — request timeout (UC-INF-26)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('names the timeout for a read and invites a retry', () => {
    presentError(new ApiTimeoutError('GET', REQUEST_TIMEOUT_MS))
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
    // Not the generic string: "the server did not answer in time" is actionable.
    expect(toast.message).toBe('Servern svarade inte i tid. Försök igen.')
  })

  it.each(['POST', 'PUT', 'DELETE', 'PATCH'])(
    'never claims a timed-out %s failed, and warns before a retry',
    (method) => {
      presentError(new ApiTimeoutError(method, REQUEST_TIMEOUT_MS))
      const [toast] = currentToasts()
      expect(toast.variant).toBe('error')
      // States the ambiguity and points at the only safe next step.
      expect(toast.message).toContain('kan redan ha utförts')
      expect(toast.message).toContain('läs in sidan igen')
      // ⚠ And resolves it in NEITHER direction — telling a user their delete failed
      // when the entity is gone is the error class this use case exists to avoid.
      expect(toast.message).not.toContain('misslyckades')
      expect(toast.message).not.toContain('sparades')
      expect(toast.message).not.toContain('gick förlorad')
      // The read copy's bare "try again" would be wrong advice for a write.
      expect(toast.message).not.toBe('Servern svarade inte i tid. Försök igen.')
    },
  )

  it('fabricates no HTTP status in the copy', () => {
    for (const method of ['GET', 'DELETE']) {
      clearToasts()
      presentError(new ApiTimeoutError(method, REQUEST_TIMEOUT_MS))
      // No response ever completed, so there is no status to name — not 408, not 0.
      expect(currentToasts()[0].message).not.toMatch(/HTTP|408/)
    }
  })

  it('logs the method and the deadline only — no path, no payload (REQ-UX-09)', () => {
    presentError(new ApiTimeoutError('DELETE', REQUEST_TIMEOUT_MS))
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = errorSpy.mock.calls[0].join(' ')
    expect(logged).toContain('method=DELETE')
    expect(logged).toContain(`timeoutMs=${REQUEST_TIMEOUT_MS}`)
    // A request path can itself carry an entity id, so it is not logged either.
    expect(logged).not.toContain('/')
  })

  it('keeps its own copy over a caller fallbackMessage', () => {
    presentError(new ApiTimeoutError('GET', REQUEST_TIMEOUT_MS), {
      fallbackMessage: 'Kunde inte hämta listan.',
    })
    // Naming the failure mode beats a per-screen generic.
    expect(currentToasts()[0].message).toContain('svarade inte i tid')
  })

  it('does not route to the field-error seam — a timeout carries no field information', () => {
    const onFieldErrors = vi.fn<(e: FieldErrors) => boolean>(() => true)
    presentError(new ApiTimeoutError('PUT', REQUEST_TIMEOUT_MS), { onFieldErrors })
    expect(onFieldErrors).not.toHaveBeenCalled()
    expect(currentToasts()).toHaveLength(1)
  })

  it('does not crash and still toasts (the UC-X-05 contract holds for the new type)', () => {
    expect(() => presentError(new ApiTimeoutError('GET', REQUEST_TIMEOUT_MS))).not.toThrow()
    expect(currentToasts()).toHaveLength(1)
  })
})

describe('performWrite (UC-X-07)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('applies the optimistic update before the action resolves, then shows a success toast', async () => {
    const order: string[] = []
    const apply = vi.fn(() => order.push('apply'))
    const revert = vi.fn()
    const action = vi.fn(async () => {
      order.push('action')
    })

    const ok = await performWrite({
      action,
      successMessage: 'Sparat.',
      optimistic: { apply, revert },
    })

    expect(ok).toBe(true)
    expect(order).toEqual(['apply', 'action'])
    expect(revert).not.toHaveBeenCalled()
    const [toast] = currentToasts()
    expect(toast.variant).toBe('success')
    expect(toast.message).toBe('Sparat.')
  })

  it('reverts and presents the error on failure, returns false, shows no success toast', async () => {
    const revert = vi.fn()
    const ok = await performWrite({
      action: async () => {
        throw new ApiError(404, { code: 'NOT_FOUND', message: 'Hittades inte.' })
      },
      successMessage: 'Sparat.',
      optimistic: { apply: vi.fn(), revert },
    })

    expect(ok).toBe(false)
    expect(revert).toHaveBeenCalledTimes(1)
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
    expect(toast.message).toBe('Hittades inte.')
  })

  it('handles failure without an optimistic block: returns false + error toast, no crash', async () => {
    const ok = await performWrite({
      action: async () => {
        throw new ApiError(500)
      },
      successMessage: 'Sparat.',
    })

    expect(ok).toBe(false)
    const [toast] = currentToasts()
    expect(toast.variant).toBe('error')
  })

  it('still presents the original error when revert throws, and does not reject', async () => {
    const ok = await performWrite({
      action: async () => {
        throw new ApiError(404, { code: 'X', message: 'Ursprungsfel.' })
      },
      successMessage: 'Sparat.',
      optimistic: {
        apply: vi.fn(),
        revert: () => {
          throw new Error('revert boom')
        },
      },
    })

    expect(ok).toBe(false)
    // The original error is what the user sees, not the revert failure.
    const errorToasts = currentToasts().filter((t) => t.variant === 'error')
    expect(errorToasts).toHaveLength(1)
    expect(errorToasts[0].message).toBe('Ursprungsfel.')
  })

  it('passes errorOptions.onFieldErrors through so a 400 can suppress the toast', async () => {
    const onFieldErrors = vi.fn<(e: FieldErrors) => boolean>(() => true)
    const ok = await performWrite({
      action: async () => {
        throw new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' })
      },
      successMessage: 'Sparat.',
      errorOptions: { onFieldErrors },
    })

    expect(ok).toBe(false)
    expect(onFieldErrors).toHaveBeenCalledWith({ _form: 'Ogiltig referens.' })
    expect(currentToasts()).toHaveLength(0)
  })
})

// The success toast's LIFETIME. `useToast` owns the timer and `performWrite` states no
// opinion about it, which is what this pins: the per-call override that used to live here
// was plumbing for the UC-X-08 undo (a toast carrying an action needs longer than one that
// only reports), and the "no undo for delete" ruling of 2026-08-21 withdrew it. Every
// success toast this module raises only reports, so the kit default is the right lifetime
// and nothing may quietly re-introduce a second number.
describe('performWrite — the success toast lifetime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('leaves the useToast default of 5 s in place', async () => {
    await performWrite({ action: async () => undefined, successMessage: 'Sparat.' })

    expect(currentToasts()).toHaveLength(1)
    vi.advanceTimersByTime(4999)
    expect(currentToasts()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(currentToasts()).toHaveLength(0)
  })
})

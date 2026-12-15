import { describe, expect, it } from 'vitest'
import { parentActivityError } from './activity-form'

// Only activity-create-view.spec asserted that a non-v4 Skolverket id is accepted; the rule is
// shared, so it is pinned here for both forms.
describe('parentActivityError', () => {
  it.each(['createForm', 'editForm'] as const)('accepts a non-v4 UUID on %s', (form) => {
    expect(parentActivityError(' 9b2f6d40-1c3e-1a55-9f0a-77c1b0d9e412 ', form)).toBe('')
  })

  it.each(['createForm', 'editForm'] as const)('rejects a non-UUID on %s', (form) => {
    expect(parentActivityError('not-a-uuid', form)).toBe('Id måste vara ett giltigt UUID.')
  })
})

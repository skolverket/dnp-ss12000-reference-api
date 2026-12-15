import { describe, it, expect, vi } from 'vitest'
import { UUID_V4, newUuid } from '@/utils/uuid'

describe('newUuid', () => {
  it('makes a v4 UUID without crypto.randomUUID, which plain HTTP does not have', () => {
    const randomUUID = vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new Error('not a secure context')
    })
    const first = newUuid()
    expect(first).toMatch(UUID_V4)
    expect(newUuid()).not.toBe(first)
    randomUUID.mockRestore()
  })
})

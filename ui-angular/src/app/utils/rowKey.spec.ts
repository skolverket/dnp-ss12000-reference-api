import { describe, it, expect } from 'vitest'
import { keyByLoadOrder } from '@/utils/rowKey'

// The shared render-key helper behind UC-INF-16, extracted from useLogList,
// useStatisticsList and RelatedLogsPanel.
//
// The records are deliberately trivial and NOT LogEntry/StatisticsEntry: the helper holds
// no entity knowledge (same division of labour utils/sort.ts states in its header), so
// a `{ message }` shape exercises exactly what it does know about. What it must be
// asserted on is the reason it exists — the two payloads it serves have no id and no
// unique field combination, so the key has to be an identity that content cannot
// supply and that a later page cannot shift.
//
// The three consumers' own specs (tests/LogListView.spec.ts,
// tests/StatisticsListView.spec.ts, tests/RelatedLogsPanel.spec.ts) assert the same
// two guards THROUGH the rendered table, which is where a wrong key actually hurts.
// These are the unit-level statements of the same properties.
interface Entry {
  message: string
}

const keys = <T>(rows: { key: number; entry: T }[]) => rows.map((row) => row.key)

describe('keyByLoadOrder (UC-INF-16 render keys for id-less records)', () => {
  it('pairs each record with its index in load order', () => {
    const records: Entry[] = [{ message: 'a' }, { message: 'b' }, { message: 'c' }]

    expect(keyByLoadOrder(records)).toEqual([
      { key: 0, entry: { message: 'a' } },
      { key: 1, entry: { message: 'b' } },
      { key: 2, entry: { message: 'c' } },
    ])
  })

  // Guard 1 of 2. This is the assertion a content-derived key fails: a hash, a
  // JSON.stringify or a field concatenation gives these two records ONE key, Vue
  // mistracks the pair and half the data stops existing on a monitoring screen.
  it('gives byte-identical records DISTINCT keys', () => {
    const identical = (): Entry => ({ message: 'Kunde inte mappa kurskod' })
    const records = [identical(), identical(), identical()]

    const rows = keyByLoadOrder(records)

    expect(new Set(keys(rows)).size).toBe(3)
    // Each row still carries its OWN record object, not one shared survivor.
    expect(rows[0].entry).toBe(records[0])
    expect(rows[1].entry).toBe(records[1])
    expect(rows[2].entry).toBe(records[2])
  })

  // Guard 2 of 2. The key is an IDENTITY, not a position: appending a page must leave
  // every earlier key — and so every earlier DOM node — alone. This is the property
  // that makes the load-order index usable at all, and it is why the callers must pass
  // the append-only array rather than a projection of it.
  it('leaves the earlier keys untouched when a later page is appended', () => {
    const pageOne: Entry[] = [{ message: 'a' }, { message: 'b' }]
    const appended = pageOne.concat([{ message: 'c' }])

    const before = keys(keyByLoadOrder(pageOne))
    const after = keys(keyByLoadOrder(appended))

    expect(after).toHaveLength(3)
    expect(new Set(after).size).toBe(3)
    expect(after.slice(0, 2)).toEqual(before)
  })

  it('writes nothing onto the records and does not mutate the input array', () => {
    const records: Entry[] = [{ message: 'a' }, { message: 'b' }]

    const rows = keyByLoadOrder(records)

    // The key rides ALONGSIDE the record. A fabricated `id` — or a `key` written onto
    // the entry — would read like a contract field to the next reader and get copied
    // forward into code that trusts it; the wire declares neither (src/api/types.ts).
    for (const row of rows) {
      expect(Object.keys(row.entry)).toEqual(['message'])
    }
    expect(records).toEqual([{ message: 'a' }, { message: 'b' }])
  })

  it('returns nothing for no records', () => {
    expect(keyByLoadOrder([])).toEqual([])
  })
})

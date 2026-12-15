import { describe, it, expect } from 'vitest'
import { startOfDayOffsetDateTime } from '@/utils/queryDate'
import { buildQuery } from '@/api'

// The helper exists because `RequestHelper.parseQueryOptions` runs
// `OffsetDateTime.parse(value)` on six params (`meta.created.before/after`,
// `meta.modified.before/after`, `before`, `after`) and 400s on anything it cannot parse —
// and `OffsetDateTime.parse` rejects the bare `YYYY-MM-DD` a native <input type="date">
// yields. So what these tests assert is PARSEABILITY, not merely that a value was
// produced: asserting the latter is precisely how the organisation list shipped a filter
// that 400s on every use.
//
// The offset depends on the runner's zone, so every assertion is either shape-based or
// derived from the same `Date` the helper reads — never pinned to one zone's literal.

/** The RFC 3339 offset date-time form ISO_OFFSET_DATE_TIME accepts, at start of day. */
const RFC_3339_START_OF_DAY = /^\d{4}-\d{2}-\d{2}T00:00:00(Z|[+-]\d{2}:\d{2})$/

describe('startOfDayOffsetDateTime (UC-MON-03 / UC-ORG-01 date filters)', () => {
  it('turns a picker date into a full RFC 3339 offset date-time', () => {
    const result = startOfDayOffsetDateTime('2026-07-01')

    // NOT the raw picker value — that is the 400.
    expect(result).not.toBe('2026-07-01')
    expect(result).toMatch(RFC_3339_START_OF_DAY)
    expect(result.startsWith('2026-07-01T00:00:00')).toBe(true)
  })

  it('names an instant that really is local midnight on the chosen day', () => {
    // The round trip is the point: whatever the offset, the value must denote 00:00 of
    // the day the user picked in the user's own zone — not the day before, not 02:00.
    for (const date of ['2026-01-15', '2026-07-01', '2026-12-31']) {
      const parsed = new Date(startOfDayOffsetDateTime(date))
      expect(Number.isNaN(parsed.getTime()), date).toBe(false)
      const [year, month, day] = date.split('-').map(Number)
      expect(parsed.getFullYear(), date).toBe(year)
      expect(parsed.getMonth() + 1, date).toBe(month)
      expect(parsed.getDate(), date).toBe(day)
      expect(parsed.getHours(), date).toBe(0)
      expect(parsed.getMinutes(), date).toBe(0)
      expect(parsed.getSeconds(), date).toBe(0)
    }
  })

  it('writes the offset in force ON that date, so summer/winter time is not assumed', () => {
    // A hard-coded offset (or a `Z`) would be wrong for half the year in any zone that
    // observes DST. Both values are checked against the offset the platform reports for
    // that same local date, which is the only source of truth available here.
    for (const date of ['2026-01-15', '2026-07-01']) {
      const [year, month, day] = date.split('-').map(Number)
      const expectedMinutes = -new Date(year, month - 1, day).getTimezoneOffset()
      const match = /([+-])(\d{2}):(\d{2})$/.exec(startOfDayOffsetDateTime(date))
      expect(match, date).not.toBeNull()
      const [, sign, hours, minutes] = match!
      const actualMinutes = (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes))
      expect(actualMinutes, date).toBe(expectedMinutes)
    }
  })

  it('pads a sub-hour offset correctly (zones like +05:30 exist)', () => {
    // Not zone-dependent: this pins the FORMATTING contract, which is where a
    // `${hours}:${minutes}` without padStart would silently emit `+5:30`.
    const offset = startOfDayOffsetDateTime('2026-07-01').slice(-6)
    expect(offset).toMatch(/^[+-]\d{2}:\d{2}$/)
  })

  it('survives the trip through buildQuery: no bare `+` on the wire', () => {
    // A bare `+` in a query string decodes to a SPACE, and `…T00:00:00 02:00` is a 400.
    // Both parse-group call sites go through buildQuery, so this is the composition that
    // actually ships — asserted for both param names.
    for (const key of ['after', 'meta.modified.after']) {
      const value = startOfDayOffsetDateTime('2026-07-01')
      const query = buildQuery({ [key]: value })

      expect(query, key).not.toMatch(/=[^&]*\+/)
      // …and it decodes back to exactly the parseable value.
      const decoded = new URLSearchParams(query).get(key)
      expect(decoded, key).toBe(value)
      expect(decoded, key).toMatch(RFC_3339_START_OF_DAY)
    }
  })
})

import { describe, it, expect } from 'vitest'
import { sortRows, type SortValue } from '@/utils/sort'

// The shared comparator behind UC-INF-09 (client-side list sorting, decision D1).
// Rows are deliberately trivial: the utility holds no entity knowledge, so a
// `{ id, name }` shape exercises exactly what it does know about.
interface Row {
  id: string
  name?: string | null
}

// The numeric equivalent (rule 4, UC-INF-15). `count` is the widened `SortValue`
// rather than `number` on purpose: the mixed-type test below needs a string in the
// same column, which is the case it pins down.
interface CountRow {
  id: string
  count: SortValue
}

const byName = (row: Row) => row.name
const byCount = (row: CountRow) => row.count
const names = (rows: Row[]) => rows.map((row) => row.name)
const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

describe('sortRows (UC-INF-09 shared comparator)', () => {
  it('returns the SAME array reference when no sort is active', () => {
    const rows: Row[] = [
      { id: '1', name: 'B' },
      { id: '2', name: 'A' },
    ]
    expect(sortRows(rows, null, byName, 'sv-SE')).toBe(rows)
  })

  it('orders ascending and descending, and never mutates the input', () => {
    const rows: Row[] = [
      { id: '1', name: 'Cecilia' },
      { id: '2', name: 'Anna' },
      { id: '3', name: 'Bertil' },
    ]

    const asc = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'sv-SE')
    expect(names(asc)).toEqual(['Anna', 'Bertil', 'Cecilia'])

    const desc = sortRows(rows, { key: 'name', direction: 'desc' }, byName, 'sv-SE')
    expect(names(desc)).toEqual(['Cecilia', 'Bertil', 'Anna'])

    // The caller's rows are the reactive page state — sorting must copy, not sort
    // in place.
    expect(names(rows)).toEqual(['Cecilia', 'Anna', 'Bertil'])
  })

  // Rule 1. This is the assertion a naive `<` (or an `en` collation) fails: code
  // units put Ängström before Åkesson, and an English collation folds all three
  // in with A/O, ahead of Zetterberg.
  it('collates å/ä/ö AFTER z in sv-SE (a naive string compare gets this wrong)', () => {
    const rows: Row[] = [
      { id: '1', name: 'Öberg' },
      { id: '2', name: 'Ängström' },
      { id: '3', name: 'Zetterberg' },
      { id: '4', name: 'Åkesson' },
      { id: '5', name: 'Andersson' },
    ]

    const asc = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'sv-SE')
    expect(names(asc)).toEqual(['Andersson', 'Zetterberg', 'Åkesson', 'Ängström', 'Öberg'])

    // Proof the expectation is locale-driven and not accidental: the same rows
    // under an English collation order differently.
    const english = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'en')
    expect(names(english)).toEqual(['Åkesson', 'Andersson', 'Ängström', 'Öberg', 'Zetterberg'])

    // …and differently again from a raw code-unit sort, which swaps Ä and Å.
    expect(names(asc)).not.toEqual([...names(rows)].sort())
  })

  // Rule 2.
  it('sorts blank values LAST in both directions', () => {
    const rows: Row[] = [
      { id: '1', name: undefined },
      { id: '2', name: 'Bertil' },
      { id: '3', name: null },
      { id: '4', name: 'Anna' },
      { id: '5', name: '   ' }, // whitespace-only counts as blank
    ]

    const asc = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'sv-SE')
    expect(ids(asc).slice(0, 2)).toEqual(['4', '2'])
    expect(ids(asc).slice(2)).toEqual(['1', '3', '5'])

    // Flipping the direction reverses the VALUES but must not float "nothing" to
    // the top of the screen.
    const desc = sortRows(rows, { key: 'name', direction: 'desc' }, byName, 'sv-SE')
    expect(ids(desc).slice(0, 2)).toEqual(['2', '4'])
    expect(ids(desc).slice(2)).toEqual(['1', '3', '5'])
  })

  it('never stringifies a missing value into "undefined" or "null"', () => {
    const rows: Row[] = [
      { id: '1', name: undefined },
      { id: '2', name: 'Anna' },
    ]
    const sorted = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'sv-SE')
    // A `String(value)` comparator would order 'Anna' < 'undefined' and put the
    // blank row second by comparing the literal text — right answer, wrong reason.
    // What must never happen is the placeholder becoming a comparable value: it
    // stays blank, so it sorts last in BOTH directions (see the test above).
    expect(sorted[1].name).toBeUndefined()
    expect(names(sorted).some((name) => name === 'undefined' || name === 'null')).toBe(false)
  })

  // Rule 3.
  it('is stable: equal keys keep their loaded order, in both directions', () => {
    const rows: Row[] = [
      { id: 'first', name: 'Lärare' },
      { id: 'second', name: 'Lärare' },
      { id: 'third', name: 'Lärare' },
      { id: 'fourth', name: 'Rektor' },
    ]

    const asc = sortRows(rows, { key: 'name', direction: 'asc' }, byName, 'sv-SE')
    expect(ids(asc)).toEqual(['first', 'second', 'third', 'fourth'])

    // The index tiebreak is NOT reversed with the direction: the tied rows keep
    // their loaded order even though the groups swap places.
    const desc = sortRows(rows, { key: 'name', direction: 'desc' }, byName, 'sv-SE')
    expect(ids(desc)).toEqual(['fourth', 'first', 'second', 'third'])

    // Two blanks tie the same way.
    const blanks: Row[] = [
      { id: 'a', name: null },
      { id: 'b', name: undefined },
    ]
    expect(ids(sortRows(blanks, { key: 'name', direction: 'desc' }, byName, 'sv-SE'))).toEqual([
      'a',
      'b',
    ])
  })

  it('reads the value through the caller-supplied key (one reader, many columns)', () => {
    const rows = [
      { id: '1', a: 'Z', b: 'A' },
      { id: '2', a: 'A', b: 'Z' },
    ]
    const valueOf = (row: (typeof rows)[number], key: string): SortValue =>
      key === 'a' ? row.a : row.b

    expect(ids(sortRows(rows, { key: 'a', direction: 'asc' }, valueOf, 'sv-SE'))).toEqual([
      '2',
      '1',
    ])
    expect(ids(sortRows(rows, { key: 'b', direction: 'asc' }, valueOf, 'sv-SE'))).toEqual([
      '1',
      '2',
    ])
  })

  it("reads each row's value exactly once (the reader can be a lookup)", () => {
    const rows: Row[] = [
      { id: '1', name: 'C' },
      { id: '2', name: 'A' },
      { id: '3', name: 'B' },
      { id: '4', name: 'D' },
    ]
    let reads = 0
    const counting = (row: Row) => {
      reads += 1
      return row.name
    }

    sortRows(rows, { key: 'name', direction: 'asc' }, counting, 'sv-SE')
    expect(reads).toBe(rows.length)
  })

  // ---------------------------------------------------------------------------
  // Rule 4 (UC-INF-15). Still no entity knowledge: a `{ id, count }` shape is a
  // stand-in for any numeric column, the way `{ id, name }` is for a text one.
  // ---------------------------------------------------------------------------

  it('orders numbers by MAGNITUDE, not as text (9 before 10), in both directions', () => {
    const rows: CountRow[] = [
      { id: 'ten', count: 10 },
      { id: 'nine', count: 9 },
      { id: 'hundred', count: 100 },
    ]

    const asc = sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(asc)).toEqual(['nine', 'ten', 'hundred'])

    const desc = sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE')
    expect(ids(desc)).toEqual(['hundred', 'ten', 'nine'])

    // Proof the numeric branch is doing something collation cannot: the SAME
    // digits read as text collate 10 and 100 ahead of 9 — the lying order that
    // kept these columns unsortable.
    const asText: CountRow[] = [
      { id: 'ten', count: '10' },
      { id: 'nine', count: '9' },
      { id: 'hundred', count: '100' },
    ]
    const collated = sortRows(asText, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(collated)).toEqual(['ten', 'hundred', 'nine'])
  })

  // Rule 4's whole point. `0` is the COMMON reading of a count column, so if the
  // blank test caught it, "blanks last" would be lying about a real value in both
  // directions — and a resource with 0 new records would rank below one with no
  // count at all.
  it('treats 0 as a VALUE, not a blank, in both directions', () => {
    const rows: CountRow[] = [
      { id: 'blank', count: null },
      { id: 'zero', count: 0 },
      { id: 'three', count: 3 },
      { id: 'missing', count: undefined },
    ]

    const asc = sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(asc)).toEqual(['zero', 'three', 'blank', 'missing'])

    const desc = sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE')
    expect(ids(desc)).toEqual(['three', 'zero', 'blank', 'missing'])

    // Said once more as the rule itself, independent of the exact permutations
    // above: whichever way the arrow points, a real 0 outranks having no value.
    for (const direction of ['asc', 'desc'] as const)
      for (const blank of ['blank', 'missing']) {
        const order = ids(sortRows(rows, { key: 'count', direction }, byCount, 'sv-SE'))
        expect(order.indexOf('zero')).toBeLessThan(order.indexOf(blank))
      }
  })

  it('orders negative numbers and ±Infinity by magnitude too', () => {
    const rows: CountRow[] = [
      { id: 'pos-inf', count: Number.POSITIVE_INFINITY },
      { id: 'zero', count: 0 },
      { id: 'neg-five', count: -5 },
      { id: 'neg-inf', count: Number.NEGATIVE_INFINITY },
      { id: 'ten', count: 10 },
    ]

    const asc = sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(asc)).toEqual(['neg-inf', 'neg-five', 'zero', 'ten', 'pos-inf'])

    const desc = sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE')
    expect(ids(desc)).toEqual(['pos-inf', 'ten', 'zero', 'neg-five', 'neg-inf'])
  })

  // NaN is treated as BLANK, which is a different answer from 0 above and for a
  // different reason: it compares false against everything including itself, so in
  // the numeric branch it would report "greater" both ways round — not an ordering,
  // and `Array#sort`'s result for one is implementation-defined.
  it('treats NaN as blank, tying with the other blanks rather than ordering', () => {
    // A blank BEFORE the NaN in load order: both are blank, so rule 3's tiebreak
    // keeps them in that order. A NaN that reached the numeric branch would be a
    // VALUE and jump ahead of the blank instead.
    const tied: CountRow[] = [
      { id: 'null-first', count: null },
      { id: 'nan-second', count: Number.NaN },
    ]
    for (const direction of ['asc', 'desc'] as const)
      expect(ids(sortRows(tied, { key: 'count', direction }, byCount, 'sv-SE'))).toEqual([
        'null-first',
        'nan-second',
      ])

    const rows: CountRow[] = [
      { id: 'nan', count: Number.NaN },
      { id: 'zero', count: 0 },
      { id: 'five', count: 5 },
      { id: 'two', count: 2 },
    ]

    const asc = sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(asc)).toEqual(['zero', 'two', 'five', 'nan'])

    const desc = sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE')
    expect(ids(desc)).toEqual(['five', 'two', 'zero', 'nan'])
  })

  // Rule 3, through the numeric branch: one stability path, not two.
  it('is stable for numeric ties, via the SAME index tiebreak', () => {
    const rows: CountRow[] = [
      { id: 'first', count: 7 },
      { id: 'second', count: 7 },
      { id: 'third', count: 7 },
      { id: 'fourth', count: 9 },
    ]

    expect(ids(sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE'))).toEqual([
      'first',
      'second',
      'third',
      'fourth',
    ])
    // Not reversed with the direction: the groups swap, the tied rows do not.
    expect(ids(sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE'))).toEqual([
      'fourth',
      'first',
      'second',
      'third',
    ])

    // Equal infinities tie the same way — they are `!==`-equal, so they reach the
    // tiebreak and never subtract to NaN.
    const infinite: CountRow[] = [
      { id: 'a', count: Number.POSITIVE_INFINITY },
      { id: 'b', count: Number.POSITIVE_INFINITY },
    ]
    expect(ids(sortRows(infinite, { key: 'count', direction: 'desc' }, byCount, 'sv-SE'))).toEqual([
      'a',
      'b',
    ])
  })

  // Mixed types in ONE column should not happen — a column sorts by one field —
  // but "should not" is not "cannot", and an undefined comparison reorders rows
  // silently. Numbers rank ahead of strings, and the group order flips with the
  // direction.
  it('ranks by TYPE when a column mixes numbers and strings, as a total order', () => {
    const rows: CountRow[] = [
      { id: 'text-B', count: 'B' },
      { id: 'num-2', count: 2 },
      { id: 'text-A', count: 'A' },
      { id: 'num-1', count: 1 },
    ]

    const asc = sortRows(rows, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')
    expect(ids(asc)).toEqual(['num-1', 'num-2', 'text-A', 'text-B'])

    const desc = sortRows(rows, { key: 'count', direction: 'desc' }, byCount, 'sv-SE')
    expect(ids(desc)).toEqual(['text-B', 'text-A', 'num-2', 'num-1'])

    // TOTAL, i.e. transitive: with every value distinct nothing reaches the
    // tiebreak, so the result must not depend on the order the rows arrived in.
    // A cross-type comparison (collating a number as its digits) fails exactly
    // here — 2 < 10 as numbers, but as text '10' < '15' < '2'.
    const permutations: CountRow[][] = [
      [
        { id: 'num-10', count: 10 },
        { id: 'text-15', count: '15' },
        { id: 'num-2', count: 2 },
      ],
      [
        { id: 'text-15', count: '15' },
        { id: 'num-2', count: 2 },
        { id: 'num-10', count: 10 },
      ],
      [
        { id: 'num-2', count: 2 },
        { id: 'num-10', count: 10 },
        { id: 'text-15', count: '15' },
      ],
    ]
    for (const permutation of permutations)
      expect(
        ids(sortRows(permutation, { key: 'count', direction: 'asc' }, byCount, 'sv-SE')),
      ).toEqual(['num-2', 'num-10', 'text-15'])
  })
})

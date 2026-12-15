// Client-side list ordering for the five entity lists (UC-INF-09).
//
// WHY THIS EXISTS — authorised deviation from REQ-API-05, decision D1
// (documentation/ui-task-plan.md). The `sortkey` param §7.1 declares is not
// implemented anywhere in the gateway (correction C2) and the API cannot change,
// so a header click used to cost a full re-query that came back with the same
// rows in the same order behind a direction arrow that was lying. Sorting
// therefore happens here, over the rows already loaded.
//
// A sibling of format.ts and, like it, a PURE helper: the caller passes the
// active locale so it works outside a component setup(), and it holds no entity
// knowledge — each list supplies `valueOf(row, key)`, i.e. what one column sorts
// by. The four ordering rules are all deliberate:
//
//   1. TEXT COLLATION IN THE ACTIVE LOCALE (REQ-UX-13). A column that renders
//      text compares by `localeCompare` and nothing else. A naive `<` compares
//      UTF-16 code units, which orders `Ängström` before `Åkesson` and (under an
//      `en` collation) both before `Zetterberg` — wrong in Swedish, where å, ä
//      and ö are distinct letters sorting after z. Collation is for text ONLY:
//      it cannot order numbers, where text puts 9 after 10 and zero-padding into
//      sortable strings breaks silently above the pad width. A numeric column
//      takes rule 4 instead — the branch this file said it lacked, added by
//      UC-INF-15 once real numeric columns needed it.
//   2. BLANKS LAST, IN BOTH DIRECTIONS. An absent value is not a value, so it
//      never competes for either end of the range: flipping the direction must
//      not float "nothing" to the top of the screen. Blank means null,
//      undefined or whitespace-only — never the string "undefined", which is
//      what stringifying a missing field would otherwise produce.
//   3. STABLE. Rows whose keys compare equal keep the order they were loaded in,
//      via an EXPLICIT index tiebreak rather than by trusting `Array#sort`. The
//      tiebreak is deliberately NOT reversed with the direction, so flipping
//      asc ⇄ desc never shuffles the rows that tie. Numeric ties (rule 4) go
//      through this same tiebreak — there is one stability path, not two.
//   4. NUMBERS COMPARE AS NUMBERS (UC-INF-15), AND `0` IS A VALUE. Two numbers
//      compare by magnitude, so -5 < 0 < 9 < 10 and ±Infinity land at the ends.
//      The blank test is therefore on the NORMALISED value being null — never on
//      falsiness, never on `=== ''`. `0` is the COMMON reading of a count column
//      (`StatisticsEntry.newCount` and its two siblings are plain `number`,
//      src/api/types.ts), and folding it into rule 2 would rank a real zero below
//      a row that has no count at all, in both directions: rule 2 lying about a
//      value that exists.
//      NaN normalises to BLANK. It compares false against everything including
//      itself, so left in the numeric branch it would report "greater" BOTH ways
//      round — compare(NaN, 5), compare(5, NaN) and even compare(NaN, NaN) all
//      yield +1, which is not an ordering at all, and `Array#sort`'s output for an
//      inconsistent comparator is implementation-defined (it does not reach the
//      rule 3 tiebreak either, since NaN is not `===` itself).
//      Blank is a rule this file already has and already tests, an uncomputable
//      count is nearer to no count than to any count, and the alternative of
//      throwing is worse here: this runs inside a `computed` on the render path,
//      so one bad cell would blank the whole table rather than one cell.
//      A number and a string in the SAME column should not happen — a column
//      sorts by one field — but "should not" is not "cannot", and an undefined
//      comparison silently reorders rows. So it is defined: values rank by TYPE
//      first, numbers ahead of strings ascending, flipping with the direction
//      like any other comparison. Which type leads is arbitrary; being a TOTAL
//      order is not. Comparing ACROSS the types instead — collating a number as
//      its digits — is provably non-transitive (2 < 10 as numbers, yet as text
//      '10' < '15' < '2' closes the cycle), i.e. the same undefined sort as NaN.

import type { SortState } from '@/components/kit'

/** What a column sorts by: the text or number it shows, or nothing at all. */
export type SortValue = string | number | null | undefined

/** Row + column key → that column's sortable value (supplied per list). */
export type SortValueReader<T> = (row: T, key: string) => SortValue

/**
 * A read value reduced to what the comparator orders by: a trimmed non-empty
 * string, a real number, or `null` meaning BLANK.
 *
 * `null` is the ONE blank marker, and it is reached only from null, undefined, a
 * whitespace-only string or NaN — never from `0`, which is a value (rule 4).
 * Trimming here means leading/trailing space never decides the order.
 */
function normalise(value: SortValue): string | number | null {
  if (value === null || value === undefined) return null
  // `Number.isNaN`, not the global `isNaN`, which coerces its argument.
  if (typeof value === 'number') return Number.isNaN(value) ? null : value
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Order `rows` by the active sort.
 *
 * Returns the input array untouched when no sort is active (an unsorted list
 * costs no copy); otherwise a NEW array — the caller's rows are never mutated,
 * which matters because they are the reactive page state cursor paging appends
 * to.
 */
export function sortRows<T>(
  rows: T[],
  sort: SortState | null,
  valueOf: SortValueReader<T>,
  locale: string,
): T[] {
  if (!sort) return rows
  const factor = sort.direction === 'asc' ? 1 : -1
  return (
    rows
      // Read each row's value ONCE: `valueOf` can do real work (a duties /
      // activities reference label is a dictionary lookup) and a comparator runs
      // O(n log n) times. Normalising here also means blank is a single
      // `=== null` check below.
      .map((row, index) => ({ row, index, value: normalise(valueOf(row, sort.key)) }))
      .sort((a, b) => {
        // Rule 2 — decided BEFORE `factor` is applied, so blanks stay last in
        // both directions. Two blanks fall through to the index tiebreak.
        if (a.value === null || b.value === null) {
          if (a.value !== b.value) return a.value === null ? 1 : -1
        } else if (typeof a.value === 'number' && typeof b.value === 'number') {
          // Rule 4. `<` rather than `a - b`, and equality decided FIRST: two equal
          // Infinities subtract to NaN, which `Array#sort` silently coerces to a
          // tie, so the order of those rows would come from the engine's own
          // stability instead of rule 3's explicit tiebreak — the one thing rule 3
          // declines to trust. Same output today, wrong source of it.
          if (a.value !== b.value) return factor * (a.value < b.value ? -1 : 1)
        } else if (typeof a.value === 'number' || typeof b.value === 'number') {
          // Rule 4, mixed types — exactly one side is a number. Rank by TYPE so
          // the order stays total; never a tie, so it cannot reach the tiebreak.
          return factor * (typeof a.value === 'number' ? -1 : 1)
        } else {
          const compared = a.value.localeCompare(b.value, locale)
          if (compared !== 0) return factor * compared
        }
        return a.index - b.index // Rule 3
      })
      .map((entry) => entry.row)
  )
}

import { describe, it, expect } from 'vitest'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import tlh from '@/i18n/locales/tlh'

// UC-INF-39 — the safety net for the two message catalogs, nothing else.
//
// src/i18n/index.ts configures `locale: 'sv-SE'` with `fallbackLocale: 'en'` and no
// missingWarn/fallbackWarn escalation. That combination is silent by design: a key that
// is missing from sv-SE resolves to the English string, and a key missing from BOTH
// renders its own dotted path into the UI. sv-SE is the primary locale (REQ-UX-13), so
// an English string appearing in a Swedish screen is a user-visible regression that no
// other gate — lint, vue-tsc, or any component spec — can observe. This file is the only
// thing in the suite that asserts the two catalogs compose.
//
// The catalogs are imported DIRECTLY, not through the configured `i18n` instance
// exported by src/i18n/index.ts. Going through the instance would resolve every lookup
// via the fallback chain and therefore report parity that does not exist; the sources are
// the subject here.

/** A message catalog node: either nested namespaces or string leaves. */
type MessageNode = Record<string, unknown>

interface CatalogScan {
  /** Dotted path of every string leaf, e.g. `activities.filters.allOrganisations`. */
  paths: string[]
  /**
   * Dotted path of every value that is neither a nested namespace nor a string, with the
   * type found. Reported rather than guessed at: silently recursing into an array or
   * treating a number as a leaf would let a real structural change through unnoticed.
   */
  unexpected: string[]
}

/**
 * Arrays and `null` are `typeof 'object'` but are not namespaces, so they must not be
 * recursed into — they land in `unexpected` instead.
 */
function isNamespace(value: unknown): value is MessageNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function describeType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/**
 * Collect the full dotted path of every leaf, recursively. Comparing full paths rather
 * than top-level keys or key counts is the whole point: a missing nested key is the
 * failure this file exists to catch, and both a shallow check and a count check would
 * pass while one was missing.
 *
 * Note on leaves: several values in both catalogs are built by `'…' + '…'` string
 * concatenation across source lines to stay inside prettier's 100-column printWidth.
 * That is a single string at runtime, so it needs no special handling here.
 */
function scan(node: MessageNode, prefix = ''): CatalogScan {
  const paths: string[] = []
  const unexpected: string[] = []

  for (const [key, value] of Object.entries(node)) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (isNamespace(value)) {
      const nested = scan(value, path)
      paths.push(...nested.paths)
      unexpected.push(...nested.unexpected)
    } else if (typeof value === 'string') {
      paths.push(path)
    } else {
      unexpected.push(`${path} (${describeType(value)})`)
    }
  }

  return { paths, unexpected }
}

const svScan = scan(svSE)
const enScan = scan(en)
const svPaths = [...svScan.paths].sort()
const enPaths = [...enScan.paths].sort()

/** Paths in `expected` that `actual` does not have. Sorted, so failures read stably. */
function missingFrom(expected: string[], actual: string[]): string[] {
  const present = new Set(actual)
  return expected.filter((path) => !present.has(path)).sort()
}

describe('i18n key parity between sv-SE and en (UC-INF-39)', () => {
  // A guard that compares two empty sets passes and looks like coverage. If either
  // catalog's default export is gutted or replaced, this is what says so. (An import
  // that throws outright fails the whole file before any test runs, which is also loud.)
  it('finds keys in both catalogs, so parity is never asserted over nothing', () => {
    expect(svPaths.length).toBeGreaterThan(0)
    expect(enPaths.length).toBeGreaterThan(0)
  })

  it('contains only nested namespaces and string leaves', () => {
    expect(svScan.unexpected).toEqual([])
    expect(enScan.unexpected).toEqual([])
  })

  // The two directions are separate tests on purpose. A mistyped key — the likelier
  // real-world mistake than a deletion — is simultaneously a missing path and an
  // unexpected one, and only separate tests report both names in one run; two assertions
  // in one `it` would stop at the first and hide half the answer. Asserting the
  // difference sets rather than `toEqual` on the two full path lists is also deliberate:
  // a diff of ~700 sorted strings is unreadable, while these name the offending paths.
  it('has every en key path in sv-SE (a missing one would silently render English)', () => {
    expect(missingFrom(enPaths, svPaths)).toEqual([])
  })

  it('has every sv-SE key path in en (a missing one loses the fallback)', () => {
    expect(missingFrom(svPaths, enPaths)).toEqual([])
  })
})

// tlh is a selectable locale too: a key it lacks would silently render English.
describe('i18n key parity between tlh and en', () => {
  const tlhScan = scan(tlh)
  const tlhPaths = [...tlhScan.paths].sort()

  it('contains only nested namespaces and string leaves', () => {
    expect(tlhScan.unexpected).toEqual([])
  })

  it('has every en key path in tlh', () => {
    expect(missingFrom(enPaths, tlhPaths)).toEqual([])
  })

  it('has every tlh key path in en', () => {
    expect(missingFrom(tlhPaths, enPaths)).toEqual([])
  })
})

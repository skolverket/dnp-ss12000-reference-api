import { describe, it, expect } from 'vitest'
import { compileErrors, i18n, t } from '@/i18n'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import tlh from '@/i18n/locales/tlh'

// UC-INF-44 — every message in both catalogs must survive the MESSAGE GRAMMAR the runtime uses.
//
// ANGULAR PORT. vue-i18n is gone; src/app/i18n/index.ts is the runtime now, and
// `compileErrors` there is its grammar (`{name}`, `{'literal'}`, nothing else). The rule
// below — import the parser the runtime uses, never a separately pinned copy — therefore
// points at that function. The history that follows is kept because the catalogs still
// carry the `{'@'}` escape it explains, and the translator still honours it. Test titles
// are the Vue ones (D12), so "vue-i18n's compiler" in a title now means that grammar.
//
// This exists because a bare `@` in a message value made `/ui/persons/new` and
// `/ui/persons/{id}/edit` render as BLANK PAGES in the built jar while all 1126 tests,
// lint and build stayed green. `@` is vue-i18n's linked-message prefix (`@:key`,
// `@.lower:key`), so `'anna@skola.se'` is not text — it is a malformed link, and the
// tokenizer rejects it with code 10 / domain `tokenizer` ("Invalid linked format").
//
// WHY NO EXISTING GATE COULD SEE IT — the asymmetry is in the runtime, not in our code.
// `getCompileContext` in @intlify/core-base (dist/core-base.mjs) installs an `onError`
// that branches on `process.env.NODE_ENV`:
//   * not production (vitest, `vite dev`) — `console.error`s a code frame and RETURNS.
//     The caller (`translate`, same file) sees its `occurred` flag set and returns the
//     RAW FORMAT STRING, so `t()` yields `anna@skola.se` and every spec passes.
//   * production (`vite build`, i.e. the jar) — `throw err`. The SyntaxError escapes
//     `t()` mid-render, so the whole component tree fails to mount: a blank page.
// Every component spec therefore runs on the branch that CANNOT fail. That is why this
// guard compiles the messages directly instead of asserting through a mounted view —
// mounting is the thing that was already proven blind.
//
// The compiler is imported from `@intlify/message-compiler` DELIBERATELY UNDECLARED in
// package.json. It is a transitive dependency of `vue-i18n` (via `@intlify/core-base`,
// both pinned to the same version by vue-i18n's own package.json), and resolving it that
// way is what makes this guard test the REAL rule: it always exercises the exact compiler
// build the runtime uses. Pinning a separate direct devDependency would let vue-i18n bump
// past it and leave this file quietly checking a stale grammar. If the import ever stops
// resolving, this spec fails loudly at import time, which is the correct outcome.
//
// A second, compiler-independent rule check follows the compiler check. It is not
// redundant: it states the escaping contract in a form a reader can act on ("write
// `{'@'}`"), and it survives the compiler import being unavailable.

/** A message catalog node: either nested namespaces or string leaves. */
type MessageNode = Record<string, unknown>

/** One string leaf, with the dotted path needed to name it in a failure. */
interface Leaf {
  path: string
  value: string
}

/**
 * Collect every string leaf with its full dotted path. Mirrors the walk in
 * tests/i18nKeyParity.spec.ts (arrays and `null` are `typeof 'object'` and must not be
 * recursed into) but keeps the VALUES, which is what there is to compile here. That spec
 * asserts the two catalogs have the same keys; this one asserts the values are loadable.
 * Non-string, non-namespace values are ignored here rather than reported — the parity
 * spec already fails on them, and duplicating that assertion would mean two files to
 * edit for one contract.
 */
function leaves(node: MessageNode, prefix = ''): Leaf[] {
  const found: Leaf[] = []

  for (const [key, value] of Object.entries(node)) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (typeof value === 'string') {
      found.push({ path, value })
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      found.push(...leaves(value as MessageNode, path))
    }
  }

  return found
}

const catalogs: Array<{ locale: string; leaves: Leaf[] }> = [
  { locale: 'sv-SE', leaves: leaves(svSE) },
  { locale: 'en', leaves: leaves(en) },
  { locale: 'tlh', leaves: leaves(tlh) },
]

/**
 * The literal escape hatch: `{'…'}` makes vue-i18n treat its contents as text, which is
 * how a message keeps a real `@` (`"anna{'@'}skola.se"` renders `anna@skola.se`).
 * Stripping those segments first is what lets the rule below look at only the characters
 * the compiler will interpret. `\\.` covers a backslash-escaped quote inside the literal.
 */
function stripLiterals(value: string): string {
  return value.replace(/\{\s*'(?:[^'\\]|\\.)*'\s*\}/g, '')
}

/**
 * Rule-based restatement of the compiler's grammar, for the two mistakes that are
 * plausible in hand-written copy.
 *
 * `@` is reported only when it does NOT start a linked reference (`@:key` / `@.mod:key`).
 * Flagging every `@` would be simpler but would contradict the compiler check the moment
 * anyone writes a legitimate link — two guards disagreeing is worse than one being loose.
 */
function metacharacterFindings(value: string): string[] {
  const findings: string[] = []
  const interpreted = stripLiterals(value)

  if (/@(?![:.])/.test(interpreted)) {
    findings.push(`unescaped '@' (vue-i18n link prefix) — write it as {'@'}`)
  }

  let depth = 0
  for (const char of interpreted) {
    if (char === '{') depth++
    else if (char === '}') depth--
    if (depth < 0) break
  }
  if (depth > 0) findings.push('unterminated {')
  if (depth < 0) findings.push('unbalanced }')

  return findings
}

/** `path — complaint` lines for every leaf the given check rejects. Sorted, so failures read stably. */
function offenders(items: Leaf[], check: (value: string) => string[]): string[] {
  return items
    .flatMap(({ path, value }) => check(value).map((finding) => `${path} — ${finding}`))
    .sort()
}

describe('i18n message syntax (UC-INF-44)', () => {
  // Same reasoning as tests/i18nKeyParity.spec.ts: a sweep over an empty list passes and
  // looks like coverage. If either catalog's default export is gutted, this says so.
  it.each(catalogs)(
    "finds string leaves in '$locale', so nothing is asserted over nothing",
    ({ leaves: found }) => {
      expect(found.length).toBeGreaterThan(0)
    },
  )

  // The compiler check is only worth anything if a bad message actually produces an
  // error through this exact call. `baseCompile` reports NOTHING when `onError` is absent
  // or renamed, so without this canary a future compiler version could turn the sweep
  // below into a no-op that stays green forever — the precise failure mode that let the
  // blank pages ship. The bad string here is the one that shipped.
  it("reports an error for a bare @ and none for the {'@'} escape", () => {
    expect(compileErrors('anna@skola.se')).not.toEqual([])
    expect(compileErrors("anna{'@'}skola.se")).toEqual([])
  })

  // One test per locale, each with a single assertion over its whole catalog, so a
  // failure names EVERY offending key in that locale rather than stopping at the first.
  it.each(catalogs)(
    "compiles every '$locale' message with vue-i18n's compiler",
    ({ leaves: found }) => {
      expect(offenders(found, compileErrors)).toEqual([])
    },
  )

  // Canary for the rule check, for the same reason as the compiler canary above: it
  // proves the detector can fail, and it pins the escaping contract by example.
  it('detects the metacharacter mistakes it claims to detect', () => {
    expect(metacharacterFindings('anna@skola.se')).toHaveLength(1)
    expect(metacharacterFindings("anna{'@'}skola.se")).toEqual([])
    expect(metacharacterFindings('EPPN {n}')).toEqual([])
    expect(metacharacterFindings('@:common.save')).toEqual([])
    expect(metacharacterFindings('a { b')).toEqual(['unterminated {'])
    expect(metacharacterFindings('a } b')).toEqual(['unbalanced }'])
  })

  it.each(catalogs)(
    "leaves no unescaped vue-i18n metacharacter in '$locale'",
    ({ leaves: found }) => {
      expect(offenders(found, metacharacterFindings)).toEqual([])
    },
  )

  // The escape must be INVISIBLE: the four placeholders it appears in are EPPN and email
  // hints, so a user who sees `anna{'@'}skola.se` — or `annaskola.se` — is worse off than
  // before. This renders them through the configured runtime and pins the exact text.
  //
  // NB this assertion would have passed BEFORE the escape was added, because the dev
  // branch described at the top of this file returns the raw format string on a compile
  // error. It is not a guard for the blank pages; it guards the FIX, i.e. that the escape
  // is spelled correctly ({'@'}, not {@}) and produces a literal @.
  //
  it.each<['sv-SE' | 'en', string, string]>([
    ['sv-SE', 'persons.createForm.eppn.placeholder', 'anna@skola.se'],
    ['sv-SE', 'persons.editForm.eppn.placeholder', 'anna@skola.se'],
    ['sv-SE', 'persons.createForm.emails.valuePlaceholder', 'anna@exempel.se'],
    ['sv-SE', 'persons.editForm.emails.valuePlaceholder', 'anna@exempel.se'],
    ['en', 'persons.createForm.eppn.placeholder', 'anna@skola.se'],
    ['en', 'persons.editForm.eppn.placeholder', 'anna@skola.se'],
    ['en', 'persons.createForm.emails.valuePlaceholder', 'anna@example.com'],
    ['en', 'persons.editForm.emails.valuePlaceholder', 'anna@example.com'],
  ])('renders %s %s as the literal %s', (locale, key, rendered) => {
    i18n.locale.set(locale)
    expect(t(key)).toBe(rendered)
  })

  // `|` splits a message into plural forms. It is LEGAL syntax, so the compiler accepts
  // it and the check above cannot see it — but an accidental one silently renders only
  // the text before the pipe, with no error anywhere. Neither catalog uses plurals today
  // (the only `|` in either source file sits inside a comment), so asserting none is a
  // free guard. If a real plural message is ever wanted, this assertion is the place to
  // record that decision rather than a rule to delete quietly.
  it.each(catalogs)(
    "uses no plural-form pipe in '$locale', so no message is truncated",
    ({ leaves: found }) => {
      expect(offenders(found, (value) => (value.includes('|') ? ['contains |'] : []))).toEqual([])
    },
  )
})

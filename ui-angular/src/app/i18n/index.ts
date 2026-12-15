import { signal, type WritableSignal } from '@angular/core'
import svSE from './locales/sv-SE'
import en from './locales/en'
import tlh from './locales/tlh'

// sv-SE is the primary UI language (REQ-UX-13) and the locale the app falls back to when
// nothing else is known; en is its `fallbackLocale`.
//
// `en` is NOT a "fallback stub", which is what this comment used to call it: both catalogs
// are complete (tests/i18nKeyParity.spec.ts holds them at key parity), and en is a language
// the user can SELECT in src/components/shell/language-switcher.ts.
//
// That switcher derives its options from the keys of `messages` below, so a locale added
// here appears in the control with no other change — it needs one `language.name.<key>`
// autonym per catalog; see that namespace's comment in src/i18n/locales/sv-SE.ts.

const messages: Record<string, unknown> = {
  'sv-SE': svSE,
  en,
  tlh,
}

/**
 * The locale keys this build has catalogs for. Read off `messages`, which is also what
 * `i18n.availableLocales` reports, so the set the switcher OFFERS and the set a stored value
 * is VALIDATED against cannot drift apart.
 * tests/LanguageSwitcher.spec.ts asserts the two agree rather than leaving it to this note.
 */
export const LOCALE_KEYS: readonly string[] = Object.keys(messages)

/** Where the app lands with no stored choice, and the answer to any unusable stored one. */
const DEFAULT_LOCALE = 'sv-SE'

/**
 * The storage key. Namespaced with the app's own name (`name` in package.json) so it reads
 * as this app's in a shared origin and cannot collide with another tool served from it.
 */
export const LOCALE_STORAGE_KEY = 'provisioning-reference-ui.locale'

/*
 * D19 — THE FIRST PERSISTED SETTING IN THIS APP, AND THE SCOPE OF THAT EXCEPTION. (The
 * second is the theme preference, src/theme/index.ts, stored under the same reasoning.)
 *
 * WHAT IS STORED: a locale key — one of `LOCALE_KEYS`, e.g. `sv-SE`. Nothing else. No record
 * data, no identifiers, nothing derived from what the user was looking at.
 *
 * WHY THE EXCEPTION WAS GRANTED. The "persists nothing" position
 * (src/composables/useErrorInbox.ts, src/composables/useReadinessScan.ts and the UC-MON-05
 * ruling they both cite) rests on TWO grounds: the cross-cutting cost of introducing a key
 * namespace and a failure path at all, and — in the error-inbox case — that what would be
 * written was derived from log text about school records, which cuts against REQ-UX-09. Only
 * the FIRST ground applies to a locale code. D19 ruled that a high-priority request for the
 * setting users most expect to stick outweighs it, and paid the first ground's cost here:
 * one key, one namespace, and the two failure paths below.
 *
 * ⚠ WHAT D19 DOES NOT SAY, and this file is not a precedent for. It is not a general licence
 * to persist. Anything that would write data DERIVED FROM RECORDS is still governed by the
 * original position, second ground included — that decision has not moved.
 */

/**
 * The stored locale, or `null` if there is none to read.
 *
 * Wrapped because reading can THROW, not merely return null: a browser told to block storage
 * for the origin (Safari's setting, Firefox's cookie blocking) raises on the ACCESS itself.
 * The same guard covers an environment with NO localStorage AT ALL, and that is not
 * hypothetical: under vitest the identifier resolves to Node's own experimental global, which
 * is `undefined` unless the process was started with `--localstorage-file` ("ExperimentalWarning:
 * localStorage is not available because --localstorage-file was not provided"), while jsdom's
 * is not exposed either. Measured by deleting this try/catch: every spec that reaches this
 * module then fails AT IMPORT with "no tests" — not only the two that test storage, but
 * tests/useApiFeedback.spec.ts and tests/DashboardView.spec.ts, which reach it through
 * src/composables/useApiFeedback.ts. tests/LanguageSwitcher.spec.ts installs a double for the
 * same reason.
 *
 * The string it hands back is untrusted CONTENT — a key from an older build, or one a user
 * hand-edited in devtools — which is what `initialLocale` below is for.
 */
function readStoredLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * The locale to start in: the stored one when this build actually has messages for it,
 * otherwise `DEFAULT_LOCALE`.
 *
 * VALIDATED rather than applied blindly. A stale or hand-edited value must not leave the UI
 * in a locale with no catalog: vue-i18n would resolve every key through `fallbackLocale` and
 * the switcher would have no autonym to label it with, i.e. a UI in no language anybody
 * chose. Falling back is the honest answer to a value we cannot honour.
 *
 * ⚠ Checked with `includes` over the key ARRAY, never `stored in messages`: `in` walks the
 * prototype chain, so `'constructor'` and `'toString'` would both pass it and then be handed
 * to vue-i18n as a locale. tests/LanguageSwitcher.spec.ts pins that case.
 */
function initialLocale(): string {
  const stored = readStoredLocale()
  return stored !== null && LOCALE_KEYS.includes(stored) ? stored : DEFAULT_LOCALE
}

/**
 * Record the chosen language (D19). Called from `select()` in
 * src/components/shell/language-switcher.ts, which is the single write path for the locale.
 *
 * Writing can throw — quota exhausted, or storage blocked for the origin — and a language
 * switch must not fail because the browser declined to remember it. So a failure here
 * degrades to exactly the behaviour that shipped before D19: the choice holds for the
 * session and the next load starts at `DEFAULT_LOCALE`. Silently, because there is nothing
 * the user could do about it and the switch they asked for did happen.
 */
export function storeLocale(locale: string): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // Deliberately swallowed — see above.
  }
}

/*
 * THE TRANSLATOR. vue-i18n is gone; what the app used of it is small enough to state here,
 * and every rule below is the vue-i18n 10 behaviour measured against the real library:
 *
 *   * lookup in the active locale, then in `en` (the old `fallbackLocale`); a key found in
 *     neither, or a path that lands on a NAMESPACE, is "missing": `missing` is told and the
 *     key itself is returned, which is what vue-i18n rendered;
 *   * `{name}` is replaced by the named param — `''` for null/undefined, pretty JSON for an
 *     array or plain object, `String()` otherwise (vue-i18n's `toDisplayString`);
 *   * `{'x'}` is the literal `x`. The catalogs use it for `@` (see `compileErrors`);
 *   * `te(key)` asks the ACTIVE locale only and never calls `missing` (utils/enumLabel.ts
 *     depends on both halves of that).
 *
 * Nothing else of the vue-i18n grammar is supported — no plurals, linked messages, list
 * placeholders or modifiers — and `compileErrors` reports any of it, so
 * src/app/i18n/i18nMessageSyntax.spec.ts keeps the catalogs inside this grammar.
 */

/** `{'literal'}` or `{name}`; anything else in braces is not this grammar. */
const PLACEHOLDER = /\{\s*'([^'\\]*)'\s*\}|\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g

/**
 * What this translator would mis-render in `message`, as readable complaints (empty when
 * the message is fine). A bare `@` is still reported although it would render literally:
 * the catalogs stay valid vue-i18n so the escape `{'@'}` keeps meaning the same thing.
 */
export function compileErrors(message: string): string[] {
  const rest = message.replace(PLACEHOLDER, '')
  const errors: string[] = []
  if (rest.includes('@')) errors.push(`unescaped '@' (vue-i18n link prefix) — write it as {'@'}`)
  if (rest.includes('|')) errors.push('plural-form pipe: plurals are not supported')
  if (/[{}]/.test(rest)) errors.push("brace outside a {name} or {'literal'} placeholder")
  return errors
}

function lookup(catalog: unknown, key: string): string | undefined {
  let node = catalog
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined
    node = (node as Record<string, unknown>)[segment]
  }
  return typeof node === 'string' ? node : undefined
}

function display(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value) || Object.prototype.toString.call(value) === '[object Object]') {
    return JSON.stringify(value, null, 2)
  }
  return String(value)
}

export const i18n: {
  /** The active locale. Reading it inside a template or `computed` re-renders on a switch. */
  readonly locale: WritableSignal<string>
  readonly availableLocales: readonly string[]
  /** Called for a key no catalog renders. The test setup installs a throwing guard. */
  missing?: (locale: string, key: string) => void
} = {
  locale: signal(initialLocale()),
  availableLocales: LOCALE_KEYS,
}

/** Translate `key` in the active locale (signal-tracked), falling back to `en`. */
export function t(key: string, params?: Record<string, unknown>): string {
  const locale = i18n.locale()
  const message = lookup(messages[locale], key) ?? lookup(messages['en'], key)
  if (message === undefined) {
    i18n.missing?.(locale, key)
    return key
  }
  return message.replace(PLACEHOLDER, (_, literal: string | undefined, name: string) =>
    literal !== undefined ? literal : display(params?.[name]),
  )
}

/** Does the ACTIVE locale have a message at `key`? Never calls `missing`. */
export function te(key: string): boolean {
  return lookup(messages[i18n.locale()], key) !== undefined
}

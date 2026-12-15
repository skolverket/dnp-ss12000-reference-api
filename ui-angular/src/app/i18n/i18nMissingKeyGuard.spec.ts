import { describe, it, expect } from 'vitest'
import { i18n, t, te } from '@/i18n'
import { hasCatalogKey, reportMissingKey } from '../../testing/mountWithI18n'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'

// UC-INF-45 — the guard on the guard.
//
// src/test-setup.ts installs `i18n.missing` = a handler (src/testing/mountWithI18n.ts) that THROWS for a
// key absent from BOTH catalogs, so any spec that renders such a key fails instead of
// quietly asserting on a dotted path. That handler is now load-bearing for every one of
// the other spec files, and a handler that has stopped firing looks exactly like a suite
// with nothing wrong: this file is what says which of the two it is.
//
// WHY THE HANDLER IS NEEDED AT ALL. tests/i18nKeyParity.spec.ts compares the two catalogs
// against EACH OTHER, so a key missing from both is symmetric and passes parity — the
// residual UC-INF-39's author predicted and said parity could not catch. That is the exact
// hole `duties.dutyRole.Teacher` fell through into the built jar's <h1>.

describe('hasCatalogKey (the dotted walk the guard decides on)', () => {
  it('finds a string leaf', () => {
    expect(hasCatalogKey(svSE, 'duties.dutyRole.Lärare')).toBe(true)
    expect(hasCatalogKey(en, 'duties.detail.edit')).toBe(true)
  })

  it('rejects an absent leaf, at any depth', () => {
    expect(hasCatalogKey(svSE, 'duties.dutyRole.Teacher')).toBe(false)
    expect(hasCatalogKey(svSE, 'duties.notANamespace.atAll')).toBe(false)
    expect(hasCatalogKey(svSE, 'notATopLevelKey')).toBe(false)
  })

  // A namespace is not a renderable message: `t('duties.dutyRole')` yields no text. If
  // this returned true, the guard would wave through a truncated key.
  it('rejects a path that lands on a namespace rather than a message', () => {
    expect(hasCatalogKey(svSE, 'duties.dutyRole')).toBe(false)
    expect(hasCatalogKey(svSE, 'duties')).toBe(false)
  })

  it('rejects a path that walks THROUGH a string leaf', () => {
    expect(hasCatalogKey(svSE, 'duties.detail.edit.nope')).toBe(false)
  })
})

describe('reportMissingKey (UC-INF-45)', () => {
  // The precondition for everything below: a key that really is in neither catalog. If a
  // future catalog edit adds it, this fails first and names the reason instead of leaving
  // the throw assertions to pass for the wrong reason.
  it('is asserted against a key that is genuinely in neither catalog', () => {
    expect(hasCatalogKey(svSE, 'duties.dutyRole.Teacher')).toBe(false)
    expect(hasCatalogKey(en, 'duties.dutyRole.Teacher')).toBe(false)
  })

  it('throws for a key no catalog has, and names it', () => {
    expect(() => reportMissingKey('sv', 'duties.dutyRole.Teacher')).toThrow(
      /duties\.dutyRole\.Teacher/,
    )
  })

  // ⚠ THE MEASURED BEHAVIOUR THIS HANDLER EXISTS TO SURVIVE. vue-i18n calls `missing` for
  // every locale in the fallback chain that lacks the key — including for a key that then
  // resolves through the fallback: with `locale: 'sv-SE'` and `fallbackLocale: 'en'`, a
  // key present only in `en` calls back with locale `'sv'` (the implicit region-strip hop)
  // and is then translated successfully. A bare `throw` would therefore be spuriously
  // fatal for the very fallback src/i18n/index.ts is configured around. Consulting the
  // catalogs makes the decision independent of the chain, in BOTH directions.
  it('does not throw for a key either catalog has, whatever locale it is asked for', () => {
    expect(reportMissingKey('sv', 'duties.detail.edit')).toBeUndefined()
    expect(reportMissingKey('en', 'duties.detail.edit')).toBeUndefined()
    expect(reportMissingKey('sv-SE', 'duties.detail.edit')).toBeUndefined()
  })

  // Returning undefined rather than a string is what lets the fallback chain continue —
  // a returned string would be used as the translation and stop it.
  it('returns undefined so the fallback chain proceeds untouched', () => {
    expect(reportMissingKey('sv', 'duties.dutyRole.Lärare')).toBeUndefined()
  })
})

// The title is the Vue one (D12). vue-i18n's per-instance `createTestI18n()` is gone: the
// translator is module-level and src/test-setup.ts installs the guard on it for every spec,
// so these three now assert that installation instead.
describe('createTestI18n installs the guard (UC-INF-45)', () => {
  it('throws from t() for a key absent from both catalogs', () => {
    expect(i18n.missing).toBe(reportMissingKey)
    expect(() => t('duties.dutyRole.Teacher')).toThrow(/duties\.dutyRole\.Teacher/)
    expect(() => t('a.key.nobody.declared')).toThrow(/a\.key\.nobody\.declared/)
  })

  it('still translates every key the catalogs do declare', () => {
    expect(t('duties.dutyRole.Lärare')).toBe('Lärare')
    expect(t('duties.detail.edit')).toBe('Redigera')
  })

  // `te()` is the seam utils/enumLabel.ts probes with, precisely because it does NOT
  // invoke `missing` — that is what lets a deliberate wire-value fallback coexist with a
  // handler that throws. If the translator ever routes `te()` through `missing`, every
  // Category A fallback starts throwing in tests, and this is the test that says why.
  it('does not fire the guard for te(), including for an unknown key', () => {
    expect(() => te('duties.dutyRole.Teacher')).not.toThrow()
    expect(te('duties.dutyRole.Teacher')).toBe(false)
    expect(te('duties.dutyRole.Lärare')).toBe(true)
  })
})

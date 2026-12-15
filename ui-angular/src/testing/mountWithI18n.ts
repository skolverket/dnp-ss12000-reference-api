// Shared test helper: mount a component with the real i18n catalogs in force
// (follow-up noted in documentation/implemented-use-cases.md, UC-INF-01).
//
// The translator (src/app/i18n/index.ts) is module-level, so "with i18n" needs no provider:
// src/test-setup.ts installs the missing-key guard below and resets the locale to sv-SE
// before every test. What remains is TestBed boilerplate and `settle`.
import { type EnvironmentProviders, type Provider, type Type } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { vi } from 'vitest'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'

/**
 * Does `path` name a string leaf in this catalog? The same dotted walk
 * i18nKeyParity.spec.ts does, kept deliberately dumb: arrays and `null` are
 * `typeof 'object'` and must not be descended into, and only a STRING counts as a
 * message (landing on a namespace means the key is not renderable either).
 *
 * Exported so the guard below is testable without mounting anything
 * (src/app/i18n/i18nMissingKeyGuard.spec.ts).
 */
export function hasCatalogKey(catalog: unknown, path: string): boolean {
  let node: unknown = catalog
  for (const segment of path.split('.')) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return false
    node = (node as Record<string, unknown>)[segment]
  }
  return typeof node === 'string'
}

/**
 * UC-INF-45 — the general guard: a key absent from BOTH catalogs makes the spec that
 * rendered it FAIL. src/test-setup.ts installs this as `i18n.missing` for every spec, the
 * single choke point mountWithI18n used to be.
 *
 * WHY IT IS NEEDED AT ALL. src/app/i18n/index.ts falls back from the active locale to `en`
 * and then renders the KEY ITSELF — which is how the duty detail page came to show the
 * literal string `duties.dutyRole.Teacher` as its <h1>. i18nKeyParity.spec.ts cannot see
 * that case BY CONSTRUCTION: a key absent from both catalogs is symmetric, so it passes
 * parity. This handler watches what the specs actually ASK FOR.
 *
 * It consults the catalogs itself instead of trusting the caller, so it stays correct
 * whatever lookup chain the translator uses (vue-i18n called its `missing` once per locale
 * hop, including for keys the fallback then found): throw only when NOBODY has the key.
 * Returning `undefined` for a key one catalog does have keeps it a no-op there.
 *
 * ⚠ This is why utils/enumLabel.ts probes with `te()` and never with `t()`: `te()` never
 * calls `missing`, so a deliberate, tested fallback for an unbounded WIRE value stays
 * possible while an undeclared key still fails the suite.
 */
export function reportMissingKey(locale: string, key: string): undefined {
  if (hasCatalogKey(svSE, key) || hasCatalogKey(en, key)) return undefined
  throw new Error(
    `i18n key not in sv-SE or en: '${key}' (requested for locale '${locale}'). ` +
      't() would render this dotted path verbatim in the UI (UC-INF-45). ' +
      'If the value came off the WIRE, label it through utils/enumLabel.ts instead of ' +
      'adding it to the catalogs — the schemas put no enum on those fields, so the ' +
      'value space cannot be enumerated.',
  )
}

/**
 * `flushPromises()` + a render: lets every already-queued promise chain (a stubbed API call
 * and the awaits after it) run, then waits for Angular to render the result.
 *
 * Zoneless `whenStable()` alone does not know about plain promises, hence the macrotask hop
 * first. Under `vi.useFakeTimers()` the hop is `advanceTimersByTimeAsync(0)` (a real
 * `setTimeout` would never fire), and the render is a synchronous `detectChanges()`:
 * `whenStable()` waits for Angular's scheduler, whose timer is faked too, and hangs whenever
 * that timer was queued after the hop (measured in the WS0 spike).
 */
export async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(0)
    fixture.detectChanges()
    return
  }
  await new Promise((resolve) => setTimeout(resolve))
  await fixture.whenStable()
}

/**
 * `settle` for while a navigation is deliberately HELD (a leave guard's dialog is open): the
 * router keeps a pending task for it, so `whenStable()` would wait until the test times out.
 */
export async function flush(fixture: ComponentFixture<unknown>): Promise<void> {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
  else await new Promise((resolve) => setTimeout(resolve))
  fixture.detectChanges()
}

export interface MountOptions {
  /** Component inputs by name, set with `componentRef.setInput` before the first render. */
  inputs?: Record<string, unknown>
  providers?: (Provider | EnvironmentProviders)[]
}

/** Create `component` in TestBed, set its inputs, and `settle` the first render. */
export async function mountWithI18n<T>(
  component: Type<T>,
  options: MountOptions = {},
): Promise<ComponentFixture<T>> {
  TestBed.configureTestingModule({ providers: options.providers ?? [] })
  const fixture = TestBed.createComponent(component)
  for (const [name, value] of Object.entries(options.inputs ?? {})) {
    fixture.componentRef.setInput(name, value)
  }
  await settle(fixture)
  return fixture
}

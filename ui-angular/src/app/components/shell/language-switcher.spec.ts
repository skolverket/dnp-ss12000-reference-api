import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router } from '@angular/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogEntry } from '@/api'
import { navItems } from '@/app.routes'
import { RelatedLogsPanel } from '@/components/related-logs-panel'
import { SelectField } from '@/components/kit/select-field'
import { i18n as appI18n, LOCALE_STORAGE_KEY } from '@/i18n'
import en from '@/i18n/locales/en'
import svSE from '@/i18n/locales/sv-SE'
import tlh from '@/i18n/locales/tlh'
import { formatDateTime } from '@/utils/format'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { AppShell } from './app-shell'
import { LanguageSwitcher } from './language-switcher'

// The UI language switcher: language-switcher.ts, mounted by app-shell.ts.
//
// The cheap version of every test below is an assertion that the locale signal changed
// value, and that proves nothing a user can see. So the switching tests assert RENDERED
// TEXT in one language before and the other language after, on the real shell with the real
// catalogs. jsdom applies no CSS and loads no index.html: nothing here says the control is
// VISIBLE, and `document.documentElement.lang` starts at jsdom's empty default.

const ISO = '2024-03-05T14:07:00Z'

/** The ONE date format every locale renders (`YYYY-MM-DD HH:mm`, in the runner's timezone). */
const ISO_DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/

const fetchMock = vi.fn()

@Component({ template: '' })
class Placeholder {}

/**
 * An in-memory localStorage double for every test in this file: the stored-choice path
 * (D19) must be observable, and the two failure-path tests need storage that throws the way
 * a blocked origin or an exhausted quota does.
 */
function storageDouble(failOn: 'read' | 'write' | null = null) {
  const store = new Map<string, string>()
  return {
    store,
    getItem(key: string): string | null {
      if (failOn === 'read') throw new Error('SecurityError: storage blocked for this origin')
      return store.has(key) ? (store.get(key) as string) : null
    },
    setItem(key: string, value: string): void {
      if (failOn === 'write') throw new Error('QuotaExceededError')
      store.set(key, String(value))
    },
    clear(): void {
      store.clear()
    },
  }
}

let storage = storageDouble()

/** Swap in a double that fails, for the two degradation tests. */
function installStorage(failOn: 'read' | 'write' | null = null) {
  storage = storageDouble(failOn)
  vi.stubGlobal('localStorage', storage)
}

/** Every fixture mounted here, released afterwards (the shell's badge owns a poll). */
const mounted: ComponentFixture<unknown>[] = []

beforeEach(() => {
  fetchMock.mockReset()
  // The error badge's poll fires on mount; a rejected fetch is the state useErrorInbox
  // already handles quietly, and it keeps the run off the network.
  fetchMock.mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetchMock)
  installStorage()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.destroy()
  // The switcher writes a real attribute on the shared jsdom document; put it back.
  document.documentElement.removeAttribute('lang')
  document.body.innerHTML = ''
})

/** Every route renders a placeholder, INCLUDING '/': nothing here asserts on a view. */
const routes = [
  { path: '', pathMatch: 'full' as const, component: Placeholder },
  ...navItems
    .filter((item) => item.to !== '/')
    .map((item) => ({
      path: item.to.slice(1),
      component: Placeholder,
      data: { breadcrumb: item.labelKey },
    })),
]

async function mountShell() {
  TestBed.configureTestingModule({ providers: [provideRouter(routes)] })
  const fixture = TestBed.createComponent(AppShell)
  mounted.push(fixture)
  await TestBed.inject(Router).navigateByUrl('/')
  await settle(fixture)
  return fixture
}

/** TestBed attaches every fixture to <body>, so there is no detached variant to choose. */
async function mountSwitcher() {
  const fixture = TestBed.createComponent(LanguageSwitcher)
  mounted.push(fixture)
  await settle(fixture)
  return fixture
}

const el = (fixture: ComponentFixture<unknown>) => fixture.nativeElement as HTMLElement
const text = (node: Element | null) => node?.textContent?.trim() ?? ''

/** The desktop sidebar's nav labels, in order. */
function navLabels(fixture: ComponentFixture<unknown>): string[] {
  return [...el(fixture).querySelectorAll('.shell__aside .sidebar__link')].map(text)
}

function selectOf(fixture: ComponentFixture<unknown>): SelectField {
  // By its id, not "the first SelectField": the side menu carries a select of its own (the
  // Skolverket environment), and on the mounted shell that one comes first.
  return fixture.debugElement.query(By.css('[data-testid="language-select"]')).componentInstance
}

function optionsOf(fixture: ComponentFixture<unknown>) {
  return selectOf(fixture).options()
}

/**
 * Choose a language. Sets SelectField's `value` model the way choosing an option does, so
 * its `valueChange` reaches the component's own `select()` handler rather than writing the
 * locale signal behind its back.
 */
async function choose(fixture: ComponentFixture<unknown>, code: string) {
  selectOf(fixture).value.set(code)
  await settle(fixture)
}

/** Open the dropdown from the keyboard: ArrowDown is a real user path to the open state. */
async function openDropdown(fixture: ComponentFixture<unknown>) {
  const trigger = document.querySelector('.language-switcher .select-field__trigger')
  expect(trigger, 'the switcher trigger should be in the document').not.toBeNull()
  trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  await settle(fixture)
}

describe('LanguageSwitcher — switching actually re-renders the UI', () => {
  it('renders the shell in English once English is chosen, and in Swedish again', async () => {
    const fixture = await mountShell()
    const root = el(fixture)

    // Real rendered Swedish FIRST, so the assertion after the switch cannot be a false green.
    expect(navLabels(fixture)).toHaveLength(7)
    expect(navLabels(fixture)[0]).toBe('Översikt')
    expect(text(root.querySelector('.shell__skip-link'))).toBe('Hoppa till innehåll')
    expect(root.querySelector('.sidebar')?.getAttribute('aria-label')).toBe('Huvudnavigering')

    await choose(fixture, 'en')

    expect(navLabels(fixture)).toHaveLength(7)
    expect(navLabels(fixture)[0]).toBe('Overview')
    expect(text(root.querySelector('.shell__skip-link'))).toBe('Skip to content')
    // The landmark's accessible name is translated too, not just the visible labels.
    expect(root.querySelector('.sidebar')?.getAttribute('aria-label')).toBe('Primary navigation')

    // Back again: the switch is not one-way.
    await choose(fixture, 'sv-SE')
    expect(text(root.querySelector('.shell__skip-link'))).toBe('Hoppa till innehåll')
    expect(navLabels(fixture)[0]).toBe('Översikt')
  })

  it('shows the chosen language as the control’s own value', async () => {
    const fixture = await mountSwitcher()
    expect(selectOf(fixture).value()).toBe('sv-SE')

    await choose(fixture, 'en')

    expect(selectOf(fixture).value()).toBe('en')
  })
})

describe('LanguageSwitcher — <html lang> follows the switch', () => {
  /*
   * A screen reader picks voice and pronunciation from `<html lang>`. The value asserted is
   * the locale KEY (`sv-SE`, not `sv`), the spelling index.html ships too.
   */
  it('writes the selected locale key onto the document element', async () => {
    const fixture = await mountShell()
    expect(document.documentElement.lang).toBe('sv-SE')

    await choose(fixture, 'en')
    expect(document.documentElement.lang).toBe('en')

    await choose(fixture, 'sv-SE')
    expect(document.documentElement.lang).toBe('sv-SE')
  })
})

describe('LanguageSwitcher — <html lang> follows the LOCALE, not this control', () => {
  /* These move the locale WITHOUT going through `select()` and require the attribute to follow. */
  it('follows a locale change made by a path that is not select()', async () => {
    const fixture = await mountSwitcher()
    expect(document.documentElement.lang).toBe('sv-SE')

    // Not select(), not the control, not any DOM event: the signal itself.
    appI18n.locale.set('en')
    await settle(fixture)

    expect(document.documentElement.lang).toBe('en')
  })

  it('is already correct at mount, for a locale index.html could not have named', async () => {
    // The restored-locale case, in the state a real document is in before Angular renders.
    expect(document.documentElement.lang).toBe('')
    appI18n.locale.set('en')

    await mountSwitcher()

    // No interaction: the first render alone set it.
    expect(document.documentElement.lang).toBe('en')
  })
})

describe('LanguageSwitcher — the options are DERIVED, not listed', () => {
  it('offers one option per locale the app’s i18n instance holds, except Klingon', async () => {
    const fixture = await mountSwitcher()
    // Order is vue-i18n's `availableLocales` order: the locale keys, sorted. `tlh` has a
    // catalog but is deliberately not offered.
    expect(appI18n.availableLocales).toContain('tlh')
    expect(optionsOf(fixture)).toEqual([
      { value: 'en', label: 'English' },
      { value: 'sv-SE', label: 'Svenska' },
    ])
  })

  /*
   * The mutation guard for "switch between ALL available languages": a hardcoded
   * `['sv-SE', 'en']` passes every other test here and fails only this one. Re-expressed:
   * the translator is a module singleton rather than a per-mount vue-i18n instance, so the
   * third locale is injected into that singleton (its locale list and an autonym in each
   * catalog it already holds) and removed again afterwards.
   */
  it('picks up a THIRD locale from the i18n instance with no change to the component', async () => {
    const translator = appI18n as { availableLocales: readonly string[] }
    const names = [svSE.language.name, en.language.name] as Record<string, string>[]
    const locales = translator.availableLocales
    translator.availableLocales = [...locales, 'de']
    for (const name of names) name['de'] = 'Deutsch'
    try {
      const fixture = await mountSwitcher()

      expect(optionsOf(fixture)).toEqual([
        { value: 'de', label: 'Deutsch' },
        { value: 'en', label: 'English' },
        { value: 'sv-SE', label: 'Svenska' },
      ])
    } finally {
      translator.availableLocales = locales
      for (const name of names) delete name['de']
    }
  })

  it('renders every language name into the open dropdown', async () => {
    const fixture = await mountSwitcher()
    await openDropdown(fixture)

    const items = [...document.querySelectorAll('.select-field__item')].map((item) =>
      item.textContent?.trim(),
    )
    expect(items).toEqual(['English', 'Svenska'])
  })
})

describe('LanguageSwitcher — autonyms', () => {
  /*
   * Each language is named in its OWN language, so these are the one namespace where the two
   * catalogs hold the SAME strings — asserted so "fixing" it fails instead of shipping.
   */
  it('holds the same language names in both catalogs, while the label itself is translated', () => {
    expect(svSE.language.name).toEqual({ 'sv-SE': 'Svenska', en: 'English', tlh: 'tlhIngan Hol' })
    expect(en.language.name).toEqual(svSE.language.name)
    expect(tlh.language.name).toEqual(svSE.language.name)

    // The control's accessible name is ordinary UI copy and is translated.
    expect(svSE.language.label).toBe('Språk')
    expect(en.language.label).toBe('Language')
  })

  /* A locale offered with no autonym is OUR bug: there is no runtime fallback to the code. */
  it('has an autonym in BOTH catalogs for every locale the app offers', () => {
    const locales = appI18n.availableLocales
    // Never sweep over nothing — and a switcher needs at least two languages to be a switch.
    expect(locales.length).toBeGreaterThan(1)

    const missing = locales.flatMap((code) =>
      [
        { locale: 'sv-SE', catalog: svSE },
        { locale: 'en', catalog: en },
        { locale: 'tlh', catalog: tlh },
      ]
        .filter(({ catalog }) => !hasCatalogKey(catalog, `language.name.${code}`))
        .map(({ locale }) => `${locale} — language.name.${code}`),
    )
    expect(missing).toEqual([])
  })
})

describe('LanguageSwitcher — placement in the shell', () => {
  it('renders exactly ONE switcher, outside every nav landmark and outside <main>', async () => {
    const root = el(await mountShell())

    expect(root.querySelectorAll('.language-switcher')).toHaveLength(1)
    // Not navigation: not inside the primary-nav landmark, nor the breadcrumb <nav>.
    expect(root.querySelectorAll('nav .language-switcher')).toHaveLength(0)
    expect(root.querySelectorAll('.sidebar .language-switcher')).toHaveLength(0)
    // Chrome, not the record on screen: out of the landmark the skip link targets.
    expect(root.querySelector('main')!.querySelector('.language-switcher')).toBeNull()
  })

  it('gives the control an accessible name and leaves it ENABLED', async () => {
    const root = el(await mountShell())
    const trigger = root.querySelector('.language-switcher .select-field__trigger')!

    expect(trigger.getAttribute('aria-label')).toBe('Språk')
    // UC-INF-34 removed a DISABLED, no-op placeholder control from this shell.
    expect(trigger.getAttribute('disabled')).toBeNull()
  })

  /** D23 / UC-INF-74 phase 3 — `language-select`, singular ON THE MOUNTED SHELL. */
  it('names the trigger `language-select`, singular on the whole shell (D23 phase 3)', async () => {
    const root = el(await mountShell())

    // `testid()` throws on 0 and on 2+, so this IS the singularity assertion.
    const trigger = testid(root, 'language-select')

    // On the control: pressable, and the element that carries the accessible name.
    expect(trigger.tagName).toBe('BUTTON')
    expect(trigger.classList).toContain('select-field__trigger')
    expect(trigger.getAttribute('aria-label')).toBe('Språk')

    // And it is genuinely outside the duplicated column.
    expect(
      testid(root, 'sidebar').querySelectorAll('[data-testid="language-select"]'),
    ).toHaveLength(0)
  })
})

describe('LanguageSwitcher — the choice is remembered across loads (D19)', () => {
  it('stores the chosen locale key under the app-namespaced key', async () => {
    const fixture = await mountSwitcher()
    // Nothing is written before a deliberate choice: the default is not a preference.
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()

    await choose(fixture, 'en')

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(LOCALE_STORAGE_KEY).toBe('provisioning-reference-ui.locale')
  })

  it('stores ONLY the locale key, and only under that one key', async () => {
    const fixture = await mountSwitcher()
    await choose(fixture, 'en')

    expect([...storage.store.keys()]).toEqual([LOCALE_STORAGE_KEY])
    expect([...storage.store.values()]).toEqual(['en'])
  })

  it('still switches the UI when writing to storage throws, without rethrowing', async () => {
    installStorage('write')
    const fixture = await mountSwitcher()

    // An uncaught throw would surface here, since `select()` runs inside this emit.
    await choose(fixture, 'en')

    expect(selectOf(fixture).value()).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })
})

/**
 * The locale src/app/i18n/index.ts resolves at IMPORT time — the boot half of D19. Exercised
 * by really re-importing the module: `vi.resetModules()` drops the cached module so the next
 * `import()` re-runs it against whatever storage now holds.
 */
async function bootLocale(): Promise<string> {
  vi.resetModules()
  const fresh = await import('@/i18n')
  return fresh.i18n.locale()
}

describe('the stored locale on boot (D19)', () => {
  it('restores a stored locale this build has messages for', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en')
    expect(await bootLocale()).toBe('en')
  })

  it('starts at the default when nothing is stored', async () => {
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()
    expect(await bootLocale()).toBe('sv-SE')
  })

  it('accepts every locale the switcher offers, so the two sets cannot drift', async () => {
    const offered = appI18n.availableLocales
    expect(offered.length).toBeGreaterThan(1)
    for (const code of offered) {
      localStorage.setItem(LOCALE_STORAGE_KEY, code)
      expect(await bootLocale(), code).toBe(code)
    }
  })

  it('falls back for a stored locale this build has no messages for', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'de')
    expect(await bootLocale()).toBe('sv-SE')
  })

  it('falls back for a prototype-chain name, so the check is not `in`', async () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      localStorage.setItem(LOCALE_STORAGE_KEY, name)
      expect(await bootLocale(), name).toBe('sv-SE')
    }
  })

  it('starts at the default when READING storage throws', async () => {
    installStorage('read')
    expect(await bootLocale()).toBe('sv-SE')
  })
})

/*
 * DATES deliberately do NOT follow the locale: the project rule is `YYYY-MM-DD`, so
 * `formatDateTime` takes no locale and renders the same text under every one.
 */
describe('rendered dates do NOT follow the locale', () => {
  it('formats every instant as YYYY-MM-DD HH:mm', () => {
    expect(formatDateTime(ISO)).toMatch(ISO_DATE)
  })

  /** The composed half: a REAL component that renders a timestamp, with the locale moved under it. */
  it('keeps an already-rendered timestamp in ISO form after a locale switch', async () => {
    const entry: LogEntry = {
      message: 'Provisionering klar',
      severityLevel: 'Info',
      resourceType: 'Organisation',
      resourceId: 'org-1',
      timeOfOccurance: ISO,
    }
    // The `/log` envelope, verbatim: the array property is `logs`, not `data`.
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ logs: [entry], pageToken: null })),
    } as unknown as Response)

    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'monitoring', component: Placeholder }])],
    })
    await TestBed.inject(Router).navigateByUrl('/monitoring')
    const fixture = TestBed.createComponent(RelatedLogsPanel)
    fixture.componentRef.setInput('resourceType', 'Organisation')
    fixture.componentRef.setInput('resourceId', 'org-1')
    mounted.push(fixture)
    await settle(fixture)

    const before = text(el(fixture).querySelector('.related-logs__time'))
    expect(before).toMatch(ISO_DATE)

    appI18n.locale.set('en')
    await settle(fixture)

    expect(text(el(fixture).querySelector('.related-logs__time'))).toBe(before)
  })
})

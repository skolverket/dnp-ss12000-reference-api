import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, Router } from '@angular/router'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navItems } from '@/app.routes'
import { THEME_PREFERENCES, THEME_STORAGE_KEY } from '@/theme'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { AppShell } from './app-shell'
import { ThemeSwitcher } from './theme-switcher'

// The theme switcher: theme-switcher.ts, src/app/theme/index.ts, the pre-paint script in
// src/index.html, and the dark palette in src/styles/tokens.css.
//
// jsdom applies no CSS, so nothing here says the page LOOKS dark. What is pinned is the
// contract the CSS keys off — `<html data-theme>` — and the two places where the same fact is
// written twice and could drift: the storage key (TS and index.html) and the dark palette
// (tokens.css's media-query block and its forced block).

/** Specs run from ui-angular/ (05 §2), so the project files are read from there. */
const SRC_DIR = join(process.cwd(), 'src')
const html = document.documentElement

@Component({ template: '' })
class Placeholder {}

/** An in-memory localStorage double — see language-switcher.spec.ts for why one is used. */
function storageDouble(failOn: 'read' | 'write' | null = null) {
  const store = new Map<string, string>()
  return {
    store,
    getItem(key: string): string | null {
      if (failOn === 'read') throw new Error('SecurityError: storage blocked for this origin')
      return store.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (failOn === 'write') throw new Error('QuotaExceededError')
      store.set(key, String(value))
    },
  }
}

let storage = storageDouble()

function installStorage(failOn: 'read' | 'write' | null = null) {
  storage = storageDouble(failOn)
  vi.stubGlobal('localStorage', storage)
}

const mounted: ComponentFixture<unknown>[] = []

beforeEach(() => {
  // The shell's error badge polls on mount; keep it off the network (app-shell.spec.ts).
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  installStorage()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.destroy()
  // The attribute lives on the shared jsdom document; no later test may inherit a theme.
  html.removeAttribute('data-theme')
})

/** Several switchers may be mounted in one test, so TestBed is not reconfigured per mount. */
async function mountSwitcher() {
  const fixture = TestBed.createComponent(ThemeSwitcher)
  mounted.push(fixture)
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

async function mountShell() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(
        navItems.map((item) => ({
          path: item.to.slice(1),
          pathMatch: 'full',
          component: Placeholder,
        })),
      ),
    ],
  })
  const fixture = TestBed.createComponent(AppShell)
  mounted.push(fixture)
  await TestBed.inject(Router).navigateByUrl('/')
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

/** Check a radio the way a click does — `checked`, then `change` — so `select()` runs. */
async function choose(el: HTMLElement, value: string) {
  const radio = el.querySelector<HTMLInputElement>(`[data-testid="theme-${value}"]`)!
  radio.checked = true
  radio.dispatchEvent(new Event('change'))
  for (const fixture of mounted) await settle(fixture)
}

/** The value of the checked radio — and exactly one must be checked. */
function shown(el: HTMLElement) {
  const checked = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
    (input) => input.checked,
  )
  expect(checked).toHaveLength(1)
  return checked[0].value
}

describe('ThemeSwitcher — <html data-theme> follows the choice', () => {
  it('starts on `system`, which leaves the attribute OFF so the OS media query decides', async () => {
    const el = await mountSwitcher()
    expect(shown(el)).toBe('system')
    expect(html.hasAttribute('data-theme')).toBe(false)
  })

  it('forces dark and light, and removes the attribute again for `system`', async () => {
    const el = await mountSwitcher()

    await choose(el, 'dark')
    expect(html.dataset['theme']).toBe('dark')

    await choose(el, 'light')
    expect(html.dataset['theme']).toBe('light')

    // Not `data-theme="system"`: tokens.css has no rule for that, and resolving it to light or
    // dark here would stop the page tracking the OS while open.
    await choose(el, 'system')
    expect(html.hasAttribute('data-theme')).toBe(false)
    expect(shown(el)).toBe('system')
  })

  it('shows sun, system, moon — in that order, each named in the UI language', async () => {
    const el = await mountSwitcher()
    const options = [...el.querySelectorAll('.theme-switcher__option')].map((option) => ({
      value: option.querySelector('input')!.value,
      name: option.querySelector('input')!.getAttribute('aria-label'),
      // The visible hint for a pointer user: the icons alone do not say what they do.
      title: option.getAttribute('title'),
      icon: [...option.querySelector('svg')!.classList].find((c) => /^lucide-[a-z]+$/.test(c)),
    }))
    expect(options).toEqual([
      { value: 'light', name: 'Ljust tema', title: 'Ljust tema', icon: 'lucide-sun' },
      { value: 'system', name: 'Systemtema', title: 'Systemtema', icon: 'lucide-monitor' },
      { value: 'dark', name: 'Mörkt tema', title: 'Mörkt tema', icon: 'lucide-moon' },
    ])
  })

  it('is ONE native radio group, which is what gives one tab stop and arrow keys', async () => {
    // jsdom does not implement arrow-key movement between radios, so what is pinned is the
    // structure the browser keys that behaviour off: same-name radios in a named radiogroup.
    const el = await mountSwitcher()
    expect(el.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Tema')
    const radios = [...el.querySelectorAll('input')]
    expect(radios.map((radio) => radio.type)).toEqual(['radio', 'radio', 'radio'])
    expect(new Set(radios.map((radio) => radio.name)).size).toBe(1)
  })
})

describe('ThemeSwitcher — the choice is remembered', () => {
  it('writes nothing until a choice is made, then stores it under the namespaced key', async () => {
    const el = await mountSwitcher()
    expect(storage.store.size).toBe(0)

    await choose(el, 'dark')

    expect(THEME_STORAGE_KEY).toBe('provisioning-reference-ui.theme')
    expect([...storage.store.entries()]).toEqual([[THEME_STORAGE_KEY, 'dark']])
  })

  it('restores a stored choice at mount — both the control and the attribute', async () => {
    storage.setItem(THEME_STORAGE_KEY, 'dark')
    const el = await mountSwitcher()
    expect(shown(el)).toBe('dark')
    expect(html.dataset['theme']).toBe('dark')
  })

  it('falls back to `system` for an unknown or prototype-chain value', async () => {
    for (const stored of ['sepia', 'constructor', 'toString']) {
      storage.setItem(THEME_STORAGE_KEY, stored)
      const el = await mountSwitcher()
      expect(shown(el), stored).toBe('system')
      expect(html.hasAttribute('data-theme'), stored).toBe(false)
      mounted.pop()?.destroy()
    }
  })

  it('falls back to `system` when READING storage throws', async () => {
    installStorage('read')
    expect(shown(await mountSwitcher())).toBe('system')
  })

  it('still switches when WRITING storage throws, without rethrowing', async () => {
    installStorage('write')
    const el = await mountSwitcher()
    await choose(el, 'dark')
    expect(shown(el)).toBe('dark')
    expect(html.dataset['theme']).toBe('dark')
  })
})

describe('ThemeSwitcher — placement in the shell', () => {
  it('renders exactly one switcher, outside every nav landmark and outside <main>', async () => {
    const el = await mountShell()
    expect(el.querySelectorAll('.theme-switcher')).toHaveLength(1)
    expect(el.querySelectorAll('nav .theme-switcher')).toHaveLength(0)
    expect(el.querySelector('main')!.querySelector('.theme-switcher')).toBeNull()
  })

  it('gives the group and each option an id, each singular on the whole shell', async () => {
    const el = await mountShell()
    // `testid()` throws on 0 and on 2+, so these are the singularity assertions.
    expect(testid(el, 'theme-switcher').getAttribute('role')).toBe('radiogroup')
    for (const value of THEME_PREFERENCES) {
      // On the INPUT: the element a test checks, and the one carrying the accessible name.
      expect(testid(el, `theme-${value}`).tagName, value).toBe('INPUT')
    }
  })
})

/**
 * index.html's inline script, EXECUTED, not grepped: it is the pre-paint half of the feature
 * and holds its own copy of the storage key, so running it against `THEME_STORAGE_KEY` is
 * what proves the two copies agree.
 */
describe('index.html pre-paint script', () => {
  const doc = new DOMParser().parseFromString(
    readFileSync(join(SRC_DIR, 'index.html'), 'utf8'),
    'text/html',
  )
  const inline = [...doc.querySelectorAll('script:not([src])')].map((s) => s.textContent ?? '')

  function runPrePaint() {
    for (const source of inline) new Function(source)()
  }

  it('is present', () => {
    expect(inline).toHaveLength(1)
  })

  it('applies a stored light or dark choice', () => {
    for (const theme of ['light', 'dark']) {
      storage.setItem(THEME_STORAGE_KEY, theme)
      runPrePaint()
      expect(html.dataset['theme']).toBe(theme)
      html.removeAttribute('data-theme')
    }
  })

  it('leaves the attribute off for `system`, nothing stored, or junk', () => {
    runPrePaint()
    for (const stored of ['system', 'sepia']) {
      storage.setItem(THEME_STORAGE_KEY, stored)
      runPrePaint()
    }
    expect(html.hasAttribute('data-theme')).toBe(false)
  })

  it('does not throw when storage is blocked', () => {
    installStorage('read')
    expect(runPrePaint).not.toThrow()
    expect(html.hasAttribute('data-theme')).toBe(false)
  })

  it('accepts exactly the explicit preferences the switcher offers', () => {
    // The script hardcodes 'light' and 'dark'; this fails if THEME_PREFERENCES gains another.
    expect(THEME_PREFERENCES.filter((p) => p !== 'system')).toEqual(['light', 'dark'])
  })
})

/**
 * The dark palette is written twice in tokens.css — once under the OS media query, once for
 * the forced choice — because CSS cannot OR the two conditions. These keep that honest.
 */
describe('tokens.css dark palette', () => {
  const css = readFileSync(join(SRC_DIR, 'styles/tokens.css'), 'utf8')

  /** The declarations of the first rule whose selector is `selector`. Rules here hold no `{}`. */
  function declarations(selector: string): Map<string, string> {
    const open = css.indexOf(`${selector} {`)
    expect(open, `${selector} not found in tokens.css`).toBeGreaterThan(-1)
    const body = css.slice(open, css.indexOf('}', open))
    return new Map(
      [...body.matchAll(/(--[\w-]+|color-scheme):\s*([^;]+);/g)].map(([, name, value]) => [
        name,
        value.replace(/\s+/g, ' ').trim(),
      ]),
    )
  }

  const light = declarations(':root')
  const systemDark = declarations(":root:not([data-theme='light'])")
  const forcedDark = declarations(":root[data-theme='dark']")

  it('holds the same palette in the media-query block and the forced block', () => {
    expect(systemDark.size).toBeGreaterThan(0)
    expect([...forcedDark]).toEqual([...systemDark])
  })

  it('gives every literal colour in the light theme a dark value', () => {
    // Aliases written as var(--…) follow the ramp they point at, so only literals need one.
    // This is what fails when a new colour token is added to the light theme only.
    const literals = [...light]
      .filter(([, value]) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(value))
      .map(([name]) => name)
    expect(literals.length).toBeGreaterThan(20)
    expect(literals.filter((name) => !systemDark.has(name))).toEqual([])
    expect(systemDark.get('color-scheme')).toBe('dark')
  })
})

import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, Router, type Routes } from '@angular/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navItems } from '@/app.routes'
import { useToast } from '@/components/kit/useToast'
import { DashboardView } from '@/views/dashboard-view'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { AppShell } from './app-shell'

@Component({ template: '' })
class Placeholder {}

/** Mirror the real nav targets so every sidebar link has a match. */
const routes: Routes = [
  { path: '', pathMatch: 'full', component: DashboardView },
  ...navItems
    .filter((i) => i.to !== '/')
    .map((i) => ({
      path: i.to.slice(1),
      component: Placeholder,
      data: { breadcrumb: i.labelKey },
    })),
]

/**
 * Every shell mounted in a test, so it can be released afterwards: the sidebar's error badge
 * owns a polling interval (reference-counted in useErrorInbox), and a shell left mounted
 * would leave that timer running for the rest of the file.
 */
const mounted: ComponentFixture<AppShell>[] = []

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.destroy()
})

/**
 * The shell reads the API on its own (the error inbox polls `/log`, the dashboard's readiness
 * scan lists every entity type): answer all of it, empty, so it runs its working path.
 */
beforeEach(() => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const body = String(input).includes('/log') ? { logs: [] } : { data: [] }
    return new Response(JSON.stringify({ ...body, pageToken: null }))
  })
})

async function mountShell(path = '/') {
  TestBed.configureTestingModule({ providers: [provideRouter(routes)] })
  const fixture = TestBed.createComponent(AppShell)
  mounted.push(fixture)
  const router = TestBed.inject(Router)
  await router.navigateByUrl(path)
  await settle(fixture)
  return { fixture, el: fixture.nativeElement as HTMLElement, router }
}

const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? ''

describe('AppShell', () => {
  it('renders all 7 nav items with sv-SE labels and no Integration item', async () => {
    const { el } = await mountShell()
    // Scope to the persistent desktop sidebar (a second copy backs the mobile drawer).
    const links = [...el.querySelectorAll('.shell__aside .sidebar__link')]
    expect(links).toHaveLength(navItems.length)
    expect(links).toHaveLength(7)

    const labels = links.map(text)
    expect(labels).toEqual([
      'Översikt',
      'Skolenheter',
      'Personer',
      'Grupper',
      'Tjänstgöringar',
      'Aktiviteter',
      'Övervakning',
    ])
    expect(labels.join(' ')).not.toMatch(/Integration|Prenumeration|Subscription/i)
  })

  it('marks the active nav item with aria-current="page"', async () => {
    const { fixture, el, router } = await mountShell()
    await router.navigateByUrl('/persons')
    await settle(fixture)

    const current = el.querySelectorAll('[aria-current="page"]')
    expect(current.length).toBeGreaterThanOrEqual(1)
    // The active nav link (desktop sidebar) points at /persons.
    const activeNavLink = [...el.querySelectorAll('.shell__aside .sidebar__link')].find(
      (l) => l.getAttribute('aria-current') === 'page',
    )
    expect(activeNavLink?.getAttribute('href')).toBe('/persons')
  })

  it('exposes a skip link targeting the main landmark id', async () => {
    const { el } = await mountShell()
    const skip = el.querySelector('.shell__skip-link')
    expect(skip).not.toBeNull()
    expect(text(skip)).toBe('Hoppa till innehåll')
    const href = skip!.getAttribute('href') as string
    expect(href).toMatch(/^#/)
    const main = el.querySelector('main')!
    expect(main.getAttribute('id')).toBe(href.slice(1))
  })

  /**
   * UC-INF-34: the sidebar used to open with a disabled, no-op "Alla skolenheter" scope
   * switcher. Asserted on the rendered nav, matching ANY disabled element in either copy.
   */
  it('renders no disabled, no-op control in the nav column (UC-INF-34)', async () => {
    const { el } = await mountShell()
    // Both copies of the sidebar: the persistent desktop aside and the mobile drawer.
    expect(el.querySelectorAll('.sidebar')).not.toHaveLength(0)
    expect(el.querySelectorAll('.sidebar [disabled]')).toHaveLength(0)
    expect(el.querySelector('.sidebar__scope')).toBeNull()
    expect(el.textContent).not.toContain('Alla skolenheter')
  })
})

/**
 * Not in the Vue suite: the skip link's href resolves against `<base href="/ui/">` in the
 * app, so a plain fragment link would leave every route but the root. It moves focus to
 * <main> itself instead, from any route, without a navigation.
 */
describe('AppShell — skip link under a <base href>', () => {
  it('focuses <main> without navigating', async () => {
    const { fixture, el, router } = await mountShell('/persons')
    const navigate = vi.spyOn(router, 'navigateByUrl')

    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    testid(el, 'skip-to-content').dispatchEvent(click)
    await settle(fixture)

    expect(click.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(el.querySelector('main'))
    expect(el.querySelector('main')?.getAttribute('tabindex')).toBe('-1')
    expect(navigate).not.toHaveBeenCalled()
    expect(router.url).toBe('/persons')
  })
})

/**
 * Not in the Vue suite: Escape anywhere in the shell closes the mobile nav, except an Escape
 * meant for a dialog or popup. Vue teleported those to <body>, out of .shell; here they
 * render in place, so their Escape bubbles through the shell and is ignored there.
 */
describe('AppShell — Escape and the mobile nav', () => {
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })

  it('closes the drawer on Escape, but not on an Escape inside a dialog', async () => {
    const { fixture, el } = await mountShell()
    testid(el, 'toggle-nav').click()
    await settle(fixture)

    const dialog = el.querySelector('main')!.appendChild(document.createElement('dialog'))
    dialog.dispatchEvent(escape())
    await settle(fixture)
    expect(el.querySelector('.shell__scrim')).not.toBeNull()

    testid(el, 'toggle-nav').dispatchEvent(escape())
    await settle(fixture)
    expect(el.querySelector('.shell__scrim')).toBeNull()
  })
})

/**
 * Not in the Vue suite: the classes vue-router's RouterLink rendered, which CSS and external
 * selectors may key off. Exact path, query ignored; `/` is not active on other pages.
 */
describe('AppShell — vue-router active-link classes', () => {
  it('marks only the current item, with both classes and aria-current, ignoring the query', async () => {
    const { el } = await mountShell('/monitoring?tab=statistics')
    const active = (id: string) => {
      const link = testid(el, id)
      return [
        link.classList.contains('router-link-active'),
        link.classList.contains('router-link-exact-active'),
        link.getAttribute('aria-current'),
      ]
    }
    expect(active('sidebar-nav-monitoring')).toEqual([true, true, 'page'])
    expect(active('drawer-nav-monitoring')).toEqual([true, true, 'page'])
    expect(active('sidebar-nav-dashboard')).toEqual([false, false, null])
    expect(el.querySelectorAll('.sidebar__link.router-link-active')).toHaveLength(2)
  })
})

/**
 * ══ D23 / UC-INF-74 — THE DUPLICATED SIDEBAR, PINNED ═══════════════════════════════
 *
 * AppShell renders <app-sidebar> TWICE and both copies are in the DOM at every width, so
 * every id under that column is prefixed with WHICH copy rendered it. This block is the
 * part that FAILS when that rots: a strict `getByTestId` fails on multiple matches.
 */
describe('AppShell — nav data-testid (D23 / UC-INF-74)', () => {
  /** The two containers. Globally unique before this rename and untouched by it. */
  const SIDEBAR = 'sidebar'
  const NAV_DRAWER = 'nav-drawer'

  it('names both sidebar containers and the shell chrome, each exactly once', async () => {
    const { el } = await mountShell()

    expect(testid(el, SIDEBAR).tagName).toBe('ASIDE')
    expect(testid(el, NAV_DRAWER).tagName).toBe('ASIDE')

    // Shell chrome outside the duplicated column, so no scoping needed.
    const skip = testid(el, 'skip-to-content')
    expect(skip.getAttribute('href')).toBe(`#${el.querySelector('main')!.getAttribute('id')}`)
    expect(testid(el, 'toggle-nav').tagName).toBe('BUTTON')
  })

  /**
   * One destination, one id per layout, each singular in the WHOLE document. `testid()`
   * throws on 0 and on 2+. The bare form is asserted ABSENT as well.
   */
  it('resolves every nav id to exactly one element, on both layouts', async () => {
    const { el } = await mountShell()

    // Both copies really are rendered, so the uniqueness below is the earned kind.
    expect(el.querySelectorAll('.sidebar')).toHaveLength(2)

    for (const item of navItems) {
      const word = item.testid ?? item.name
      expect(testid(el, `sidebar-nav-${word}`).getAttribute('href')).toBe(item.to)
      expect(testid(el, `drawer-nav-${word}`).getAttribute('href')).toBe(item.to)
      expect(el.querySelectorAll(`[data-testid="nav-${word}"]`)).toHaveLength(0)
    }

    // The one nav id whose word is not its route name.
    expect(testid(el, 'sidebar-nav-school-units').getAttribute('href')).toBe('/organisations')
    expect(testid(el, 'drawer-nav-school-units').getAttribute('href')).toBe('/organisations')
    expect(el.querySelectorAll('[data-testid="sidebar-nav-organisations"]')).toHaveLength(0)

    // Seven per copy, no more.
    expect(testid(el, SIDEBAR).querySelectorAll('[data-testid^="sidebar-nav-"]')).toHaveLength(7)
    expect(testid(el, NAV_DRAWER).querySelectorAll('[data-testid^="drawer-nav-"]')).toHaveLength(7)
    expect(navItems.map((i) => i.name)).toEqual([
      'dashboard',
      'organisations',
      'persons',
      'groups',
      'duties',
      'activities',
      'monitoring',
    ])
  })

  /**
   * The mobile layout, end to end: the drawer's copy is reached by its own id after pressing
   * `toggle-nav`, and clicking it closes the drawer.
   */
  it('reaches the same destination through the drawer after toggle-nav', async () => {
    const { fixture, el } = await mountShell()

    testid(el, 'toggle-nav').click()
    await settle(fixture)
    expect(el.querySelector('.shell__scrim')).not.toBeNull()

    testid(el, 'drawer-nav-persons').click()
    await settle(fixture)

    // The drawer closed itself, which is what the scrim disappearing records.
    expect(el.querySelector('.shell__scrim')).toBeNull()
  })
})

/**
 * ══ THE PROPERTY, NOT THE LIST ═════════════════════════════════════════════════════
 *
 * No `data-testid` this shell renders may resolve to more than one element. The error badge
 * is made to RENDER (`/log` is stubbed with Error entries), since at zero its trigger is
 * absent and its duplication would go unmeasured. Mounted on a placeholder route: this is a
 * claim about the SHELL's own ids, not about any view's.
 */
describe('AppShell — no data-testid resolves to more than one element (D23)', () => {
  const fetchMock = vi.fn()

  /** A gateway 200 whose body is `/log`'s envelope — the wire key is `logs`, not `data`. */
  function serveErrors() {
    // TWO entries, so the inbox's per-row ids really do repeat inside one badge, and neither
    // carries a resource (the link branch is exercised in error-inbox-badge.spec.ts).
    const logs = [
      { message: 'Kunde inte mappa kurskod', severityLevel: 'Error' },
      { message: 'Okänd resurs', severityLevel: 'Error' },
    ]
    fetchMock.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        // A non-null `pageToken` so the inbox's scan-scope notice renders too.
        text: () => Promise.resolve(JSON.stringify({ logs, pageToken: 'CURSOR-2' })),
      } as unknown as Response),
    )
  }

  beforeEach(() => {
    fetchMock.mockReset()
    serveErrors()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    // Unmount BEFORE clearing, in one hook, so teardown order is not left to the runner.
    while (mounted.length > 0) mounted.pop()?.destroy()
    document.body.innerHTML = ''
  })

  /**
   * Every id this shell rendered, wherever it landed. Re-expressed: Vue counted two disjoint
   * trees (the detached mount and the <body> its teleports reached). Angular attaches the
   * fixture to <body> and renders dialogs in place, so <body> alone holds everything — and
   * that is asserted, so a count over the wrong tree cannot pass.
   */
  function renderedTestids(el: HTMLElement): string[] {
    expect(document.body.contains(el)).toBe(true)
    return testids(document.body)
  }

  /** Every id rendered more than once, with its count. `[]` IS the contract. */
  function duplicateTestids(ids: string[]): [string, number][] {
    const counts = new Map<string, number>()
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    return [...counts].filter(([, count]) => count > 1).sort()
  }

  /** The guard against a vacuous green: both nav copies and both badge triggers counted. */
  function expectTheWholeShellWasCounted(ids: string[]) {
    expect(ids).toContain('sidebar-nav-persons')
    expect(ids).toContain('drawer-nav-persons')
    expect(ids).toContain('sidebar-error-inbox-trigger')
    expect(ids).toContain('drawer-error-inbox-trigger')
    expect(ids.length).toBeGreaterThan(16)
  }

  it('renders every id exactly once, with the badge showing in both sidebar copies', async () => {
    const { fixture, el } = await mountShell('/persons')
    // The poll's first read is immediate; this is what renders the trigger at all.
    await settle(fixture)

    expect(el.querySelectorAll('.error-inbox__trigger')).toHaveLength(2)
    const ids = renderedTestids(el)
    expectTheWholeShellWasCounted(ids)
    expect(duplicateTestids(ids)).toEqual([])
  })

  /** The same property with BOTH inboxes open at the same time. */
  it('renders every id exactly once with both error inboxes open at the same time', async () => {
    const { fixture, el } = await mountShell('/persons')
    await settle(fixture)

    for (const instance of ['sidebar', 'drawer'] as const) {
      testid(el, `${instance}-error-inbox-trigger`).click()
      // The drawer is in a @defer block, so the first open loads it before it renders.
      await vi.waitFor(() => {
        fixture.detectChanges()
        expect(el.querySelector(`[data-testid="${instance}-error-inbox-drawer"]`)).not.toBeNull()
      })
    }

    const ids = renderedTestids(el)
    expectTheWholeShellWasCounted(ids)
    // Both inboxes are really there, each naming its own rows and controls.
    expect(ids).toContain('sidebar-error-inbox-drawer')
    expect(ids).toContain('drawer-error-inbox-drawer')
    expect(ids.filter((id) => id.endsWith('-error-inbox-view-all'))).toHaveLength(2)

    // The rows repeat PER ENTRY inside one inbox and have no business key, so they are
    // excluded here by NAME, stated rather than hidden, and counted instead.
    const perRow = (id: string) =>
      id.endsWith('-error-inbox-row') || id.endsWith('-error-inbox-record')
    expect(duplicateTestids(ids).filter(([id]) => !perRow(id))).toEqual([])
    expect(ids.filter((id) => id === 'sidebar-error-inbox-row')).toHaveLength(2)
    expect(ids.filter((id) => id === 'drawer-error-inbox-row')).toHaveLength(2)
  })
})

/**
 * UC-INF-23. These assert the COMPOSITION, not the component: the real shell, a real
 * router, the real useToast singleton, and an assertion on rendered DOM.
 */
describe('AppShell — toast layer (UC-INF-23)', () => {
  const MESSAGE = 'Kunde inte spara ändringen.'

  it('renders a toast pushed through the real useToast singleton, outside <main>', async () => {
    const { fixture, el } = await mountShell()
    // Guards the assertion below against a false green from unrelated shell copy.
    expect(el.textContent).not.toContain(MESSAGE)

    useToast().error(MESSAGE)
    await settle(fixture)

    expect(el.textContent).toContain(MESSAGE)
    // A toast is feedback, not page content: it stays out of the skip link's landmark.
    expect(el.querySelector('main')!.textContent).not.toContain(MESSAGE)
  })

  it('keeps the toast rendered across a route change', async () => {
    // One host on the shell, not one per view.
    const { fixture, el, router } = await mountShell()
    useToast().success(MESSAGE)
    await settle(fixture)
    expect(el.textContent).toContain(MESSAGE)

    await router.navigateByUrl('/persons')
    await settle(fixture)

    expect(el.textContent).toContain(MESSAGE)
    expect(el.querySelectorAll('.toast')).toHaveLength(1)
  })

  /** Asserted on the landmark's rendered aria-label, so the {hotkey} substitution is proven too. */
  it('labels the toast landmark in sv-SE with reka’s hotkey interpolated', async () => {
    const { el } = await mountShell()
    const region = el.querySelector('[role="region"]')!

    expect(region.getAttribute('aria-label')).toBe('Aviseringar (kortkommando F8)')
  })
})

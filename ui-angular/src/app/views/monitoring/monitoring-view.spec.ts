import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { Component } from '@angular/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navItems } from '@/app.routes'
import { AppShell } from '@/components/shell/app-shell'
import { DashboardView } from '@/views/dashboard-view'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { MonitoringView } from './monitoring-view'
import { text } from '../../../testing/helpers'

// The tab shell mounts a REAL list panel, which fetches. `fetch` is stubbed with an
// empty envelope for both endpoints — the panels' own behaviour is covered by
// log-list-view.spec / statistics-list-view.spec, and what is under test here is which
// panel the URL selects and what that costs the left nav.
const fetchMock = vi.fn()

// One body that satisfies both shapes at once: `logs` for /log and /statistics. Every
// array is empty, so each panel renders its own empty state.
function emptyEnvelope(): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ logs: [], pageToken: null })),
  } as unknown as Response
}

@Component({ template: '' })
class Placeholder {}

const routes: Routes = [{ path: 'monitoring', component: MonitoringView }]

/**
 * Every fixture created in a test, so it can be released afterwards: the AppShell's sidebar
 * carries UC-MON-05's error badge, whose `/log` poll would otherwise land in
 * `fetchMock.mock.calls` for a later test.
 */
const mounted: ComponentFixture<unknown>[] = []

async function mountShellView(initial = '/monitoring') {
  // A fresh testing module per mount, as Vue built a fresh router per mount: one harness
  // per module is Angular's rule, and the fallback case below needs a second, cold mount.
  TestBed.resetTestingModule()
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  const harness = await RouterTestingHarness.create(initial)
  mounted.push(harness.fixture)
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, harness, router: TestBed.inject(Router) }
}

/** The current `?tab=` value, as vue-router's `currentRoute.value.query.tab` read it. */
function queryTab(router: Router): string | undefined {
  return router.parseUrl(router.url).queryParams['tab']
}

function tabTriggers(root: Element) {
  return [...root.querySelectorAll<HTMLButtonElement>('.app-tabs__trigger')]
}

/**
 * Activate a tab through the real trigger (not by setting the model) — it exercises the
 * kit → valueChange → router path the URL depends on. Vue's reka trigger selected on
 * `mousedown`; the Angular kit selects on `click` (and on focus), so that is what fires.
 */
async function openTab(harness: RouterTestingHarness, index: number) {
  tabTriggers(harness.fixture.nativeElement)[index].click()
  await settle(harness.fixture)
}

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(() => Promise.resolve(emptyEnvelope()))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  // Before the globals are unstubbed, so any teardown that still touches fetch sees the mock.
  while (mounted.length > 0) mounted.pop()?.destroy()
})

describe('MonitoringView (UC-MON-02 tab shell)', () => {
  it('offers both monitoring views as tabs and opens the log list by default', async () => {
    const { root } = await mountShellView()

    // Exhaustive by design: a third entry appearing here means a tab was added without a
    // use case (UC-INF-33 withdrew 'Borttagna entiteter').
    expect(tabTriggers(root).map((t) => text(t).trim())).toEqual(['Loggar', 'Statistik'])
    // The default is unchanged from UC-MON-01: /monitoring still shows the logs.
    expect(root.querySelector('.log-list')).not.toBeNull()
    expect(root.querySelector('.statistics')).toBeNull()
    expect(text(root)).toContain('Provisioneringsloggar')
  })

  // data-testid (D23 / UC-INF-74 phase 4c): the id is on the `<button role="tab">` a test
  // CLICKS, and NOT on the layout container.
  it('puts each tab id on the clickable tab button, never on the strip container', async () => {
    const { root } = await mountShellView()

    // Exhaustive and ordered, so an unnamed tab or a renamed id is a failure here.
    expect(tabTriggers(root).map((trigger) => trigger.getAttribute('data-testid'))).toEqual([
      'tab-logs',
      'tab-statistics',
    ])

    // (a) The id resolves to exactly one element and that element is the button.
    const statisticsTab = testid(root, 'tab-statistics')
    expect(statisticsTab.tagName).toBe('BUTTON')
    expect(statisticsTab.getAttribute('role')).toBe('tab')

    // (b) Nothing leaked onto the container rendered for the whole tabs widget.
    expect(root.querySelector('.app-tabs')!.getAttribute('data-testid')).toBeNull()
    expect(root.querySelector('.app-tabs__list')!.getAttribute('data-testid')).toBeNull()
  })

  it('switches tab from the id alone — what a test author actually writes', async () => {
    const { root, harness, router } = await mountShellView()

    testid(root, 'tab-statistics').click()
    await settle(harness.fixture)

    expect(root.querySelector('.statistics')).not.toBeNull()
    // The id and the `?tab=` value are ONE literal in MonitoringView, so this is also
    // the assertion that they cannot drift apart.
    expect(queryTab(router)).toBe('statistics')

    testid(root, 'tab-logs').click()
    await settle(harness.fixture)
    expect(root.querySelector('.log-list')).not.toBeNull()
    expect(queryTab(router)).toBeUndefined()
  })

  it('opens the statistics panel from ?tab=statistics, so the tab is linkable', async () => {
    const { root } = await mountShellView('/monitoring?tab=statistics')

    expect(root.querySelector('.statistics')).not.toBeNull()
    expect(text(root)).toContain('Synkroniseringsstatistik')
    // The inactive panel is not rendered, so opening statistics does not also pay for a
    // /log page.
    expect(root.querySelector('.log-list')).toBeNull()
    expect(fetchMock).toHaveBeenCalled()
    for (const [url] of fetchMock.mock.calls) {
      expect(url as string).toContain('/statistics')
    }
  })

  it('writes the open tab to the URL, and falls back to the logs tab for an unknown value', async () => {
    const { root, harness, router } = await mountShellView()

    await openTab(harness, 1)

    // The URL carries the tab, so a reload or a shared link reopens the same view.
    expect(queryTab(router)).toBe('statistics')
    expect(root.querySelector('.statistics')).not.toBeNull()

    await openTab(harness, 0)
    expect(queryTab(router)).toBeUndefined()
    expect(root.querySelector('.log-list')).not.toBeNull()

    // A stale or hand-edited value degrades to the default rather than rendering nothing.
    const { root: unknown } = await mountShellView('/monitoring?tab=nonsense')
    expect(unknown.querySelector('.log-list')).not.toBeNull()
  })

  // The reason the tab is a QUERY param and not a child route: the nav item's exact-active
  // match ignores the query, so `aria-current` and the active style stay on Övervakning.
  // Mirrors app-shell.spec's harness (a placeholder per nav target).
  it('keeps the Övervakning nav item current on BOTH tabs', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: DashboardView },
          ...navItems
            .filter((item) => item.to !== '/')
            .map((item) => ({
              path: item.to.slice(1),
              component: Placeholder,
              data: { breadcrumb: item.labelKey },
            })),
        ]),
      ],
    })
    const fixture = TestBed.createComponent(AppShell)
    mounted.push(fixture)
    const router = TestBed.inject(Router)
    await router.navigateByUrl('/')
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement

    for (const path of ['/monitoring', '/monitoring?tab=statistics']) {
      await router.navigateByUrl(path)
      await settle(fixture)

      const active = [...root.querySelectorAll('.shell__aside .sidebar__link')].find(
        (link) => link.getAttribute('aria-current') === 'page',
      )
      expect(active?.getAttribute('href'), path).toBe('/monitoring')
      // The brand active style rides the same exact-active match.
      expect([...(active?.classList ?? [])], path).toContain('router-link-exact-active')
    }
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_BASE_HREF, LocationStrategy } from '@angular/common'
import { Component, type Type } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  type Route,
  Router,
  type Routes,
  TitleStrategy,
  withComponentInputBinding,
} from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navItems, routes as appRoutes } from '@/app.routes'
import { AppShell } from '@/components/shell/app-shell'
import { dynamicBreadcrumbLabel, useBreadcrumbLabel } from '@/composables'
import { PageTitle } from '@/page-title'
import { settle } from '../../testing/mountWithI18n'
import { KitView } from './kit-view'
import { NotFoundView } from './not-found-view'
import { text } from '../../testing/helpers'

// UC-INF-46 — an unknown URL must land on a screen, not on silence. Port of
// tests/NotFoundView.spec.ts.
//
// THE DEFECT, measured on the built jar at /ui/does-not-exist BEFORE the fix: `<main>`
// existed, `innerText.length === 0`, the nav rendered and the breadcrumb was absent.
// REQ-UX-06 asks every screen to define its error state; a blank landmark is not one.
//
// Angular routes have no NAME: every `name` assertion of the Vue spec is re-expressed as the
// routed COMPONENT, or as the matched route RECORD (D12) — the same fact.

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** The dynamic crumb a detail view publishes — the string that must NOT survive. */
const RECORD_NAME = 'Lindgrenskolan'

/** The <title> index.html ships. */
const DOCUMENT_TITLE = 'Skoladministration'

/**
 * The shell's sidebar carries UC-MON-05's error badge, which polls `/log` the moment it
 * mounts. Stubbing `fetch` keeps that off the network; nothing here asserts on it. Mounted
 * shells are released in `afterEach` for the same reason app-shell.spec.ts does it — the
 * poll owns a real interval.
 */
const fetchMock = vi.fn(async () => new Response(JSON.stringify({ logs: [], pageToken: null })))

const mounted: ComponentFixture<unknown>[] = []

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  document.title = DOCUMENT_TITLE
})

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.destroy()
  // The runtime crumb holder is MODULE-level singleton state
  // (composables/useBreadcrumbLabel.ts), so a leak here would travel to the next test.
  dynamicBreadcrumbLabel().set(null)
})

/**
 * A stand-in for OrganisationDetailView that publishes its record's name through the very
 * composable the real view uses. Needed because the stale-crumb case is only reachable by
 * NAVIGATING AWAY from a page that had a dynamic crumb.
 */
@Component({ template: '<h1>{{ name }}</h1>' })
class OrgDetailStub {
  protected readonly name = RECORD_NAME
  constructor() {
    useBreadcrumbLabel().set(RECORD_NAME)
  }
}

/** A stand-in for a crumb-less nav target: no fetches, so the shell tests stay about the shell. */
@Component({ template: '<p>lista</p>' })
class ListStub {}

/**
 * A route table mirroring the real one's SHAPE — the nav targets with their breadcrumb data,
 * one flat detail route with a dynamic crumb, and the catch-all — but with stub components,
 * so these tests exercise the shell rather than five list views' fetches. The catch-all's
 * real registration is asserted against the REAL route table further down.
 */
const shellRoutes: Routes = [
  { path: '', pathMatch: 'full', component: ListStub },
  ...navItems
    .filter((item) => item.to !== '/')
    .map((item) => ({
      path: item.to.slice(1),
      component: ListStub,
      data: { breadcrumb: item.labelKey },
    })),
  {
    path: 'organisations/:id',
    component: OrgDetailStub,
    data: {
      breadcrumb: 'nav.organisations',
      breadcrumbParent: '/organisations',
      dynamicBreadcrumb: true,
    },
  },
  { path: '**', component: NotFoundView },
]

async function mountShell(startAt: string, withPageTitle = false) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(shellRoutes),
      ...(withPageTitle ? [{ provide: TitleStrategy, useClass: PageTitle }] : []),
    ],
  })
  const fixture = TestBed.createComponent(AppShell)
  mounted.push(fixture)
  const router = TestBed.inject(Router)
  await router.navigateByUrl(startAt)
  await settle(fixture)
  const wrapper = fixture.nativeElement as HTMLElement
  /** vue-router `push` + a render. */
  const push = async (url: string) => {
    await router.navigateByUrl(url)
    await settle(fixture)
  }
  return { wrapper, router, push, fixture }
}

const trimmed = (el: Element | null) => text(el).trim()

/** The snapshots below the root that a route record produced; the last one is the leaf. */
function leaf(router: Router): ActivatedRouteSnapshot {
  let node = router.routerState.snapshot.root
  while (node.firstChild) node = node.firstChild
  return node
}

// ---------------------------------------------------------------------------
// The route record, asserted against the REAL route table
// ---------------------------------------------------------------------------

/** Navigate the real route table (lazy views included) with every request answered empty. */
async function realRouter(): Promise<{
  resolve: (url: string) => Promise<ActivatedRouteSnapshot>
}> {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [], pageToken: null })))
  TestBed.configureTestingModule({
    providers: [provideRouter(appRoutes, withComponentInputBinding())],
  })
  const harness = await RouterTestingHarness.create()
  mounted.push(harness.fixture)
  return {
    resolve: async (url) => {
      await harness.navigateByUrl(url)
      return leaf(TestBed.inject(Router))
    },
  }
}

describe('router — the app-level catch-all (UC-INF-46)', () => {
  it('resolves an unknown path to the not-found route, keeping the URL that failed', async () => {
    // Precondition: the path really is unclaimed.
    expect(appRoutes.some((record) => record.path === 'does-not-exist')).toBe(false)

    const { resolve } = await realRouter()
    const resolved = await resolve('/does-not-exist')
    expect(resolved.component).toBe(NotFoundView)
    // A MATCH, not a redirect to some /not-found page: the address bar and the screen keep
    // agreeing, so the user can still see, copy or fix the URL they actually asked for.
    expect(TestBed.inject(Router).url).toBe('/does-not-exist')
  })

  it('matches a DEEP unknown path, not just one unknown segment', async () => {
    const { resolve } = await realRouter()
    // Precondition: the nearest REAL route still wins.
    const edit = await resolve('/organisations/abc-123/edit')
    expect(edit.routeConfig?.path).toBe('organisations/:id/edit')

    // A single-segment wildcard would leave every deeper typo unmatched — i.e. blank
    // again, the exact defect, but harder to notice.
    expect((await resolve('/organisations/abc-123/edit/extra')).component).toBe(NotFoundView)
    expect((await resolve('/a/b/c/d/e')).component).toBe(NotFoundView)
  })

  it('declares no route meta, so it claims neither a breadcrumb nor a title', async () => {
    // The decision, not an omission — see the comment on the record in app.routes.ts.
    const { resolve } = await realRouter()
    const resolved = await resolve('/does-not-exist')
    expect(resolved.data).toEqual({})
    expect(resolved.routeConfig?.data).toBeUndefined()
  })

  it('shadows none of the real routes', async () => {
    // Angular matches in DECLARATION order on `path` + `pathMatch` alone (no route here has a
    // `canMatch`), so the real table's paths, in their real order, decide every match. The
    // components are swapped for a stub: this sweep is about the matcher, not about
    // rendering 25 views.
    @Component({ template: '' })
    class Stub {}
    // The router standardizes (copies) its configs, so each record is tagged with its index.
    const mirror: Route[] = appRoutes.map((record, index) => ({
      path: record.path,
      pathMatch: record.pathMatch,
      component: Stub,
      data: { index },
    }))
    TestBed.configureTestingModule({ providers: [provideRouter(mirror)] })
    const harness = await RouterTestingHarness.create()
    mounted.push(harness.fixture)
    const router = TestBed.inject(Router)

    const records = mirror.filter((record) => record.path !== '**')
    // Never sweep over nothing: an empty list would pass and look like coverage.
    expect(records.length).toBeGreaterThan(0)

    for (const [index, record] of records.entries()) {
      // `persons/:id` → `/persons/x`. Concrete enough to resolve, generic enough that the
      // sweep needs no per-route fixture.
      const path = '/' + (record.path ?? '').replace(/:\w+/g, 'x')
      await harness.navigateByUrl(path)
      expect(leaf(router).routeConfig?.path).toBe(record.path)
      expect(leaf(router).data).toEqual({ index })
    }
  })

  it('resolves the back link’s target under the /ui/ base, not the site root', () => {
    // angular.json builds with `baseHref: "/ui/"` (Vite's `base`). Navigating through the
    // ROUTER is what earns that prefix; a hardcoded href="/" would leave the SPA and land on
    // the ingest gateway root.
    const angularJson = JSON.parse(readFileSync(join(process.cwd(), 'angular.json'), 'utf8'))
    expect(angularJson.projects['provisioning-reference-ui'].architect.build.options.baseHref).toBe(
      '/ui/',
    )

    TestBed.configureTestingModule({
      providers: [provideRouter(appRoutes), { provide: APP_BASE_HREF, useValue: '/ui/' }],
    })
    const router = TestBed.inject(Router)
    const href = TestBed.inject(LocationStrategy).prepareExternalUrl(
      router.serializeUrl(router.createUrlTree(['/'])),
    )
    expect(href).toBe('/ui/')
  })
})

// ---------------------------------------------------------------------------
// The ordering question: the catch-all vs. the dev-only /kit route
// ---------------------------------------------------------------------------

describe('router — the catch-all and the dev-only /kit route (UC-INF-46)', () => {
  it('runs with import.meta.env.DEV true, so /kit is registered at all', () => {
    // The PRECONDITION for the pair below. /kit exists only in dev builds (app.routes.ts
    // gates it on `ngDevMode`), so if this were ever false the next test would be vacuously
    // green.
    expect(typeof ngDevMode === 'undefined' || !!ngDevMode).toBe(true)
    expect(appRoutes.some((record) => record.path === 'kit')).toBe(true)
  })

  it('keeps /kit resolving to the kit view while unknown paths fall through', async () => {
    // BOTH halves in ONE test on purpose: each half alone is satisfiable by deleting the
    // other feature. Only the pair says the two coexist. Unlike vue-router, Angular matches
    // in DECLARATION order, so this pair also catches the catch-all moving above /kit.
    const { resolve } = await realRouter()
    expect((await resolve('/kit')).component).toBe(KitView)
    expect((await resolve('/kitchen-sink')).component).toBe(NotFoundView)
  })
})

// ---------------------------------------------------------------------------
// The view itself
// ---------------------------------------------------------------------------

describe('NotFoundView (UC-INF-46)', () => {
  async function mountView() {
    TestBed.configureTestingModule({ providers: [provideRouter(shellRoutes)] })
    const harness = await RouterTestingHarness.create('/does-not-exist')
    mounted.push(harness.fixture)
    await settle(harness.fixture)
    const router = TestBed.inject(Router)
    return { wrapper: harness.fixture.nativeElement as HTMLElement, router, harness }
  }

  it('names what happened and offers a way on, in sv-SE', async () => {
    const { wrapper } = await mountView()

    expect(trimmed(wrapper.querySelector('.empty-state__message'))).toBe('Sidan finns inte')
    expect(trimmed(wrapper.querySelector('.empty-state__description'))).toBe(
      'Adressen motsvarar ingen sida i det här gränssnittet. Den kan vara felstavad, ' +
        'eller peka på en skärm som inte finns kvar.',
    )
  })

  it('never claims the page was deleted', async () => {
    // The router only knows that nothing matched. Asserted on rendered text rather than on
    // the catalog, because it is the screen that would make the claim.
    const { wrapper } = await mountView()
    expect(text(wrapper)).not.toMatch(/tagits bort|raderad|borttagen|deleted|removed/i)
  })

  it('offers exactly ONE action, and it is the primary one (REQ-UX-18)', async () => {
    const { wrapper } = await mountView()

    const actions = wrapper.querySelectorAll('.empty-state__action button')
    expect(actions).toHaveLength(1)
    expect(actions[0].classList).toContain('app-button--primary')
    expect(trimmed(actions[0])).toBe('Tillbaka till översikten')
    // Nothing else on the screen is pressable: a not-found page has no second thing to do.
    expect(wrapper.querySelectorAll('button')).toHaveLength(1)
  })

  it('sends that action to the dashboard route', async () => {
    const { wrapper, router, harness } = await mountView()
    // Precondition: we are on the not-found route, so the navigation below is a real move.
    expect(leaf(router).component).toBe(NotFoundView)

    ;(wrapper.querySelector('.empty-state__action button') as HTMLElement).click()
    // Navigation is async, so it has to settle before it can be observed.
    await settle(harness.fixture)

    expect(leaf(router).component).toBe(ListStub)
    expect(leaf(router).routeConfig?.path).toBe('')
    expect(router.url).toBe('/')
  })
})

// ---------------------------------------------------------------------------
// The composition: the view inside the real shell
// ---------------------------------------------------------------------------

describe('NotFoundView in the app shell (UC-INF-46)', () => {
  it('fills <main>, which used to render empty', async () => {
    const { wrapper, push } = await mountShell('/organisations')
    const before = trimmed(wrapper.querySelector('main'))
    // Precondition: a real route puts content in the landmark, and the not-found copy is
    // NOT already on screen — so the assertion after the navigation cannot be a false green.
    expect(before).not.toBe('')
    expect(before).not.toContain('Sidan finns inte')

    await push('/does-not-exist')

    const main = wrapper.querySelector('main')!
    expect(text(main)).toContain('Sidan finns inte')
    // The defect verbatim: `main.innerText.length === 0`.
    expect(trimmed(main)).not.toBe('')
    expect(trimmed(main.querySelector('.empty-state__action button'))).toBe(
      'Tillbaka till översikten',
    )
  })

  it('keeps the nav and the skip link, so the user is not stranded', async () => {
    const { wrapper, push } = await mountShell('/organisations')
    await push('/does-not-exist')

    // The view renders through the shell's <router-outlet>, so this is inherited rather than
    // rebuilt — asserted because a standalone 404 page is the tempting wrong shape.
    expect(wrapper.querySelectorAll('.shell__aside .sidebar__link')).toHaveLength(navItems.length)
    expect(wrapper.querySelector('.shell__skip-link')).not.toBeNull()
  })

  it('drops the previous page’s breadcrumb instead of keeping a stale one', async () => {
    const { wrapper, push } = await mountShell('/organisations/org-1')
    // Precondition: the page we are leaving really does show a trail, ending in the record's
    // runtime name.
    const trail = wrapper.querySelector('.breadcrumbs')
    expect(text(trail)).toContain('Skolenheter')
    expect(text(trail)).toContain(RECORD_NAME)

    await push('/does-not-exist')

    // No trail at all: the record declares no data, and the breadcrumbs render nothing when
    // no matched record carries a crumb.
    expect(wrapper.querySelector('.breadcrumbs')).toBeNull()
    // The record NAME exists nowhere in the shell but the crumb, so it can be asserted openly.
    expect(text(wrapper)).not.toContain(RECORD_NAME)
  })

  it('renders no crumb even if the shared runtime label was left set', async () => {
    // Belt to the braces above: the holder is MODULE-level singleton state, so this pins the
    // second, independent reason nothing stale can appear — the not-found record does not
    // opt into `dynamicBreadcrumb`, so the breadcrumbs never read the label for it.
    const { wrapper, push, fixture } = await mountShell('/organisations')
    dynamicBreadcrumbLabel().set(RECORD_NAME)
    await settle(fixture)
    // Precondition: the label really is set and really is ignored on a route that does not
    // opt in — /organisations shows its own crumb and not the leaked name.
    expect(dynamicBreadcrumbLabel()()).toBe(RECORD_NAME)
    expect(text(wrapper.querySelector('.breadcrumbs'))).not.toContain(RECORD_NAME)

    await push('/does-not-exist')

    expect(dynamicBreadcrumbLabel()()).toBe(RECORD_NAME)
    expect(wrapper.querySelector('.breadcrumbs')).toBeNull()
    expect(text(wrapper)).not.toContain(RECORD_NAME)
  })

  it('leaves document.title alone, so no stale page title is left behind', async () => {
    // Re-expressed (D11): the Angular app DOES set a per-route title (PageTitle, from the
    // breadcrumb trail), so the precondition is that the page before really changed it.
    const { wrapper, push } = await mountShell('/organisations', true)
    expect(document.title).toBe(`Skolenheter – ${DOCUMENT_TITLE}`)

    await push('/does-not-exist')

    // The catch-all has no trail, so the title falls back to the one index.html ships and
    // nothing of the previous page's title is left behind.
    expect(document.title).toBe(DOCUMENT_TITLE)
    expect(text(wrapper.querySelector('main'))).toContain('Sidan finns inte')
  })
})

// ---------------------------------------------------------------------------
// The composition, through the REAL route table
// ---------------------------------------------------------------------------

/**
 * The tests above mount a MIRROR of the real routes, which is how app-shell.spec.ts works.
 * So one test wires the real thing: the real route table, its real lazily-loaded
 * NotFoundView, and the real AppShell. It navigates straight to the unknown path, so only
 * the catch-all's own chunk loads.
 */
describe('the real router renders the real not-found view in the real shell (UC-INF-46)', () => {
  it('renders the not-found screen inside <main> for an unknown /ui path', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(appRoutes, withComponentInputBinding())],
    })
    const fixture = TestBed.createComponent(AppShell)
    mounted.push(fixture)
    const router = TestBed.inject(Router)
    await router.navigateByUrl('/definitely-not-a-route')
    await settle(fixture)
    // Precondition: the real router really did land on the catch-all, with its lazy
    // component resolved — otherwise the shell below would be asserting about nothing.
    expect(leaf(router).component as Type<unknown>).toBe(NotFoundView)

    const wrapper = fixture.nativeElement as HTMLElement
    const main = wrapper.querySelector('main')!
    expect(text(main)).toContain('Sidan finns inte')
    expect(trimmed(main.querySelector('.empty-state__action button'))).toBe(
      'Tillbaka till översikten',
    )
    expect(wrapper.querySelector('.breadcrumbs')).toBeNull()
  })
})

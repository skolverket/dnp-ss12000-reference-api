import type { Type } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  Router,
  withComponentInputBinding,
} from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navItems, routes } from './app.routes'
import { leaveGuard } from './leave-guard'
import type { AppRouteData } from './components/shell/nav'
import { ActivityCreateView } from './views/activities/activity-create-view'
import { ActivityDetailView } from './views/activities/activity-detail-view'
import { ActivityEditView } from './views/activities/activity-edit-view'
import { DashboardView } from './views/dashboard-view'
import { DutyCreateView } from './views/duties/duty-create-view'
import { DutyDetailView } from './views/duties/duty-detail-view'
import { DutyEditView } from './views/duties/duty-edit-view'
import { GroupCreateView } from './views/groups/group-create-view'
import { GroupDetailView } from './views/groups/group-detail-view'
import { GroupEditView } from './views/groups/group-edit-view'
import { MonitoringView } from './views/monitoring/monitoring-view'
import { OrganisationEditView } from './views/organisations/organisation-edit-view'
import { PersonEditView } from './views/persons/person-edit-view'
import { PersonImportView } from './views/persons/person-import-view'

// ANGULAR PORT of tests/router.spec.ts. vue-router's `router.resolve(url)` becomes a real
// navigation through the app's route table (lazy `loadComponent` included), and the parts
// of the old resolved location map one-to-one: `meta` is the route `data`, `matched` the
// snapshots that came from a route record, `query` the query params. Angular routes have no
// NAME, so every `name` assertion is re-expressed as the routed COMPONENT (D12) — the same
// fact, since each route renders exactly one view.
let harness: RouterTestingHarness

beforeEach(async () => {
  // As in app.config.ts: the routed views are real and take `:id` as a required input.
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  // They also load on init; this spec is about the route table, so a list is an empty page
  // and a single record (`/persons/p1`, `/persons/lookup`) is not found.
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const isList =
      url.pathname
        .replace(/^\/api/, '')
        .split('/')
        .filter(Boolean).length === 1
    return isList
      ? new Response(JSON.stringify({ data: [], pageToken: null }))
      : new Response('{}', { status: 404 })
  })
  harness = await RouterTestingHarness.create()
})

interface Resolved {
  component: Type<unknown> | null
  path: string
  meta: AppRouteData
  matched: ActivatedRouteSnapshot[]
  query: Record<string, string>
}

async function resolve(url: string): Promise<Resolved> {
  await harness.navigateByUrl(url)
  const router = TestBed.inject(Router)
  const matched = collect(router.routerState.snapshot.root)
  const leaf = matched[matched.length - 1]
  return {
    component: leaf.component as Type<unknown> | null,
    path: router.url.split('?')[0],
    meta: leaf.data as AppRouteData,
    matched,
    query: leaf.queryParams as Record<string, string>,
  }
}

/** The snapshots below the root that a route record produced, outermost first. */
function collect(root: ActivatedRouteSnapshot): ActivatedRouteSnapshot[] {
  const found: ActivatedRouteSnapshot[] = []
  for (let node = root.firstChild; node; node = node.firstChild) found.push(node)
  return found
}

describe('router', () => {
  it('resolves "/" to the DashboardView (the readiness landing route)', async () => {
    const resolved = await resolve('/')
    expect(resolved.component).toBe(DashboardView)
    expect(resolved.matched[0].component).toBe(DashboardView)
  })

  it('resolves the 6 nav stub routes', async () => {
    const stubs = ['/organisations', '/persons', '/groups', '/duties', '/activities', '/monitoring']
    for (const path of stubs) {
      const resolved = await resolve(path)
      expect(resolved.matched.length).toBeGreaterThan(0)
      expect(resolved.path).toBe(path)
      // The nav routes carry the breadcrumb meta the shell and the page title read.
      expect(resolved.meta.breadcrumb).toBeTruthy()
    }
  })

  it('resolves the organisation edit route (UC-ORG-03) with its combined breadcrumb meta', async () => {
    const resolved = await resolve('/organisations/abc-123/edit')
    expect(resolved.component).toBe(OrganisationEditView)
    // Parent list link + dynamic record name + static leaf crumb.
    expect(resolved.meta.breadcrumbParent).toBe('/organisations')
    expect(resolved.meta.dynamicBreadcrumb).toBe(true)
    expect(resolved.meta.breadcrumbLeaf).toBe('organisations.editForm.breadcrumb')
  })

  it('resolves the person edit route (UC-PER-04) with its combined breadcrumb meta', async () => {
    const resolved = await resolve('/persons/abc-123/edit')
    expect(resolved.component).toBe(PersonEditView)
    // Parent list link + dynamic record name + static leaf crumb.
    expect(resolved.meta.breadcrumbParent).toBe('/persons')
    expect(resolved.meta.dynamicBreadcrumb).toBe(true)
    expect(resolved.meta.breadcrumbLeaf).toBe('persons.editForm.breadcrumb')
  })

  it('does not capture "/persons/:id/edit" as a person detail id', async () => {
    const resolved = await resolve('/persons/abc-123/edit')
    expect(resolved.component).toBe(PersonEditView)
  })

  it('resolves "/persons/import" to person-import (UC-PER-07), not a detail id', async () => {
    const resolved = await resolve('/persons/import')
    expect(resolved.component).toBe(PersonImportView)
    expect(resolved.meta.breadcrumbParent).toBe('/persons')
    expect(resolved.meta.breadcrumbLeaf).toBe('persons.import.breadcrumb')
  })

  it('resolves "/groups/new" to group-create (UC-GRP-02), not a detail id', async () => {
    const resolved = await resolve('/groups/new')
    expect(resolved.component).toBe(GroupCreateView)
    expect(resolved.meta.breadcrumbParent).toBe('/groups')
    expect(resolved.meta.breadcrumbLeaf).toBe('groups.createForm.breadcrumb')
  })

  it('resolves the group edit route (UC-GRP-04) with its combined breadcrumb meta', async () => {
    const resolved = await resolve('/groups/abc-123/edit')
    expect(resolved.component).toBe(GroupEditView)
    // Parent list link + dynamic record name + static leaf crumb.
    expect(resolved.meta.breadcrumbParent).toBe('/groups')
    expect(resolved.meta.dynamicBreadcrumb).toBe(true)
    expect(resolved.meta.breadcrumbLeaf).toBe('groups.editForm.breadcrumb')
  })

  it('does not capture "/groups/:id/edit" as a group detail id, nor break "/groups/new"', async () => {
    expect((await resolve('/groups/abc-123/edit')).component).toBe(GroupEditView)
    expect((await resolve('/groups/abc-123')).component).toBe(GroupDetailView)
    // Route ordering intact: "new" is still the create form, not an id.
    expect((await resolve('/groups/new')).component).toBe(GroupCreateView)
  })

  it('resolves "/duties/new" to duty-create (UC-DUT-02), not a detail id', async () => {
    const resolved = await resolve('/duties/new')
    expect(resolved.component).toBe(DutyCreateView)
    expect(resolved.meta.breadcrumbParent).toBe('/duties')
    expect(resolved.meta.breadcrumbLeaf).toBe('duties.createForm.breadcrumb')
    // Route ordering intact: a real id is still the detail route.
    expect((await resolve('/duties/abc-123')).component).toBe(DutyDetailView)
  })

  it('resolves the duty edit route (UC-DUT-03) with its combined breadcrumb meta', async () => {
    const resolved = await resolve('/duties/abc-123/edit')
    expect(resolved.component).toBe(DutyEditView)
    // Parent list link + dynamic record label + static leaf crumb.
    expect(resolved.meta.breadcrumbParent).toBe('/duties')
    expect(resolved.meta.dynamicBreadcrumb).toBe(true)
    expect(resolved.meta.breadcrumbLeaf).toBe('duties.editForm.breadcrumb')
  })

  it('does not capture "/duties/:id/edit" as a duty detail id, nor break "/duties/new"', async () => {
    expect((await resolve('/duties/abc-123/edit')).component).toBe(DutyEditView)
    expect((await resolve('/duties/abc-123')).component).toBe(DutyDetailView)
    expect((await resolve('/duties/new')).component).toBe(DutyCreateView)
  })

  it('resolves "/activities/new" to activity-create (UC-ACT-02), not a detail id', async () => {
    const resolved = await resolve('/activities/new')
    expect(resolved.component).toBe(ActivityCreateView)
    expect(resolved.meta.breadcrumbParent).toBe('/activities')
    expect(resolved.meta.breadcrumbLeaf).toBe('activities.createForm.breadcrumb')
    // Route ordering intact: a real id is still the detail route.
    expect((await resolve('/activities/abc-123')).component).toBe(ActivityDetailView)
  })

  it('resolves the activity edit route (UC-ACT-04) with its combined breadcrumb meta', async () => {
    const resolved = await resolve('/activities/abc-123/edit')
    expect(resolved.component).toBe(ActivityEditView)
    // Parent list link + dynamic record name + static leaf crumb.
    expect(resolved.meta.breadcrumbParent).toBe('/activities')
    expect(resolved.meta.dynamicBreadcrumb).toBe(true)
    expect(resolved.meta.breadcrumbLeaf).toBe('activities.editForm.breadcrumb')
  })

  it('does not capture "/activities/:id/edit" as an activity detail id', async () => {
    expect((await resolve('/activities/abc-123/edit')).component).toBe(ActivityEditView)
    expect((await resolve('/activities/abc-123')).component).toBe(ActivityDetailView)
    expect((await resolve('/activities/new')).component).toBe(ActivityCreateView)
  })

  // UC-MON-02 added a second monitoring view. It lives in a TAB inside the existing
  // /monitoring route (REQ-UX-10: one nav item per epic), and the tab travels in the
  // QUERY — deliberately not as a child route, because a child route would make
  // /monitoring no longer the deepest match and RouterLink only marks the deepest
  // match `aria-current="page"` (see monitoring-view.ts). These assertions pin the
  // half of that decision the router owns.
  it('keeps "/monitoring" resolving under its own name and meta after UC-MON-02', async () => {
    const resolved = await resolve('/monitoring')
    expect(resolved.component).toBe(MonitoringView)
    expect(resolved.path).toBe('/monitoring')
    // Exactly one matched record, so the nav item's link is still the deepest match.
    expect(resolved.matched).toHaveLength(1)
    expect(resolved.meta.breadcrumb).toBe('nav.monitoring')
  })

  it('addresses the statistics tab as a query on the same route (UC-MON-02)', async () => {
    const resolved = await resolve('/monitoring?tab=statistics')
    // Same route record, same name, same single match — only the query differs, which
    // is what keeps the nav item exact-active on both tabs.
    expect(resolved.component).toBe(MonitoringView)
    expect(resolved.path).toBe('/monitoring')
    expect(resolved.matched).toHaveLength(1)
    expect(resolved.query.tab).toBe('statistics')
    // No child route was introduced for the tab. Asserted on the RECORD rather than by
    // resolving '/monitoring/statistics', which would only log a router warning.
    const record = routes.find((route) => route.path === 'monitoring')
    expect(record?.children ?? []).toHaveLength(0)
  })

  it('keys the nav to the epics in order, without an Integration item', async () => {
    expect(navItems.map((i) => i.name)).toEqual([
      'dashboard',
      'organisations',
      'persons',
      'groups',
      'duties',
      'activities',
      'monitoring',
    ])
    expect(navItems.some((i) => /integration|subscription/i.test(i.name))).toBe(false)
  })
})

// Not in the Vue suite (found in review): every view spec builds its own route table, so the
// guard could vanish from the REAL one with the whole suite green. These are the eleven views
// that call useLeaveGuard in the Vue app.
describe('unsaved-changes guard on the real route table', () => {
  it('guards exactly the create, edit and import routes', () => {
    const guarded = routes
      .filter((route) => route.canDeactivate?.includes(leaveGuard))
      .map((route) => route.path)

    expect(guarded).toEqual([
      'organisations/new',
      'organisations/:id/edit',
      'persons/new',
      'persons/import',
      'persons/:id/edit',
      'groups/new',
      'groups/:id/edit',
      'duties/new',
      'duties/:id/edit',
      'activities/new',
      'activities/:id/edit',
    ])
  })
})

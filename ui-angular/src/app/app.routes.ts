import type { Route, Routes } from '@angular/router'
import type { AppRouteData, NavItem } from '@/components/shell/nav'
import { Activity, ActivitySquare, Boxes, Briefcase, Building2, Home, Users } from '@/icons'
import { leaveGuard } from '@/leave-guard'
import { DashboardView } from '@/views/dashboard-view'

// Left-nav model, keyed to the epics in dependency order (REQ-UX-10).
// The Integration/Subscriptions area (Epic G) is OMITTED permanently, not
// deferred: `/subscriptions` belongs to the external SS12000 Client, not to this
// provisioning reference API's UI (product-owner ruling — a future
// `GET /subscriptions` is therefore not a reason to add it back). The absence is
// pinned by tests/router.spec.ts and tests/AppShell.spec.ts.
export const navItems: NavItem[] = [
  { name: 'dashboard', to: '/', labelKey: 'nav.dashboard', icon: Home },
  {
    name: 'organisations',
    to: '/organisations',
    labelKey: 'nav.organisations',
    icon: Building2,
    testid: 'school-units',
  },
  { name: 'persons', to: '/persons', labelKey: 'nav.persons', icon: Users },
  { name: 'groups', to: '/groups', labelKey: 'nav.groups', icon: Boxes },
  { name: 'duties', to: '/duties', labelKey: 'nav.duties', icon: Briefcase },
  { name: 'activities', to: '/activities', labelKey: 'nav.activities', icon: Activity },
  { name: 'monitoring', to: '/monitoring', labelKey: 'nav.monitoring', icon: ActivitySquare },
]

/** One lazily loaded page of an entity. */
type Load = NonNullable<Route['loadComponent']>

/**
 * The four routes every entity has (REQ-UX-22). Flat siblings, not a nested outlet, so each
 * record below the list names its parent list crumb itself (`breadcrumbParent` = the link,
 * `breadcrumb` = its label). The trails, with the organisations as the example:
 *
 *   organisations            Organisationer
 *   organisations/new        Organisationer › Ny organisation
 *   organisations/:id        Organisationer › {name}              (the view supplies the name)
 *   organisations/:id/edit   Organisationer › {name} › Redigera
 *
 * A duty has NO displayName, so its views supply the dutyRole label as the name.
 *
 * `new`, and any static segment in `extra`, is registered BEFORE `:id` so that it is not
 * captured as an id; `/edit` is a distinct segment and needs no such care.
 */
function entityRoutes(
  path: string,
  pages: { list: Load; create: Load; detail: Load; edit: Load },
  extra: Routes = [],
): Routes {
  const underList = { breadcrumb: `nav.${path}`, breadcrumbParent: `/${path}` }
  return [
    {
      path,
      loadComponent: pages.list,
      data: { breadcrumb: `nav.${path}` } satisfies AppRouteData,
    },
    {
      path: `${path}/new`,
      loadComponent: pages.create,
      canDeactivate: [leaveGuard],
      data: {
        ...underList,
        breadcrumbLeaf: `${path}.createForm.breadcrumb`,
      } satisfies AppRouteData,
    },
    ...extra,
    {
      path: `${path}/:id`,
      loadComponent: pages.detail,
      data: { ...underList, dynamicBreadcrumb: true } satisfies AppRouteData,
    },
    {
      path: `${path}/:id/edit`,
      loadComponent: pages.edit,
      canDeactivate: [leaveGuard],
      data: {
        ...underList,
        dynamicBreadcrumb: true,
        breadcrumbLeaf: `${path}.editForm.breadcrumb`,
      } satisfies AppRouteData,
    },
  ]
}

// Breadcrumb convention (REQ-UX-10): a route declares `meta.breadcrumb` = an
// i18n key for its label. The shell builds the trail by walking `route.matched`,
// reading each record's `meta.breadcrumb`. Nested detail routes (later tasks)
// therefore inherit their parent list route's crumb automatically. The root
// dashboard declares no crumb, so no breadcrumb renders on `/`.
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    component: DashboardView,
  },
  // UC-ORG-01 (list, detail), UC-ORG-02 (create), UC-ORG-03 (edit).
  ...entityRoutes('organisations', {
    list: () =>
      import('./views/organisations/organisation-list-view').then((m) => m.OrganisationListView),
    create: () =>
      import('./views/organisations/organisation-create-view').then(
        (m) => m.OrganisationCreateView,
      ),
    detail: () =>
      import('./views/organisations/organisation-detail-view').then(
        (m) => m.OrganisationDetailView,
      ),
    edit: () =>
      import('./views/organisations/organisation-edit-view').then((m) => m.OrganisationEditView),
  }),
  // UC-PER-01 (list), UC-PER-02 (detail), UC-PER-03 (create), UC-PER-04 (edit).
  ...entityRoutes(
    'persons',
    {
      list: () => import('./views/persons/person-list-view').then((m) => m.PersonListView),
      create: () => import('./views/persons/person-create-view').then((m) => m.PersonCreateView),
      detail: () => import('./views/persons/person-detail-view').then((m) => m.PersonDetailView),
      edit: () => import('./views/persons/person-edit-view').then((m) => m.PersonEditView),
    },
    [
      {
        // UC-PER-07 — bulk import. A list-child crumb: Personer › Importera.
        path: 'persons/import',
        loadComponent: () =>
          import('./views/persons/person-import-view').then((m) => m.PersonImportView),
        canDeactivate: [leaveGuard],
        data: {
          breadcrumb: 'nav.persons',
          breadcrumbParent: '/persons',
          breadcrumbLeaf: 'persons.import.breadcrumb',
        } satisfies AppRouteData,
      },
    ],
  ),
  // UC-GRP-01 (list, detail), UC-GRP-02 (create), UC-GRP-04 (edit).
  ...entityRoutes('groups', {
    list: () => import('./views/groups/group-list-view').then((m) => m.GroupListView),
    create: () => import('./views/groups/group-create-view').then((m) => m.GroupCreateView),
    detail: () => import('./views/groups/group-detail-view').then((m) => m.GroupDetailView),
    edit: () => import('./views/groups/group-edit-view').then((m) => m.GroupEditView),
  }),
  // UC-DUT-01 (list, detail), UC-DUT-02 (create), UC-DUT-03 (edit).
  ...entityRoutes('duties', {
    list: () => import('./views/duties/duty-list-view').then((m) => m.DutyListView),
    create: () => import('./views/duties/duty-create-view').then((m) => m.DutyCreateView),
    detail: () => import('./views/duties/duty-detail-view').then((m) => m.DutyDetailView),
    edit: () => import('./views/duties/duty-edit-view').then((m) => m.DutyEditView),
  }),
  // UC-ACT-01 (list, detail), UC-ACT-02 (create), UC-ACT-04 (edit).
  ...entityRoutes('activities', {
    list: () => import('./views/activities/activity-list-view').then((m) => m.ActivityListView),
    create: () =>
      import('./views/activities/activity-create-view').then((m) => m.ActivityCreateView),
    detail: () =>
      import('./views/activities/activity-detail-view').then((m) => m.ActivityDetailView),
    edit: () => import('./views/activities/activity-edit-view').then((m) => m.ActivityEditView),
  }),
  {
    // Epic F — UC-MON-01 (logs) and UC-MON-02 (statistics). The route now resolves
    // to the MonitoringView tab shell instead of straight to the log list: with a
    // SECOND monitoring view the rule of two is met, and REQ-UX-10 allows one nav
    // item per epic, so the second view has to live inside this one.
    //
    // Path, NAME and meta are all unchanged, which is the point — the left-nav item
    // keeps its exact-active match and therefore its `aria-current="page"`. The open
    // tab travels in the QUERY (`/monitoring?tab=statistics`), deliberately NOT as a
    // child route: a child route would make this record no longer the deepest match,
    // and RouterLink only marks the deepest match as current. See monitoring-view.ts
    // for the full reasoning. No child route is declared for UC-MON-05 either —
    // scaffolding for absent screens is the speculation §6.5 forbids. (UC-MON-03 used
    // to be named here too; it is withdrawn — see UC-INF-33 and monitoring-view.ts.)
    path: 'monitoring',
    loadComponent: () => import('./views/monitoring/monitoring-view').then((m) => m.MonitoringView),
    data: { breadcrumb: 'nav.monitoring' } satisfies AppRouteData,
  },
  {
    // UC-X-03 — the bounded cross-entity quick-jump. A route, and DELIBERATELY NOT a
    // NAV ITEM: the feature is priority COULD, and a COULD feature never occupies
    // primary chrome. `navItems` above therefore still holds exactly the seven epics
    // (pinned by tests/router.spec.ts and tests/AppShell.spec.ts), and this screen is
    // reached from one quiet link on the dashboard instead. See quick-jump-view.ts.
    //
    // A top-level crumb with no `breadcrumbParent`: the screen spans all four entity
    // types, so it belongs under none of their lists, and the dashboard it is reached
    // from declares no crumb of its own (see the `/` record above). The trail therefore
    // reads just "Snabbhopp" — a single, self-linking crumb, the same shape the five
    // list routes use.
    path: 'quick-jump',
    loadComponent: () => import('./views/quick-jump-view').then((m) => m.QuickJumpView),
    data: { breadcrumb: 'quickJump.breadcrumb' } satisfies AppRouteData,
  },
]

// Dev-only kitchen sink for the component kit (UC-INF-02) — the living style
// guide. Never registered in production builds; stays outside the nav.
// `isDevMode()` spelled out: the production build defines `ngDevMode` as `false`, so this
// branch and the KitView chunk are dropped, as `import.meta.env.DEV` dropped them under Vite.
// A call to isDevMode() would keep the chunk in the jar (measured).
if (typeof ngDevMode === 'undefined' || ngDevMode) {
  routes.push({
    path: 'kit',
    loadComponent: () => import('./views/kit-view').then((m) => m.KitView),
  })
}

// UC-INF-46 — the app-level catch-all, and the LAST record registered.
//
// Without it an unknown URL rendered the shell with an empty <main> (measured on the
// built jar at /ui/does-not-exist: `main.innerText.length === 0`). REQ-UX-06 asks
// every screen to define its error state, so "no route matched" needs a screen too —
// the more so because the gateway serves index.html for EVERY /ui/* path (verified
// live: /ui/deep/nested/nonsense answers 200 text/html with this bundle), which means
// a typo'd or bookmarked URL always reaches this router rather than a server 404.
// /ui/kit is the live example: the dev-only route below does not exist in the jar.
//
// NO `data`, and that is the decision rather than an omission. AppBreadcrumbs builds
// its trail from the matched records that declare `data.breadcrumb`, so no meta means
// no trail — correct for a page that sits outside the hierarchy and has no parent to
// link to. Nothing stale can survive either: the trail is recomputed from
// `route.matched` on every navigation, and the runtime crumb label
// (composables/useBreadcrumbLabel.ts) is only READ for a record that opts in with
// `meta.dynamicBreadcrumb`, which this one does not. With no trail, PageTitle (src/app/page-title.ts) falls back to the
// `document.title` index.html ships.
//
// Registered AFTER the DEV block, and here the position IS load-bearing: Angular's router
// matches routes in DECLARATION ORDER (first match wins), unlike vue-router 4, which
// sorted by path score. So this record must stay last, `/kit` must stay above it, and the
// static `new`/`import` segments above must stay above their `:id` siblings.
// src/app/app.routes.spec.ts pins those outcomes.
routes.push({
  // `**` matches any remaining path, at any depth (/organisations/a/b/c included).
  path: '**',
  loadComponent: () => import('./views/not-found-view').then((m) => m.NotFoundView),
})

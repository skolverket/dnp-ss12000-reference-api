import type { LucideIconData } from '@lucide/angular'

// One nav item: a route target, an i18n label key and a single lucide icon
// (REQ-UX-19). Consumed by AppSidebar; defined centrally in the router.
export interface NavItem {
  name: string
  to: string
  labelKey: string
  // Icon data from `@/icons` (e.g. `Home`), rendered with `<svg [lucideIcon]="item.icon">`.
  icon: LucideIconData
  // The English word the sidebar's `data-testid` uses when it differs from the route
  // name: `organisations` routes are called school units in every test-id.
  testid?: string
}

/**
 * WHICH COPY of the nav column an `AppSidebar` — and everything it renders — is.
 *
 * app-shell.ts renders `<AppSidebar />` TWICE (the persistent desktop `<aside>` and the
 * mobile overlay drawer) and both are in the DOM at every width, so every `data-testid`
 * under that component would otherwise exist twice. Each copy is told which one it is and
 * prefixes every id it renders with it: `sidebar-nav-persons` / `drawer-nav-persons`.
 *
 * A closed union rather than a free string, because there are exactly two copies and the
 * set is owned by app-shell.ts: a third value would name a sidebar that does not exist,
 * and the type-check (`ng build`) rejects a typo at the call site instead of
 * letting it emit an id no test addresses.
 */
export type NavInstance = 'sidebar' | 'drawer'

// Route data contract for the shell (REQ-UX-10), the `data` of every route in
// src/app/app.routes.ts (vue-router's `meta`). `breadcrumb` is the i18n key the
// breadcrumb trail and the page title read per matched route.
// `dynamicBreadcrumb` opts a route into the runtime crumb label a detail view
// publishes (useBreadcrumbLabel) — used for "Organisationer › {record name}".
export interface AppRouteData {
  breadcrumb?: string
  // When set, a flat detail route links back to its parent list crumb (this
  // path) using `breadcrumb` as the label — no nested <router-outlet> needed.
  breadcrumbParent?: string
  dynamicBreadcrumb?: boolean
  // A static i18n key for a final (current) crumb rendered after the parent
  // link — the create-form counterpart of `dynamicBreadcrumb` (a known label,
  // not a runtime one). Used for "Organisationer › Ny organisation".
  breadcrumbLeaf?: string
}

// Breadcrumb trail driven by route data (REQ-UX-10). Walks the activated route chain and
// renders one crumb per route that declares `data.breadcrumb` (an i18n key). The last crumb
// is the current page (not a link, marked aria-current). The root dashboard declares no
// crumb, so nothing renders there.
import { Component, computed, inject } from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { type ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink } from '@angular/router'
import { filter } from 'rxjs'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { dynamicBreadcrumbLabel } from '@/composables/useBreadcrumbLabel'
import { t } from '@/i18n'
import type { AppRouteData } from './nav'

export interface Crumb {
  label: string
  to: string
}

/**
 * The trail for a route chain. A route yields:
 *  - a static crumb linking to itself, if it has `breadcrumb` and no parent override
 *    (list routes);
 *  - for a flat detail/form route (`breadcrumbParent`): a parent-list crumb linking there;
 *  - with `dynamicBreadcrumb`, the record's runtime name, only once it is published, so the
 *    trail never flashes an empty last crumb. It links to the RECORD (`/organisations/abc`):
 *    Vue linked the route pattern itself (`/organisations/:id/edit`, a literal `:id`);
 *  - a static final crumb (`breadcrumbLeaf`, e.g. "Ny skolenhet") after those.
 * Exported for the page title (src/app/page-title.ts), which reads the same trail.
 */
export function breadcrumbTrail(
  root: ActivatedRouteSnapshot,
  dynamicLabel: string | null,
): Crumb[] {
  const out: Crumb[] = []
  let pattern = ''
  for (let route = root.firstChild; route; route = route.firstChild) {
    pattern = [pattern, route.routeConfig?.path].filter(Boolean).join('/')
    const params = route.params
    const resolve = (p: string) =>
      '/' + p.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name]))
    const meta: AppRouteData = route.routeConfig?.data ?? {}
    if (meta.breadcrumbParent && meta.breadcrumb) {
      out.push({ label: t(meta.breadcrumb), to: meta.breadcrumbParent })
    } else if (meta.breadcrumb) {
      out.push({ label: t(meta.breadcrumb), to: resolve(pattern) })
    }
    if (meta.dynamicBreadcrumb && dynamicLabel) {
      // Up to and including the last `:param` segment: the record, not its `/edit` form.
      out.push({ label: dynamicLabel, to: resolve(pattern.replace(/^(.*:\w+).*$/, '$1')) })
    }
    if (meta.breadcrumbLeaf) {
      out.push({ label: t(meta.breadcrumbLeaf), to: resolve(pattern) })
    }
  }
  return out
}

@Component({
  selector: 'app-breadcrumbs',
  imports: [RouterLink, LucideDynamicIcon],
  templateUrl: './app-breadcrumbs.html',
  styleUrl: './app-breadcrumbs.css',
})
export class AppBreadcrumbs {
  protected readonly icons = icons
  protected readonly t = t
  private readonly router = inject(Router)
  /** Runtime crumb label a detail view publishes (e.g. the org's displayName). */
  private readonly dynamicLabel = dynamicBreadcrumbLabel()
  /** Only a dependency: the route chain itself is read off the router below. */
  private readonly navigated = toSignal(
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)),
  )

  protected readonly crumbs = computed(() => {
    this.navigated()
    return breadcrumbTrail(this.router.routerState.snapshot.root, this.dynamicLabel())
  })
}

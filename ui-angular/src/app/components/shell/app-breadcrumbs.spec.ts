import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, type Routes } from '@angular/router'
import { describe, expect, it } from 'vitest'
import { dynamicBreadcrumbLabel } from '@/composables'
import { mountWithI18n, settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { AppBreadcrumbs } from './app-breadcrumbs'

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: '', pathMatch: 'full', component: Stub },
  { path: 'organisations', component: Stub, data: { breadcrumb: 'nav.organisations' } },
]

async function mountAt(path: string, routeTable: Routes = routes) {
  const fixture = await mountWithI18n(AppBreadcrumbs, { providers: [provideRouter(routeTable)] })
  await TestBed.inject(Router).navigateByUrl(path)
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

describe('AppBreadcrumbs', () => {
  it('renders a crumb from route meta.breadcrumb', async () => {
    const el = await mountAt('/organisations')
    expect(el.querySelector('nav')).not.toBeNull()
    const items = el.querySelectorAll('.breadcrumbs__item')
    expect(items).toHaveLength(1)
    expect(el.textContent).toContain('Skolenheter')
    // Last (current) crumb is aria-current and not a link.
    expect(el.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Skolenheter')
  })

  it('renders nothing on the root route (no meta.breadcrumb)', async () => {
    const el = await mountAt('/')
    expect(el.querySelector('nav')).toBeNull()
    expect(el.textContent).toBe('')
  })
})

/**
 * D23 / UC-INF-74 phase 3 — the breadcrumb ids. A two-crumb trail is needed to say anything
 * about the ANCESTOR links, so this block brings its own routes (`/organisations/new`,
 * mirroring the real create route's data in app.routes.ts).
 */
describe('AppBreadcrumbs — data-testid (D23 / UC-INF-74 phase 3)', () => {
  /** A create route: a parent LINK crumb plus a static leaf — the shortest real trail. */
  function mountTrail() {
    return mountAt('/organisations/new', [
      // The parent crumb links here, so the route has to exist.
      { path: 'organisations', component: Stub },
      {
        path: 'organisations/new',
        component: Stub,
        data: {
          breadcrumb: 'nav.organisations',
          breadcrumbParent: '/organisations',
          breadcrumbLeaf: 'organisations.createForm.breadcrumb',
        },
      },
    ])
  }

  it('names the trail and its current crumb, each exactly once', async () => {
    const el = await mountTrail()

    // `testid()` throws on 0 and 2+, so these ARE singularity assertions.
    expect(testid(el, 'breadcrumbs').tagName).toBe('NAV')

    const current = testid(el, 'breadcrumb-current')
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(current.textContent?.trim()).toBe('Ny skolenhet')
    // The current crumb is deliberately NOT a link — it is where you already are.
    expect(current.tagName).toBe('SPAN')
  })

  /** The ancestor links are bare and repeated, and reached by POSITION within the trail. */
  it('reaches ancestor links by position within the trail', async () => {
    const el = await mountTrail()

    const trail = testid(el, 'breadcrumbs')
    const links = trail.querySelectorAll('[data-testid="breadcrumb-link"]')
    expect(links).toHaveLength(1)
    expect(links[0].textContent?.trim()).toBe('Skolenheter')
    expect(links[0].getAttribute('href')).toBe('/organisations')

    // The current crumb is not among the links — the two ids partition the trail.
    expect(trail.querySelectorAll('[data-testid="breadcrumb-current"]')).toHaveLength(1)
  })

  it('renders no breadcrumb ids at all when there is no trail', async () => {
    const el = await mountAt('/')
    expect(testids(el)).toEqual([])
  })
})

/**
 * Not in the Vue suite: Vue linked the record-name crumb of an EDIT route to the route
 * pattern (`/organisations/:id/edit`, with a literal `:id`). It links to the record.
 */
describe('AppBreadcrumbs — the record crumb on an edit route', () => {
  it('links the record name to the record, before the static leaf', async () => {
    const label = dynamicBreadcrumbLabel()
    label.set('Vasa skola')
    try {
      const el = await mountAt('/organisations/org-1/edit', [
        { path: 'organisations', component: Stub },
        { path: 'organisations/:id', component: Stub },
        {
          path: 'organisations/:id/edit',
          component: Stub,
          data: {
            breadcrumb: 'nav.organisations',
            breadcrumbParent: '/organisations',
            dynamicBreadcrumb: true,
            breadcrumbLeaf: 'organisations.editForm.breadcrumb',
          },
        },
      ])
      const links = [...el.querySelectorAll('[data-testid="breadcrumb-link"]')]
      expect(links.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
        ['Skolenheter', '/organisations'],
        ['Vasa skola', '/organisations/org-1'],
      ])
      expect(testid(el, 'breadcrumb-current').textContent?.trim()).toBe('Redigera')
    } finally {
      label.set(null)
    }
  })
})

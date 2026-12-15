import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, TitleStrategy } from '@angular/router'
import { afterEach, describe, expect, it } from 'vitest'
import { dynamicBreadcrumbLabel } from '@/composables'
import { i18n } from '@/i18n'
import { PageTitle } from './page-title'

@Component({ template: '' })
class Stub {}

async function navigate(url: string) {
  await TestBed.inject(Router).navigateByUrl(url)
  TestBed.tick()
}

afterEach(() => dynamicBreadcrumbLabel().set(null))

describe('PageTitle', () => {
  it('titles each route from its breadcrumb trail, current page first, follows the locale and never carries a record name', async () => {
    document.title = 'Skoladministration'
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: Stub },
          { path: 'persons', component: Stub, data: { breadcrumb: 'nav.persons' } },
          {
            path: 'persons/:id/edit',
            component: Stub,
            data: {
              breadcrumb: 'nav.persons',
              breadcrumbParent: '/persons',
              dynamicBreadcrumb: true,
              breadcrumbLeaf: 'persons.editForm.breadcrumb',
            },
          },
        ]),
        { provide: TitleStrategy, useClass: PageTitle },
      ],
    })

    await navigate('/persons')
    expect(document.title).toBe('Personer – Skoladministration')

    i18n.locale.set('en')
    TestBed.tick()
    expect(document.title).toBe('Persons – Skoladministration')

    await navigate('/persons/p1/edit')
    expect(document.title).toBe('Edit – Persons – Skoladministration')
    // The record name a view publishes (possibly a protected person's) never reaches the
    // title, which browser history keeps.
    dynamicBreadcrumbLabel().set('Anna Berg')
    TestBed.tick()
    expect(document.title).toBe('Edit – Persons – Skoladministration')
    expect(document.title).not.toContain('Anna Berg')

    // No trail (the dashboard): the document's own title, unchanged.
    await navigate('/')
    expect(document.title).toBe('Skoladministration')
  })
})

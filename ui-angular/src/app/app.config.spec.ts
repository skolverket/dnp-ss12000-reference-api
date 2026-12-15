import { Location } from '@angular/common'
import { SpyLocation, provideLocationMocks } from '@angular/common/testing'
import { TestBed } from '@angular/core/testing'
import { Router } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../testing/mountWithI18n'
import { appConfig } from './app.config'
import { text } from '../testing/helpers'

const bodyButton = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))!

describe('appConfig router', () => {
  // vue-router undid a Back that the leave guard aborted (history.go(-delta)); Angular's
  // default 'replace' would overwrite the previous entry with the form's URL instead.
  it('Back on a dirty form: "stay" restores the history position, "leave" still leaves', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [], pageToken: null })))
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideLocationMocks()] })
    const harness = await RouterTestingHarness.create('/organisations')
    await harness.navigateByUrl('/organisations/new')
    await settle(harness.fixture)
    const router = TestBed.inject(Router)
    // Bootstrap's initial navigation does this in the app; TestBed never bootstraps.
    router.setUpLocationChangeListener()
    const location = TestBed.inject(Location) as SpyLocation
    // SpyLocation keeps its stack private; read it to pin the position, not just the URL.
    const stack = location as unknown as { _history: { path: string }[]; _historyIndex: number }
    const history = () => ({
      index: stack._historyIndex,
      paths: stack._history.map((entry) => entry.path),
    })
    const before = history()
    expect(before.paths.slice(-2)).toEqual(['/organisations', '/organisations/new'])

    const name = harness.fixture.nativeElement.querySelector('input:not([readonly])')
    name.value = 'Vasa skola'
    name.dispatchEvent(new Event('input'))
    await settle(harness.fixture)

    // Not `settle`: the held navigation is a pending task until the dialog is answered.
    const back = async () => {
      location.back()
      await new Promise((resolve) => setTimeout(resolve, 10))
      harness.fixture.detectChanges()
    }

    await back()
    expect(document.body.textContent).toContain('Lämna utan att spara?')
    bodyButton('Stanna kvar').click()
    await settle(harness.fixture)
    expect(router.url).toBe('/organisations/new')
    expect(location.path()).toBe('/organisations/new')
    expect(history()).toEqual(before)

    await back()
    bodyButton('Lämna').click()
    await settle(harness.fixture)
    expect(router.url).toBe('/organisations')
    expect(location.path()).toBe('/organisations')
  })

  // Found in review: no test ran the real config, so input binding (every detail and edit
  // view takes `:id` as a required input) and the title strategy could both be dropped unseen.
  it('binds the route id into the view and titles the page without the record name', async () => {
    const titleBefore = document.title
    document.title = 'Skoladministration'
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideLocationMocks()] })
    try {
      // Without input binding the view's required `id` is unset and this navigation throws.
      const harness = await RouterTestingHarness.create('/organisations/o-1')
      await settle(harness.fixture)

      expect(TestBed.inject(Router).url).toBe('/organisations/o-1')
      expect(document.title).toBe('Skolenheter – Skoladministration')
    } finally {
      document.title = titleBefore
    }
  })
})

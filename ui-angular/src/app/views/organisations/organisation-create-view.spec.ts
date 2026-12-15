import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, organisations } from '@/api'
import { useToast } from '@/components/kit'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testids as testidsIn } from '../../../testing/testid'
import { OrganisationCreateView } from './organisation-create-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHOD is spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite stay real — they just push toasts — so the real success + onFieldErrors seam runs.
let createMock: MockInstance<typeof organisations.create>

const VALID_UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard: Vue's <router-view> host existed so
// onBeforeRouteLeave registered on a route record; here the route declares the guard.
const routes: Routes = [
  { path: 'organisations', component: Stub },
  { path: 'organisations/new', component: OrganisationCreateView, canDeactivate: [leaveGuard] },
  { path: 'organisations/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/organisations/new')
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

function field(root: Element, label: string) {
  const formField = [...root.querySelectorAll('.form-field')].find((f) =>
    text(f.querySelector('.form-field__label')!).startsWith(label),
  )
  if (!formField) throw new Error(`FormField not found for label: ${label}`)
  return formField
}

const input = (root: Element, label: string) =>
  field(root, label).querySelector('input') as HTMLInputElement

const { click, setValue, submit, navigate } = userActions(() => harness.fixture)

async function fillValid(root: Element) {
  await setValue(input(root, 'Namn'), 'Vasa skola')
  await setValue(input(root, 'Skolenhetskod'), 'SU-100')
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  createMock = vi.spyOn(organisations, 'create')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('OrganisationCreateView (UC-ORG-02 create)', () => {
  it('renders with an auto-generated UUID and the advanced section collapsed', async () => {
    const { root } = await mountView()

    // Advanced disclosure is closed by default (REQ-UX-01).
    const details = root.querySelector('details')
    expect(details).not.toBeNull()
    expect(details!.getAttribute('open')).toBeNull()

    // The id field carries a generated UUID v4.
    expect(input(root, 'Id').value).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
  })

  it('blocks submit with inline errors when required fields are empty; makes no API call', async () => {
    const { root } = await mountView()

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
    expect(text(root)).toContain('Skolenhetskod krävs.')
  })

  it('submits a single-item array and navigates to the new detail page on success', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = input(root, 'Id').value

    await fillValid(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(createMock).toHaveBeenCalledWith([
      { id: generatedId, displayName: 'Vasa skola', schoolUnitCode: 'SU-100' },
    ])
    expect(router.url).toBe(`/organisations/${generatedId}`)
  })

  it('clicking the Save button submits exactly once (no double submit)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    const save = [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Spara')
    await click(save!)

    // The Save button is type="submit"; the form's (submit) handler runs once —
    // there is no separate (save) binding that would fire a second time.
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('Enter in a field submits the form (REQ-UX-07/21)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    // Enter in a text input triggers the native form submit (jsdom does not synthesise it,
    // so the submit is dispatched, exactly as the Vue spec did).
    input(root, 'Namn').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    createMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    // Form-level error shows in the SaveBar; no navigation to detail.
    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/organisations/new')
    // The error toast was suppressed (onFieldErrors returned true).
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('blocks a manually-entered non-UUID id with an inline error and makes no API call', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await setValue(input(root, 'Id'), 'not-a-uuid')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Id måste vara ett giltigt UUID (v4).')
  })

  it('accepts a valid manually-entered UUID', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(input(root, 'Id'), VALID_UUID)
    await submit(root)

    expect(createMock).toHaveBeenCalledWith([
      { id: VALID_UUID, displayName: 'Vasa skola', schoolUnitCode: 'SU-100' },
    ])
  })
})

describe('OrganisationCreateView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from a clean (untouched) form', async () => {
    await mountView()
    await harness.navigateByUrl('/organisations')
    await settle(harness.fixture)
    expect(router.url).toBe('/organisations')
  })

  it('shows the confirm dialog when leaving a dirty form (navigation held)', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/organisations')

    // Navigation is held on the create route; the leave dialog is shown.
    expect(router.url).toBe('/organisations/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await fillValid(root)
    await navigate('/organisations')
    expect(document.body.textContent).toContain('Lämna utan att spara?')

    // Still one: the confirm is DANGER, so the dialog contributes NO primary.
    const leaveDialog = document.body.querySelector('.app-dialog__content')!
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(leaveDialog.querySelectorAll('.app-button--primary')).toHaveLength(0)
    const dialogButtons = Array.from(leaveDialog.querySelectorAll('button'))
    const confirm = dialogButtons.find((b) => b.textContent?.includes('Lämna'))
    expect(confirm!.classList.contains('app-button--danger')).toBe(true)
  })

  it('confirming the dialog completes the navigation', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/organisations')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/organisations')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/organisations')

    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/organisations/new')
  })

  it('closing the dialog without cancel (Escape/overlay) stays and re-arms the guard', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/organisations')
    expect(document.body.textContent).toContain('Lämna utan att spara?')

    // The Escape/overlay close path: the native <dialog> closes, AppDialog only sets
    // [(open)] = false — it does NOT emit cancel. The guard must treat this as "stay".
    // (Vue emitted `update:open` on the AppDialog component; here the <dialog> closes.)
    document.body.querySelector<HTMLDialogElement>('dialog.app-dialog__content')!.close()
    await settle(harness.fixture)
    // `settle` returns only because the close aborted the held navigation (else it would hang).

    // The held navigation was released as aborted — still on the create route.
    expect(router.url).toBe('/organisations/new')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')

    // No dangling state: a new navigation attempt re-opens the dialog.
    await navigate('/organisations')
    expect(router.url).toBe('/organisations/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    // The post-save navigation to detail happened without a leave dialog.
    expect(router.url).toMatch(/^\/organisations\/[0-9a-f-]{36}$/)
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). The full-set assertion pins document ORDER and
// also catches an id being ADDED without a decision.
// ---------------------------------------------------------------------------

describe('OrganisationCreateView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions', async () => {
    const { root } = await mountView()

    expect(testidsIn(root)).toEqual([
      'school-unit-form',
      'display-name',
      'school-unit-code',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
  })

  it('lands the field ids on the CONTROLS, not on FormField wrappers', async () => {
    const { root } = await mountView()

    for (const id of ['display-name', 'school-unit-code', 'record-id']) {
      expect(root.querySelector(`[data-testid="${id}"]`)!.tagName).toBe('INPUT')
    }
    expect(root.querySelector('[data-testid="school-unit-form"]')!.tagName).toBe('FORM')
    expect(root.querySelector('[data-testid="toggle-advanced"]')!.tagName).toBe('SUMMARY')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountView()

    // Before submit the errors are gated by `shownError`, so their ids are absent.
    expect(testidsIn(root)).not.toContain('display-name-error')

    await submit(root)

    expect(testidsIn(root)).toEqual([
      'school-unit-form',
      'display-name',
      'display-name-error',
      'school-unit-code',
      'school-unit-code-error',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="display-name-error"]')!)).toContain('Namn krävs.')
  })

  it('exposes record-id-error for the advanced id override', async () => {
    const { root } = await mountView()

    await setValue(input(root, 'Id'), 'not-a-uuid')
    await submit(root)

    expect(text(root.querySelector('[data-testid="record-id-error"]')!)).toContain(
      'Id måste vara ett giltigt UUID (v4).',
    )
  })

  it('exposes form-error for a server 400', async () => {
    createMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountView()

    expect(root.querySelector('[data-testid="form-error"]')).toBeNull()

    await fillValid(root)
    await submit(root)

    expect(text(root.querySelector('[data-testid="form-error"]')!)).toContain('Ogiltig referens.')
  })

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (a fallthrough
  // attribute dropped). The Angular equivalent is an id a control's host never received, so
  // besides the (vacuous here) Vue warning, every field id must sit on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountView()
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['display-name', 'school-unit-code', 'record-id']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
  })
})

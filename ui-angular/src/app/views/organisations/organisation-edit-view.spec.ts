import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, organisations } from '@/api'
import type { Organisation } from '@/api'
import { useToast } from '@/components/kit'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids as testidsIn } from '../../../testing/testid'
import { OrganisationEditView } from './organisation-edit-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3). presentError/performWrite stay real.
let getMock: MockInstance<typeof organisations.get>
let updateMock: MockInstance<typeof organisations.update>

// A loaded org carrying an EXTRA field beyond the two the form edits, plus meta —
// used to prove the PUT preserves unedited fields and strips meta (no data loss).
const LOADED = {
  id: 'abc-123',
  displayName: 'Vasa skola',
  schoolUnitCode: 'SU-100',
  parentOrganisation: { id: 'parent-1', displayName: 'Vasa kommun' },
  meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
} as unknown as Organisation

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host).
const routes: Routes = [
  { path: 'organisations', component: Stub },
  { path: 'organisations/:id/edit', component: OrganisationEditView, canDeactivate: [leaveGuard] },
  { path: 'organisations/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id = 'abc-123') {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/organisations/${id}/edit`)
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

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  getMock = vi.spyOn(organisations, 'get').mockResolvedValue({ ...LOADED })
  updateMock = vi.spyOn(organisations, 'update')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('OrganisationEditView (UC-ORG-03 edit)', () => {
  it('loads by route param and prefills both fields', async () => {
    const { root } = await mountAt('abc-123')

    expect(getMock).toHaveBeenCalledWith('abc-123')
    expect(input(root, 'Namn').value).toBe('Vasa skola')
    expect(input(root, 'Skolenhetskod').value).toBe('SU-100')
    // The id is shown read-only in the metadata section.
    expect(text(root)).toContain('abc-123')
  })

  it('shows a skeleton while loading', async () => {
    let resolve!: (o: Organisation) => void
    getMock.mockReturnValue(new Promise<Organisation>((r) => (resolve = r)))

    const { root } = await mountAt('abc-123')

    // Still loading: skeleton present, no form yet.
    expect(root.querySelector('.org-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolve({ ...LOADED })
    await settle(harness.fixture)
    expect(root.querySelector('.org-edit__skeleton')).toBeNull()
    expect(root.querySelector('form')).not.toBeNull()
  })

  it('renders the not-found fallback with a back link on load failure', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Skolenheten kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()

    await click(back!)
    expect(router.url).toBe('/organisations')
  })

  it('blocks save with an inline error when a required field is cleared; makes no API call', async () => {
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
  })

  it('saves ONE full object: unchanged id, preserved extra field, NO meta; then navigates to detail', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Vasa skola (ny)')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = updateMock.mock.calls[0][0]
    expect(sent).toHaveLength(1)
    const obj = sent[0] as unknown as Record<string, unknown>
    // (a) unchanged id
    expect(obj['id']).toBe('abc-123')
    // edited field applied
    expect(obj['displayName']).toBe('Vasa skola (ny)')
    expect(obj['schoolUnitCode']).toBe('SU-100')
    // (b) unedited server field preserved (no data loss)
    expect(obj['parentOrganisation']).toEqual({ id: 'parent-1', displayName: 'Vasa kommun' })
    // (c) no meta key (readOnly-on-write, stripped)
    expect('meta' in obj).toBe(false)

    expect(router.url).toBe('/organisations/abc-123')
  })

  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), 'Ändrat namn')
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/organisations/abc-123/edit')
    expect(useToast().toasts()).toHaveLength(0)
  })
})

// UC-X-04 — the CANONICAL stale-edit matrix, wired end-to-end on the reference edit view.
describe('OrganisationEditView — stale-edit protection (UC-X-04)', () => {
  const LOADED_V2 = {
    ...LOADED,
    displayName: 'Vasa skola (någon annans version)',
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' },
  } as unknown as Organisation

  /** The open dialog's content, scoped so the SaveBar's buttons cannot match. */
  function dialog() {
    return document.body.querySelector('.app-dialog__content')!
  }
  function dialogButton(label: string) {
    return [...dialog().querySelectorAll('button')].find((b) => text(b).includes(label))
  }

  it('sends the PUT with NO warning when meta.modified is unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Vasa skola (ny)')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    // The payload is exactly what it was before UC-X-04: full spread, meta stripped.
    const obj = updateMock.mock.calls[0][0][0] as unknown as Record<string, unknown>
    expect(obj['id']).toBe('abc-123')
    expect(obj['displayName']).toBe('Vasa skola (ny)')
    expect(obj['parentOrganisation']).toEqual({ id: 'parent-1', displayName: 'Vasa kommun' })
    expect('meta' in obj).toBe(false)
  })

  it('WARNS BEFORE the PUT when meta.modified changed, and sends nothing yet', async () => {
    // THE ACCEPTANCE CRITERION.
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
  })

  /**
   * D23 / UC-INF-74 phase 3 — StaleEditDialog's ids, and the COLLISION they avoid: SaveBar
   * owns bare `save`/`cancel`, so with the dialog open every one of these ids must resolve
   * to exactly ONE element across the WHOLE document.
   */
  it('names its three outcomes with ids that cannot collide with the SaveBar (D23 phase 3)', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    const everywhere = (id: string) => document.querySelectorAll(`[data-testid="${id}"]`).length

    expect(everywhere('stale-edit-dialog')).toBe(1)
    expect(everywhere('stale-edit-dialog-confirm')).toBe(1)
    expect(everywhere('stale-edit-dialog-cancel')).toBe(1)
    expect(everywhere('stale-edit-reload')).toBe(1)
    // The SaveBar's own ids are still singular — nothing this dialog added shadowed them.
    expect(everywhere('cancel')).toBe(1)
    expect(everywhere('save')).toBe(1)

    // The three outcomes are the three controls the component's header comment describes.
    const confirm = testid(document.body, 'stale-edit-dialog-confirm')
    expect(text(confirm)).toContain('Spara ändå')
    expect(confirm.classList).toContain('app-button--danger')
    expect(text(testid(document.body, 'stale-edit-dialog-cancel'))).toContain('Fortsätt redigera')
    expect(text(testid(document.body, 'stale-edit-reload'))).toContain('Läs in serverns version')

    // And the confirm really is the save-anyway path.
    await click(confirm)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('"save anyway" sends the PUT carrying the user’s edits', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const obj = updateMock.mock.calls[0][0][0] as unknown as Record<string, unknown>
    expect(obj['displayName']).toBe('Mitt namn')
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(router.url).toBe('/organisations/abc-123')
  })

  it('"reload" refreshes the form from the server and sends NO PUT', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    await click(dialogButton('Läs in serverns version')!)

    expect(updateMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    // The user's edit is gone; the server's version is in the field.
    expect(input(root, 'Namn').value).toBe('Vasa skola (någon annans version)')
  })

  it('cancelling keeps the edits and sends NO PUT', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    await click(dialogButton('Fortsätt redigera')!)

    expect(updateMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(input(root, 'Namn').value).toBe('Mitt namn')
  })

  it('a FAILED check aborts the save: no PUT, standard error toast, edits kept', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockRejectedValue(new Error('network'))
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(useToast().toasts()).toHaveLength(1)
    expect(useToast().toasts()[0].variant).toBe('error')
    expect(input(root, 'Namn').value).toBe('Mitt namn')
  })

  it('checks ONLY on save: a load-edit-save cycle costs exactly TWO entity GETs', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    // (1) the load.
    expect(getMock).toHaveBeenCalledTimes(1)

    // Typing — including several separate edits — adds NOTHING.
    await setValue(input(root, 'Namn'), 'A')
    await setValue(input(root, 'Namn'), 'AB')
    await setValue(input(root, 'Skolenhetskod'), 'SU-999')
    expect(getMock).toHaveBeenCalledTimes(1)

    // (2) the pre-save check, and only then the PUT.
    await submit(root)
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(getMock).toHaveBeenNthCalledWith(2, 'abc-123')
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('costs NO check for a submit that fails validation', async () => {
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), '')
    await submit(root)

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('keeps exactly ONE primary button on the screen while the warning is open (REQ-UX-18)', async () => {
    getMock.mockResolvedValueOnce({ ...LOADED }).mockResolvedValue(LOADED_V2)
    const { root } = await mountAt('abc-123')

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(input(root, 'Namn'), 'Mitt namn')
    await submit(root)
    expect(document.body.textContent).toContain('Posten har ändrats')

    // Still one: the confirm is DANGER (not a primary) and reload/cancel are quiet.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(dialog().querySelectorAll('.app-button--primary')).toHaveLength(0)
    expect(dialogButton('Spara ändå')!.classList).toContain('app-button--danger')
    expect(dialogButton('Läs in serverns version')!.classList).toContain('app-button--secondary')
    expect(dialogButton('Fortsätt redigera')!.classList).toContain('app-button--secondary')
  })
})

describe('OrganisationEditView — dirty-state guard (REQ-UX-11, useLeaveGuard)', () => {
  it('leaves freely from an unchanged (clean) form', async () => {
    await mountAt()
    await harness.navigateByUrl('/organisations')
    await settle(harness.fixture)
    expect(router.url).toBe('/organisations')
  })

  it('shows the confirm dialog when leaving an edited form (navigation held)', async () => {
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Ändrat namn')

    await navigate('/organisations')

    expect(router.url).toBe('/organisations/abc-123/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountAt()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(input(root, 'Namn'), 'Ändrat namn')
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
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Ändrat namn')

    await navigate('/organisations')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/organisations')
  })

  it('closing the dialog without cancel (Escape/overlay) stays and re-arms the guard', async () => {
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Ändrat namn')

    await navigate('/organisations')
    expect(document.body.textContent).toContain('Lämna utan att spara?')

    // The Escape/overlay close path: the native <dialog> closes and AppDialog only sets
    // [(open)] = false, without emitting cancel (Vue emitted `update:open` on AppDialog).
    document.body.querySelector<HTMLDialogElement>('dialog.app-dialog__content')!.close()
    await settle(harness.fixture)

    expect(router.url).toBe('/organisations/abc-123/edit')

    // No dangling state: a new navigation attempt re-opens the dialog.
    await navigate('/organisations')
    expect(router.url).toBe('/organisations/abc-123/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await setValue(input(root, 'Namn'), 'Ändrat namn')
    await submit(root)

    expect(router.url).toBe('/organisations/abc-123')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// A record another client wrote with NO name at all: `displayName` is declared but NOT
// required in organisation.schema.json, so the gateway accepts it and serves the key MISSING.
const NAMELESS = {
  id: 'no-name-1',
  schoolUnitCode: 'SU-999',
  meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
} as unknown as Organisation

describe('OrganisationEditView — record with no displayName (load tolerates, save does not)', () => {
  // REGRESSION: this whole screen used to render as a BLANK PAGE for this fixture (the
  // `.trim()` in `displayNameError` threw on the absent value and aborted the render).
  it('renders the form (NOT a blank screen), with an empty name field and the code prefilled', async () => {
    getMock.mockResolvedValue({ ...NAMELESS })
    const { root } = await mountAt('no-name-1')

    // The form rendered at all — the crash's most visible symptom was its absence.
    expect(root.querySelector('form')).not.toBeNull()
    expect(text(root.querySelector('.org-edit__title')!).trim()).toBe('Redigera skolenhet')
    expect(text(root).trim().length).toBeGreaterThan(0)

    // Empty, not "undefined" — the absent value must not be stringified into the box.
    expect(input(root, 'Namn').value).toBe('')
    expect(input(root, 'Skolenhetskod').value).toBe('SU-999')
  })

  // The load tolerance above must NOT become save tolerance (D5; see `displayNameError`).
  it('still BLOCKS save until a name is supplied, and makes no API call', async () => {
    getMock.mockResolvedValue({ ...NAMELESS })
    const { root } = await mountAt('no-name-1')

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
  })

  it('saves once a name is typed, sending the missing field filled in', async () => {
    getMock.mockResolvedValue({ ...NAMELESS })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('no-name-1')

    await setValue(input(root, 'Namn'), '  Namngiven skola  ')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const obj = updateMock.mock.calls[0][0][0] as unknown as Record<string, unknown>
    expect(obj['displayName']).toBe('Namngiven skola')
    expect(obj['id']).toBe('no-name-1')
    expect(router.url).toBe('/organisations/no-name-1')
  })

  // Guards the `?? ''` inside the `dirty` computed: a bare `!==` would report an UNTOUCHED
  // nameless form as dirty and ambush the user with the leave dialog.
  it('is NOT dirty on load: leaves freely without the confirm dialog', async () => {
    getMock.mockResolvedValue({ ...NAMELESS })
    await mountAt('no-name-1')

    await harness.navigateByUrl('/organisations')
    await settle(harness.fixture)

    expect(router.url).toBe('/organisations')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). Everything the edit form shares with create is
// asserted to the same literal string, so the near-duplicate forms cannot DRIFT.
// ---------------------------------------------------------------------------

describe('OrganisationEditView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions — matching the create form', async () => {
    const { root } = await mountAt('abc-123')

    expect(testidsIn(root)).toEqual([
      'school-unit-form',
      'display-name',
      'school-unit-code',
      // The id is read-only here (a <dd>, no Advanced disclosure) but answers to the
      // SAME id as the create form's editable override: same function, same name.
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="record-id"]')!).trim()).toBe('abc-123')
  })

  it('lands the field ids on the CONTROLS, not on FormField wrappers', async () => {
    const { root } = await mountAt()

    for (const id of ['display-name', 'school-unit-code']) {
      expect(root.querySelector(`[data-testid="${id}"]`)!.tagName).toBe('INPUT')
    }
    expect(root.querySelector('[data-testid="school-unit-form"]')!.tagName).toBe('FORM')
    expect(root.querySelector('[data-testid="record-id"]')!.tagName).toBe('DD')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountAt()

    expect(testidsIn(root)).not.toContain('display-name-error')

    await setValue(testid(root, 'display-name'), '')
    await setValue(testid(root, 'school-unit-code'), '')
    await submit(root)

    expect(testidsIn(root)).toEqual([
      'school-unit-form',
      'display-name',
      'display-name-error',
      'school-unit-code',
      'school-unit-code-error',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(testid(root, 'display-name-error'))).toContain('Namn krävs.')
  })

  it('exposes form-error for a server 400', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt()

    expect(root.querySelector('[data-testid="form-error"]')).toBeNull()

    await setValue(testid(root, 'display-name'), 'Nytt namn')
    await submit(root)

    expect(text(testid(root, 'form-error'))).toContain('Ogiltig referens.')
  })

  it('renders no phase-2a ids on the not-found fallback (no form, no SaveBar)', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(testidsIn(root)).toEqual([])
  })

  // Re-expressed: see the create spec. Vue's warning cannot occur; no console output at all
  // and every field id on its control is the Angular form of "no id dropped".
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountAt()
    await setValue(testid(root, 'display-name'), '')
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['display-name', 'school-unit-code']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
  })
})

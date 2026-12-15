import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, duties, organisations, persons } from '@/api'
import type { Duty, ListResponse, Organisation, Person } from '@/api'
import { SelectField, useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { dutySource } from '@/components/pickerSources'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testids } from '../../../testing/testid'
import { DutyCreateView } from './duty-create-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite stay real (they just push toasts), so the real success + onFieldErrors seam
// runs. `organisations.list` backs the dutyAt picker and `persons.list` the person picker
// (both fetch on open).
let createMock: MockInstance<typeof duties.create>
let orgListMock: MockInstance<typeof organisations.list>
let personListMock: MockInstance<typeof persons.list>
// The soft enrolment check reads the person on every pick; no enrolment by default.
let personGetMock: MockInstance<typeof persons.get>

const VALID_UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function org(id: string, displayName: string, schoolUnitCode: string): Organisation {
  return { id, displayName, schoolUnitCode }
}
function person(id: string, givenName: string, familyName: string): Person {
  return {
    id,
    givenName,
    familyName,
    civicNo: { value: '20120101-2380', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}
function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue: <router-view> host + onBeforeRouteLeave).
// Both pickers render a dependency-order create link when they come up empty.
const routes: Routes = [
  { path: 'duties', component: Stub },
  { path: 'duties/new', component: DutyCreateView, canDeactivate: [leaveGuard] },
  { path: 'duties/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
  { path: 'persons/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/duties/new')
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

const idInput = (root: Element) => field(root, 'Id').querySelector('input') as HTMLInputElement

const { click, setValue, submit, navigate } = userActions(() => harness.fixture)

/** VTU `findComponent(X)` inside `formField`: the component instance itself. */
function componentIn<T>(type: new (...args: never[]) => T, formField: Element): T {
  const match = harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((debug) => formField.contains(debug.nativeElement as Node))
  if (!match) throw new Error(`${type.name} not found in the field`)
  return match.componentInstance as T
}

/** Enum select: set SelectField's model, exactly as a user selection does. */
async function selectDutyRole(root: Element, value: string) {
  componentIn(SelectField, field(root, 'Roll')).value.set(value)
  await settle(harness.fixture)
}
/**
 * Selection shortcuts for the payload/validation cases — the full open/search/select
 * interaction against the REAL picker has its own test below (and the ReferencePicker spec
 * covers the control itself).
 */
async function selectDutyAt(root: Element, value: string) {
  componentIn(ReferencePicker, field(root, 'Skolenhet')).valueChange.emit(value)
  await settle(harness.fixture)
}
async function selectPerson(root: Element, value: string) {
  componentIn(ReferencePicker, field(root, 'Person')).valueChange.emit(value)
  await settle(harness.fixture)
}

/**
 * Every required field EXCEPT `person` — required too since UC-INF-27. Leaves the form
 * INVALID on purpose, for the tests that prove `person` gates Save.
 */
async function fillAllButPerson(root: Element) {
  await selectDutyAt(root, 'org-1')
  await selectDutyRole(root, 'Lärare')
}

/** All three required fields (the normal, complete case). */
async function fillValid(root: Element) {
  await fillAllButPerson(root)
  await selectPerson(root, 'p-1')
}

/** The single Duty object of the Nth `duties.create` call. */
function sentDuty(n = 0): Duty {
  const items = createMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  createMock = vi.spyOn(duties, 'create')
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
  personListMock = vi
    .spyOn(persons, 'list')
    .mockResolvedValue(page([person('p-1', 'Anna', 'Andersson')]))
  personGetMock = vi.spyOn(persons, 'get').mockResolvedValue(person('p-1', 'Anna', 'Andersson'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('DutyCreateView (UC-DUT-02 create)', () => {
  it('renders with an auto-generated UUID and the advanced section collapsed', async () => {
    const { root } = await mountView()

    // Advanced disclosure is closed by default (REQ-UX-01).
    const details = root.querySelector('details')
    expect(details).not.toBeNull()
    expect(details!.getAttribute('open')).toBeNull()

    // The id field carries a generated UUID v4.
    expect(idInput(root).value).toMatch(UUID_V4)
  })

  // THE ACCEPTANCE CRITERION: one POST /duties, a `duties` array of exactly one,
  // carrying the generated id, both ObjectReferences and the exact enum literal.
  it('submits a single-item array with the generated id, both references and the exact enum literal', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = idInput(root).value

    await fillValid(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    const sent = sentDuty()
    expect(sent.id).toBe(generatedId)
    expect(sent.dutyAt).toEqual({ id: 'org-1' })
    expect(sent.person).toEqual({ id: 'p-1' })
    // The VALUE stays the exact contract literal (REQ-UX-13), not a label.
    expect(sent.dutyRole).toBe('Lärare')

    expect(router.url).toBe(`/duties/${generatedId}`)
  })

  // THE EASY MISTAKE: `meta` is readOnly and server-owned, so it must NOT be sent — `Group`
  // is the ONE exception (C9/C10), so it is not the pattern to copy.
  it('sends NO `meta` key (unlike Group, which sends an inert one for conformance)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    const sent = sentDuty()
    expect('meta' in sent).toBe(false)
    expect(Object.keys(sent).sort()).toEqual(['dutyAt', 'dutyRole', 'id', 'person'])
  })

  // UC-INF-27: `person` is REQUIRED by duty.schema.json (C9). The "never {id: ''}, never
  // null" half of the old claim is still load-bearing and is asserted here.
  it('ALWAYS sends `person` as a bare ObjectReference (never absent, never {id: ""}, never null)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    const sent = sentDuty()
    expect('person' in sent).toBe(true)
    expect(sent.person).toEqual({ id: 'p-1' })
    expect(sent.person).not.toBeNull()
    expect(Object.keys(sent).sort()).toEqual(['dutyAt', 'dutyRole', 'id', 'person'])
  })

  it('blocks submit with inline errors when the required fields are empty; makes no API call', async () => {
    const { root } = await mountView()

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolenhet krävs.')
    expect(text(root)).toContain('Roll krävs.')
    // `person` joined the required list in UC-INF-27 (duty.schema.json — C9).
    expect(text(root)).toContain('Person krävs.')
  })

  it('blocks submit when dutyAt is missing (REQ-VAL-01)', async () => {
    const { root } = await mountView()

    await selectDutyRole(root, 'Lärare')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Skolenhet'))).toContain('Skolenhet krävs.')
  })

  it('blocks submit when dutyRole is missing (REQ-VAL-01)', async () => {
    const { root } = await mountView()

    await selectDutyAt(root, 'org-1')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Roll'))).toContain('Roll krävs.')
  })

  it('picks the organisation and the person from the real pickers', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    // Nothing is fetched before a picker is opened.
    expect(orgListMock).not.toHaveBeenCalled()
    expect(personListMock).not.toHaveBeenCalled()

    await click(field(root, 'Skolenhet').querySelector('.reference-picker__trigger')!)
    const orgOptions = field(root, 'Skolenhet').querySelectorAll('.reference-picker__item')
    expect(orgOptions).toHaveLength(1)
    expect(text(orgOptions[0])).toContain('Vasa skola')
    await click(orgOptions[0])

    await click(field(root, 'Person').querySelector('.reference-picker__trigger')!)
    const personOptions = field(root, 'Person').querySelectorAll('.reference-picker__item')
    expect(personOptions).toHaveLength(1)
    expect(text(personOptions[0])).toContain('Anna Andersson')
    await click(personOptions[0])

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    const sent = sentDuty()
    expect(sent.dutyAt).toEqual({ id: 'org-1' })
    expect(sent.person).toEqual({ id: 'p-1' })
    expect(sent.dutyRole).toBe('Rektor')
  })

  it('clicking the Save button submits exactly once (no double submit)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    const save = [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Spara')
    await click(save!)

    // The Save button is type="submit"; the form's (submit) handler runs once — there is
    // no separate (save) binding that would fire a second time.
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('Enter in a field submits the form exactly once (REQ-UX-07/21)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    // Enter in a text input triggers the native form submit (jsdom has no implicit
    // submission, so the submit is dispatched too, as the Vue spec did).
    idInput(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('blocks a manually-entered non-UUID id with an inline error and makes no API call', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await setValue(idInput(root), 'not-a-uuid')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Id måste vara ett giltigt UUID (v4).')
  })

  it('accepts a valid manually-entered UUID', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(idInput(root), VALID_UUID)
    await submit(root)

    expect(sentDuty().id).toBe(VALID_UUID)
  })
})

// The REQUIRED `person` (UC-INF-27) — replaces "the optional person nudge". A missing
// person is still surfaced where the user can act on it, and never passes silently.
describe('DutyCreateView — the required person (UC-INF-27)', () => {
  const OLD_NUDGE = 'Ingen person är vald.'

  it('renders NO soft nudge for a missing person — nothing warns instead of blocking', async () => {
    const { root } = await mountView()

    await selectDutyAt(root, 'org-1')

    expect(root.querySelector('.duty-create__warning')).toBeNull()
    expect(text(root)).not.toContain(OLD_NUDGE)
  })

  it('shows a BLOCKING field error once the person picker has been touched and left empty', async () => {
    const { root } = await mountView()

    // Pick then unpick: the picker's own clear control is how a mis-pick is corrected,
    // and it leaves the field invalid exactly as clearing `dutyAt` does.
    await selectPerson(root, 'p-1')
    await selectPerson(root, '')

    const error = field(root, 'Person').querySelector('.form-field__error')
    expect(error).not.toBeNull()
    expect(text(error!)).toContain('Person krävs.')
  })

  it('clears the error as soon as a person is picked', async () => {
    const { root } = await mountView()

    await fillAllButPerson(root)
    await submit(root)
    expect(field(root, 'Person').querySelector('.form-field__error')).not.toBeNull()

    await selectPerson(root, 'p-1')

    expect(field(root, 'Person').querySelector('.form-field__error')).toBeNull()
  })

  it('BLOCKS the submit when no person is picked: no API call, and the user stays put', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillAllButPerson(root)
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Person'))).toContain('Person krävs.')
    expect(router.url).toBe('/duties/new')
  })

  it('keeps ONE primary on the screen with the blocking error shown (REQ-UX-18)', async () => {
    const { root } = await mountView()

    await fillAllButPerson(root)
    await submit(root)

    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })
})

// The 400 acceptance criterion: the gateway's error body carries NO field information, so
// the message is rendered in the SaveBar and NOT attributed to a field by guessing.
describe('DutyCreateView — server 400 on a reference (UC-X-01 seam)', () => {
  it("renders the server's message as a form-level error and does not navigate (toast suppressed)", async () => {
    createMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Person hittades inte.' }),
    )
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Person hittades inte.')
    // Vue: push not called with duty-detail, route still duty-create.
    expect(router.url).toBe('/duties/new')
    // The error toast was suppressed (onFieldErrors returned true).
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('does NOT fabricate a per-field error from the message text', async () => {
    createMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Person hittades inte.' }),
    )
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    // The word "Person" in the server message must not become a person-field error.
    expect(field(root, 'Person').querySelector('.form-field__error')).toBeNull()
    expect(field(root, 'Skolenhet').querySelector('.form-field__error')).toBeNull()
  })
})

describe('DutyCreateView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from a clean (untouched) form', async () => {
    await mountView()
    await harness.navigateByUrl('/duties')
    await settle(harness.fixture)
    expect(router.url).toBe('/duties')
  })

  it('shows the confirm dialog when leaving a dirty form (navigation held)', async () => {
    const { root } = await mountView()
    await selectDutyRole(root, 'Lärare')

    await navigate('/duties')

    expect(router.url).toBe('/duties/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await selectDutyRole(root, 'Lärare')
    await navigate('/duties')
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
    await selectDutyRole(root, 'Lärare')

    await navigate('/duties')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/duties')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountView()
    await selectDutyRole(root, 'Lärare')

    await navigate('/duties')

    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/duties/new')
    // Vue: `findComponent(AppDialog).exists()` — the dialog component is still mounted
    // (closed, its body destroyed), i.e. the view was not torn down.
    expect(root.querySelector('app-dialog')).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = idInput(root).value
    await fillValid(root)
    await submit(root)

    expect(router.url).toBe(`/duties/${generatedId}`)
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// The duty picker's dependency-order empty state points at the real create route.
describe('dutySource prerequisite (UC-DUT-02 wiring)', () => {
  it('links the duty picker prerequisite at the duty-create route', () => {
    // Re-expressed: Vue named the route ('duty-create'); Angular routes have no names, so
    // `createRoute` is the duty-create route's PATH (00 §5).
    expect(dutySource().emptyPrerequisite?.createRoute).toBe('/duties/new')
    // The label is no longer the "go to the list" stopgap.
    expect(dutySource().emptyPrerequisite?.createLabelKey).toBe('picker.create.duty')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). The element each id LANDS on is asserted rather
// than assumed: the pickers and the select receive theirs from the enclosing FormField.
// ---------------------------------------------------------------------------

describe('DutyCreateView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions', async () => {
    const { root } = await mountView()

    expect(testids(root)).toEqual([
      'duty-form',
      'duty-at',
      'duty-role',
      'person',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
  })

  it('lands each id on the CONTROL the test drives, not on a FormField wrapper', async () => {
    const { root } = await mountView()

    const get = (id: string) => root.querySelector(`[data-testid="${id}"]`)!
    // ReferencePicker puts it on its combobox input…
    expect(get('duty-at').getAttribute('role')).toBe('combobox')
    expect(get('person').getAttribute('role')).toBe('combobox')
    // …and SelectField on its trigger, which is also a combobox.
    expect(get('duty-role').getAttribute('role')).toBe('combobox')
    expect(get('record-id').tagName).toBe('INPUT')
    expect(get('duty-form').tagName).toBe('FORM')
    expect(get('toggle-advanced').tagName).toBe('SUMMARY')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountView()

    expect(testids(root)).not.toContain('duty-at-error')

    await submit(root)

    expect(testids(root)).toEqual([
      'duty-form',
      'duty-at',
      'duty-at-error',
      'duty-role',
      'duty-role-error',
      'person',
      'person-error',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="person-error"]')!)).toContain('Person krävs.')
  })

  it('exposes record-id-error for the advanced id override', async () => {
    const { root } = await mountView()

    await setValue(idInput(root), 'not-a-uuid')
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

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (an attribute
  // discarded by a component). Angular has no fallthrough attributes; the equivalent failure
  // is an id the control never received. So: nothing logged at all, and every field id sits
  // on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountView()
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['duty-at', 'person', 'record-id']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(root.querySelector('button[data-testid="duty-role"]')).not.toBeNull()
  })
})

describe('DutyCreateView — soft enrolment warning (client-side only)', () => {
  it('warns but still saves when the picked person has an active enrolment', async () => {
    personGetMock.mockResolvedValue({
      ...person('p-1', 'Anna', 'Andersson'),
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 9 }],
    })
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    expect(testids(root)).not.toContain('person-enrolled-warning')

    await fillValid(root)
    expect(personGetMock).toHaveBeenCalledWith('p-1')
    expect(testids(root)).toContain('person-enrolled-warning')

    await submit(root)
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('stays silent for a cancelled enrolment, and when the person read fails', async () => {
    personGetMock.mockResolvedValueOnce({
      ...person('p-1', 'Anna', 'Andersson'),
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'FS', cancelled: true }],
    })
    const { root } = await mountView()
    await selectPerson(root, 'p-1')
    expect(testids(root)).not.toContain('person-enrolled-warning')

    personGetMock.mockRejectedValueOnce(new Error('boom'))
    await selectPerson(root, 'p-2')
    expect(testids(root)).not.toContain('person-enrolled-warning')
  })
})

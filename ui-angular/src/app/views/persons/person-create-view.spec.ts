import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, organisations, persons } from '@/api'
import type { Person } from '@/api'
import { SelectField, useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { PersonCreateView } from './person-create-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). performWrite /
// presentError stay real (they just push toasts), exercising the success + onFieldErrors
// seam. organisations.list is spied too — the enroledAt ReferencePicker calls it when its
// dropdown opens (UC-X-01).
let createMock: MockInstance<typeof persons.create>
let orgListMock: MockInstance<typeof organisations.list>

// A personnummer with a correct Luhn control digit (no soft warning).
const VALID_PNR = '198112189876'

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue: <router-view> host + onBeforeRouteLeave).
const routes: Routes = [
  { path: 'persons', component: Stub },
  { path: 'persons/new', component: PersonCreateView, canDeactivate: [leaveGuard] },
  { path: 'persons/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/persons/new')
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

// A FormField located by its (start-of) label text.
function field(root: Element, label: string) {
  const formField = [...root.querySelectorAll('.form-field')].find((f) =>
    text(f.querySelector('.form-field__label')!).startsWith(label),
  )
  if (!formField) throw new Error(`FormField not found for label: ${label}`)
  return formField
}

const input = (root: Element, label: string) =>
  field(root, label).querySelector('input') as HTMLInputElement

/** The single EPPN input — a plain required FormField (ONE EPPN per person). */
const eppnInput = (root: Element) => input(root, 'EPPN')

function buttonByText(root: Element, label: string) {
  return [...root.querySelectorAll('button')].find((b) => text(b).includes(label))
}

const { click, setValue, submit, navigate } = userActions(() => harness.fixture)

/** VTU `setValue(bool)` on a checkbox: set `checked`, fire `change`. */
async function setChecked(el: Element, checked: boolean) {
  ;(el as HTMLInputElement).checked = checked
  el.dispatchEvent(new Event('change'))
  await settle(harness.fixture)
}

async function blur(el: Element) {
  el.dispatchEvent(new Event('blur'))
  await settle(harness.fixture)
}

/**
 * VTU `findComponent(X).vm.$emit('update:modelValue', v)` on the control inside `formField`:
 * the component instance's own value output fires, exactly as a user selection would.
 */
function componentIn<T>(type: new (...args: never[]) => T, formField: Element): T {
  const match = harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((debug) => formField.contains(debug.nativeElement as Node))
  if (!match) throw new Error(`${type.name} not found in the field`)
  return match.componentInstance as T
}

async function selectIn(formField: Element, value: string) {
  componentIn(SelectField, formField).value.set(value)
  await settle(harness.fixture)
}

// Fill the minimum required valid form (one EPPN, valid personnummer, SE/Ingen
// defaults left intact).
async function fillValid(root: Element) {
  await setValue(input(root, 'Förnamn'), 'Anna')
  await setValue(input(root, 'Efternamn'), 'Andersson')
  await setValue(eppnInput(root), 'anna@skola.se')
  await setValue(input(root, 'Nummer'), VALID_PNR)
}

/** The single Person of the Nth `persons.create` call. */
function created(n = 0): Person {
  return createMock.mock.calls[n][0][0]
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  createMock = vi.spyOn(persons, 'create')
  orgListMock = vi.spyOn(organisations, 'list')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PersonCreateView (UC-PER-03) — required fields & shape', () => {
  it('renders with an auto-generated UUID and the advanced section collapsed', async () => {
    const { root } = await mountView()

    const details = root.querySelector('details')!
    expect(details.getAttribute('open')).toBeNull()

    expect(input(root, 'Id').value).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
  })

  it('blocks submit with inline errors when required fields are empty; makes no API call', async () => {
    const { root } = await mountView()

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Förnamn krävs.')
    expect(text(root)).toContain('Efternamn krävs.')
    expect(text(root)).toContain('EPPN krävs.')
    expect(text(root)).toContain('Personnummer krävs.')
  })

  it('submits a single-item array with the correct shape and navigates to detail', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = input(root, 'Id').value
    await fillValid(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(createMock).toHaveBeenCalledWith([
      {
        id: generatedId,
        givenName: 'Anna',
        familyName: 'Andersson',
        eduPersonPrincipalNames: ['anna@skola.se'],
        civicNo: { value: VALID_PNR, nationality: 'SE' },
        securityMarking: 'Ingen',
      },
    ])
    // No empty optionals leaked into the payload.
    expect(created()).not.toHaveProperty('middleName')
    expect(created()).not.toHaveProperty('emails')
    expect(router.url).toBe(`/persons/${generatedId}`)
  })

  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    createMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/persons/new')
    expect(useToast().toasts()).toHaveLength(0)
  })
})

// ONE EPPN per person (product rule): the multi-row editor is gone, so there is
// exactly one input and no add/remove affordance.
describe('PersonCreateView (UC-PER-03) — single EPPN', () => {
  it('renders exactly ONE EPPN input and no add/remove controls', async () => {
    const { root } = await mountView()

    const eppnFields = [...root.querySelectorAll('.form-field')].filter((f) =>
      text(f.querySelector('.form-field__label')!).startsWith('EPPN'),
    )
    expect(eppnFields).toHaveLength(1)
    expect(eppnFields[0].querySelectorAll('input')).toHaveLength(1)
    // No row affordances remain anywhere on the form.
    expect(buttonByText(root, 'Lägg till EPPN')).toBeUndefined()
    expect(
      [...root.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === 'Ta bort EPPN',
      ),
    ).toBeUndefined()
  })

  it('submits the one EPPN as a one-element ARRAY (the wire field stays string[])', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().eduPersonPrincipalNames).toEqual(['anna@skola.se'])
  })

  it('trims the typed EPPN before sending it', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(eppnInput(root), '  anna@skola.se  ')
    await submit(root)

    expect(created().eduPersonPrincipalNames).toEqual(['anna@skola.se'])
  })

  it('blocks submit on a blank EPPN with the reworded required error; no API call', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await setValue(eppnInput(root), '   ')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN krävs.')
  })

  it('blocks submit on a malformed EPPN with the format error; no API call', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await setValue(eppnInput(root), 'anna.skola.se')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN måste ha formen namn@domän.tld')
  })

  // EPPN length (REQ-VAL-01): max 64 characters, a BLOCKING error. 65 chars blocks, 64 does not.
  it('blocks submit on an EPPN longer than 64 characters; no API call', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await setValue(eppnInput(root), 'a'.repeat(56) + '@skola.se') // 65 characters
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN får vara högst 64 tecken.')
  })

  it('accepts an EPPN of exactly 64 characters', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    const maxLength = 'a'.repeat(55) + '@skola.se' // 64 characters

    await fillValid(root)
    await setValue(eppnInput(root), maxLength)
    await submit(root)

    expect(created().eduPersonPrincipalNames).toEqual([maxLength])
  })
})

describe('PersonCreateView (UC-PER-03) — email rows', () => {
  async function addEmailRow(root: Element) {
    await click(buttonByText(root, 'Lägg till e-postadress')!)
  }
  async function setEmailType(root: Element, value: string) {
    await selectIn(field(root, 'Typ'), value)
  }

  it('blocks a present email row with a value but no type', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await addEmailRow(root)
    await setValue(input(root, 'E-postadress'), 'anna@privat.se')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Typ krävs.')
  })

  it('blocks a badly-formatted email address', async () => {
    const { root } = await mountView()

    await fillValid(root)
    await addEmailRow(root)
    await setValue(input(root, 'E-postadress'), 'not-an-email')
    await setEmailType(root, 'Privat')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Ogiltig e-postadress.')
  })

  it('includes a valid email row (exact enum literal) in the payload', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addEmailRow(root)
    await setValue(input(root, 'E-postadress'), 'anna@privat.se')
    await setEmailType(root, 'Privat')
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().emails).toEqual([{ value: 'anna@privat.se', type: 'Privat' }])
  })

  it('omits emails entirely when there are no rows', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(created()).not.toHaveProperty('emails')
  })
})

describe('PersonCreateView (UC-PER-03/05) — enrolments created with the person', () => {
  function fieldsByLabel(root: Element, label: string) {
    return [...root.querySelectorAll('.form-field')].filter((f) =>
      text(f.querySelector('.form-field__label')!).startsWith(label),
    )
  }
  // Selection shortcuts: fire each control's own value output — the full open/search/select
  // interaction is covered by the ReferencePicker and SelectField specs.
  async function selectEnroledAt(root: Element, value: string, n = 0) {
    componentIn(ReferencePicker, fieldsByLabel(root, 'Skolenhet')[n]).valueChange.emit(value)
    await settle(harness.fixture)
  }
  async function selectSchoolType(root: Element, value: string, n = 0) {
    await selectIn(fieldsByLabel(root, 'Skolform')[n], value)
  }
  function schoolYearInput(root: Element, n = 0) {
    return fieldsByLabel(root, 'Årskurs')[n].querySelector('input')!
  }
  function educationCodeInput(root: Element, n = 0) {
    return fieldsByLabel(root, 'Studievägskod')[n].querySelector('input')!
  }
  async function addEnrolment(root: Element) {
    await click(buttonByText(root, 'Lägg till inskrivning')!)
  }

  it('starts with no enrolment rows and no cancelled toggle', async () => {
    const { root } = await mountView()
    expect(root.querySelectorAll('[data-testid="enrolment-row"]')).toHaveLength(0)
    await addEnrolment(root)
    expect(root.querySelectorAll('[data-testid="enrolment-row"]')).toHaveLength(1)
    expect(root.querySelector('[data-testid="enrolment-cancelled"]')).toBeNull()
    expect(root.querySelector('[data-testid="specification"]')).toBeNull()
    // The picker loads organisations on open, not on mount.
    expect(orgListMock).not.toHaveBeenCalled()
  })

  it('sends the enrolments in the SAME POST as the person', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root)

    await addEnrolment(root)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GR')
    await setValue(schoolYearInput(root), '7')

    await addEnrolment(root)
    await selectEnroledAt(root, 'org-2', 1)
    await selectSchoolType(root, 'GY', 1)
    // Only the GY row shows an education code field, so it is the first one.
    await setValue(educationCodeInput(root, 0), 'NA')

    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().enrolments).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 },
      { enroledAt: { id: 'org-2' }, schoolType: 'GY', educationCode: 'NA' },
    ])
  })

  it('omits the key when no enrolment is added, and prunes a fully empty row', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root)
    await addEnrolment(root)

    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created()).not.toHaveProperty('enrolments')
  })

  it('BLOCKS submit when a started row has no school unit or school type', async () => {
    const { root } = await mountView()
    await fillValid(root)
    await addEnrolment(root)
    await selectSchoolType(root, 'FS') // no school unit
    await addEnrolment(root)
    await selectEnroledAt(root, 'org-1', 1) // no school type

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolenhet krävs.')
    expect(text(root)).toContain('Skolform krävs.')
  })

  it('BLOCKS submit on the schema conditionals: GR needs a school year, GY an education code', async () => {
    const { root } = await mountView()
    await fillValid(root)
    await addEnrolment(root)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GR')
    await addEnrolment(root)
    await selectEnroledAt(root, 'org-2', 1)
    await selectSchoolType(root, 'GY', 1)

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Årskurs krävs för den valda skolformen.')
    expect(text(root)).toContain('Studievägskod krävs för den valda skolformen.')
  })

  it('shows the school year ONLY for GR and the education code ONLY for GY', async () => {
    const { root } = await mountView()
    await addEnrolment(root)
    expect(fieldsByLabel(root, 'Årskurs')).toHaveLength(0)
    expect(fieldsByLabel(root, 'Studievägskod')).toHaveLength(0)

    await selectSchoolType(root, 'GR')
    expect(fieldsByLabel(root, 'Årskurs')).toHaveLength(1)
    expect(fieldsByLabel(root, 'Studievägskod')).toHaveLength(0)

    await selectSchoolType(root, 'GY')
    expect(fieldsByLabel(root, 'Årskurs')).toHaveLength(0)
    expect(fieldsByLabel(root, 'Studievägskod')).toHaveLength(1)

    await selectSchoolType(root, 'FS')
    expect(fieldsByLabel(root, 'Årskurs')).toHaveLength(0)
    expect(fieldsByLabel(root, 'Studievägskod')).toHaveLength(0)
  })

  it('drops a value typed into a field that the school type then hides', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root)
    await addEnrolment(root)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GR')
    await setValue(schoolYearInput(root), '11') // out of range — but about to be hidden
    await selectSchoolType(root, 'FS')

    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().enrolments).toEqual([{ enroledAt: { id: 'org-1' }, schoolType: 'FS' }])
  })

  it('makes the form dirty once an enrolment row is added', async () => {
    const { root } = await mountView()
    await addEnrolment(root)
    await navigate('/persons')
    // The leave guard holds navigation and opens its dialog.
    expect(router.url).toBe('/persons/new')
  })
})

describe('PersonCreateView (UC-PER-03) — personnummer soft warning', () => {
  it('shows a NON-blocking warning for an invalid checksum but still submits', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await setValue(input(root, 'Förnamn'), 'Anna')
    await setValue(input(root, 'Efternamn'), 'Andersson')
    await setValue(eppnInput(root), 'anna@skola.se')
    // Right length/format, wrong control digit.
    const civic = input(root, 'Nummer')
    await setValue(civic, '198112189875')
    await blur(civic)

    expect(text(root)).toContain('Kontrollera personnumret')

    await submit(root)

    // The warning never gates submit — the API is still called.
    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().civicNo.value).toBe('198112189875')
  })

  it('BLOCKS submit when the number contains a "+" (digits, "-" and "TF" only)', async () => {
    const { root } = await mountView()

    await setValue(input(root, 'Förnamn'), 'Anna')
    await setValue(input(root, 'Efternamn'), 'Andersson')
    await setValue(eppnInput(root), 'anna@skola.se')
    const civic = input(root, 'Nummer')
    await setValue(civic, '19811218+9876')
    await blur(civic)

    expect(text(root)).toContain('Personnumret får bara innehålla siffror, "-" och "TF".')
    expect(root.querySelector('[data-testid="civic-no-warning"]')).toBeNull()

    await submit(root)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('accepts a "-" but strips it before sending', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root)
    await setValue(input(root, 'Nummer'), '19811218-9876')

    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().civicNo.value).toBe('198112189876')
  })

  it('shows no warning for a TF-number', async () => {
    const { root } = await mountView()
    const civic = input(root, 'Nummer')

    await setValue(civic, '20100101TF01')
    await blur(civic)
    expect(text(root)).not.toContain('Kontrollera personnumret')
  })

  it('shows no warning for valid 10- and 12-digit forms', async () => {
    const { root } = await mountView()
    const civic = input(root, 'Nummer')

    await setValue(civic, '8112189876')
    await blur(civic)
    expect(text(root)).not.toContain('Kontrollera personnumret')

    await setValue(civic, '198112189876')
    await blur(civic)
    expect(text(root)).not.toContain('Kontrollera personnumret')
  })
})

// ---------------------------------------------------------------------------
// D25 — nationality: the EMPTY case sends 'SE'; the FORMAT rule is unchanged. These assert
// the WIRE VALUE, not merely that the save went through.
// ---------------------------------------------------------------------------
describe('PersonCreateView (UC-PER-03) — nationality empty case (D25)', () => {
  const nationalityInput = (root: Element) => input(root, 'Nationalitet')

  it("sends nationality 'SE' when the field is CLEARED (not '', not absent)", async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(nationalityInput(root), '')
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created().civicNo.nationality).toBe('SE')
    // The key is really there with that value — an omitted key would also be schema-legal
    // but is NOT what D25 ruled.
    expect('nationality' in created().civicNo).toBe(true)
  })

  it("sends 'SE' for a WHITESPACE-ONLY nationality (the field is trimmed first)", async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(nationalityInput(root), '   ')
    await submit(root)

    expect(created().civicNo.nationality).toBe('SE')
  })

  // 'SE' appears at payload assembly, NOT in the field: a snap-back is pinned out here.
  it('leaves the cleared input VISIBLY EMPTY and shows no error (no snap-back to SE)', async () => {
    const { root } = await mountView()

    await fillValid(root)
    const nationality = nationalityInput(root)
    await setValue(nationality, '')
    await blur(nationality)

    expect(nationality.value).toBe('')
    expect(text(root)).not.toContain('Nationalitet måste vara')
  })

  // D25 narrowed the EMPTY case only; these guard the rest of the predicate.
  it.each(['X', 'SWE', 'S1', '  X  '])(
    'still BLOCKS the non-empty malformed nationality %j; no API call',
    async (bad) => {
      const { root } = await mountView()

      await fillValid(root)
      await setValue(nationalityInput(root), bad)
      await submit(root)

      expect(createMock).not.toHaveBeenCalled()
      expect(text(root)).toContain('Nationalitet måste vara en ISO 3166-1 alfa-2-kod')
    },
  )

  it("sends a typed non-empty nationality AS TYPED — 'SE' is only the empty-case default", async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await setValue(nationalityInput(root), 'NO')
    await submit(root)

    expect(created().civicNo.nationality).toBe('NO')
  })
})

describe('PersonCreateView (UC-PER-03) — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from a clean (untouched) form', async () => {
    await mountView()
    await harness.navigateByUrl('/persons')
    await settle(harness.fixture)
    expect(router.url).toBe('/persons')
  })

  it('shows the confirm dialog when leaving a dirty form (navigation held)', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/persons')

    expect(router.url).toBe('/persons/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted in the state that can actually break it: the
  // leave dialog OPEN on top of the SaveBar, i.e. two action clusters at once.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await fillValid(root)
    await navigate('/persons')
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

    await navigate('/persons')
    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/persons')
  })

  it('closing the dialog without cancel (Escape/overlay) stays and re-arms the guard', async () => {
    const { root } = await mountView()
    await fillValid(root)

    await navigate('/persons')

    // Vue emitted `update:open` on the AppDialog; here the native <dialog> closes, which
    // sets [(open)] false WITHOUT a cancel — the guard must treat it as "stay".
    document.body.querySelector<HTMLDialogElement>('dialog.app-dialog__content')!.close()
    await settle(harness.fixture)
    expect(router.url).toBe('/persons/new')

    await navigate('/persons')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(router.url).toMatch(/^\/persons\/[0-9a-f-]{36}$/)
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2b-ii). Email rows are anonymous value objects (no
// `id` in email.schema.json), so the row id is the bare, repeated, unsuffixed `email-row`.
// The anti-reversion pin below is correct HERE and would be wrong in the activity forms,
// whose rows are keyed by a referenced record's UUID.
// ---------------------------------------------------------------------------

/** Add one email row per address and fill it, so repetition is real. */
async function addEmails(root: Element, addresses: string[]) {
  for (let i = 0; i < addresses.length; i++) {
    await click(testid(root, 'add-email'))
  }
  const rows = root.querySelectorAll('[data-testid="email-row"]')
  for (const [index, address] of addresses.entries()) {
    await setValue(rows[index].querySelector('[data-testid="email-value"]')!, address)
  }
}

/** The address currently typed into the Nth email row, reached the documented way. */
function emailRowAddress(root: Element, n: number): string {
  const row = root.querySelectorAll('[data-testid="email-row"]')[n]
  return row.querySelector<HTMLInputElement>('[data-testid="email-value"]')!.value
}

describe('PersonCreateView data-testid (D23 / UC-INF-74 phase 2b-ii)', () => {
  it('names the form and every singleton field, with no rows yet', async () => {
    const { root } = await mountView()

    expect(testids(root)).toEqual([
      'person-form',
      'given-name',
      'middle-name',
      'family-name',
      'eppn',
      'civic-no',
      'nationality',
      'add-email',
      'add-enrolment',
      'security-marking',
      'toggle-advanced',
      'record-id',
      'add-external-identifier',
      // `save`, `cancel` and (when it renders) `form-error` come from SaveBar itself.
      'cancel',
      'save',
    ])
  })

  it('lands each id on the CONTROL a test drives, never on a FormField layout wrapper', async () => {
    const { root } = await mountView()

    expect(root.querySelectorAll('.form-field[data-testid]')).toHaveLength(0)

    expect(testid(root, 'person-form').tagName).toBe('FORM')
    expect(testid(root, 'given-name').tagName).toBe('INPUT')
    expect(testid(root, 'middle-name').tagName).toBe('INPUT')
    expect(testid(root, 'family-name').tagName).toBe('INPUT')
    expect(testid(root, 'eppn').tagName).toBe('INPUT')
    expect(testid(root, 'civic-no').tagName).toBe('INPUT')
    expect(testid(root, 'nationality').tagName).toBe('INPUT')
    expect(testid(root, 'security-marking').getAttribute('role')).toBe('combobox')
    expect(testid(root, 'toggle-advanced').tagName).toBe('SUMMARY')
    expect(testid(root, 'record-id').tagName).toBe('INPUT')
  })

  it('drives a whole create through ids alone — the fields, then Save', async () => {
    const { root } = await mountView()
    createMock.mockResolvedValue(undefined)

    await setValue(testid(root, 'given-name'), 'Anna')
    await setValue(testid(root, 'family-name'), 'Andersson')
    await setValue(testid(root, 'eppn'), 'anna@skola.se')
    await setValue(testid(root, 'civic-no'), VALID_PNR)
    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(created()).toMatchObject({
      givenName: 'Anna',
      familyName: 'Andersson',
      eduPersonPrincipalNames: ['anna@skola.se'],
      civicNo: { value: VALID_PNR, nationality: 'SE' },
    })
  })

  it('gives every repeated row the SAME bare id, one per row', async () => {
    const { root } = await mountView()
    await addEmails(root, ['a@skola.se', 'b@privat.se', 'c@arbete.se'])

    expect(root.querySelectorAll('[data-testid="email-row"]')).toHaveLength(3)
    // Controls repeat with their row — that is the point, not an oversight.
    expect(root.querySelectorAll('[data-testid="email-value"]')).toHaveLength(3)
    expect(root.querySelectorAll('[data-testid="email-type"]')).toHaveLength(3)
    expect(root.querySelectorAll('[data-testid="remove-email"]')).toHaveLength(3)

    // …and the shared helper REFUSES an ambiguous id.
    expect(() => testid(root, 'email-value')).toThrow(/found 3/)
    expect(() => testid(root, 'email-row')).toThrow(/found 3/)
    // The add button occurs once, so it stays addressable the ordinary way.
    expect(testid(root, 'add-email').tagName).toBe('BUTTON')
  })

  it('carries no positional or sequential suffix on any id', async () => {
    const { root } = await mountView()
    await addEmails(root, ['a@skola.se', 'b@privat.se'])

    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
    expect(root.querySelector('[data-testid="email-row-0"]')).toBeNull()
  })

  it('retargets NO id when a row is deleted — position stays a property of the query', async () => {
    const { root } = await mountView()
    await addEmails(root, ['a@skola.se', 'b@privat.se', 'c@arbete.se'])

    expect(emailRowAddress(root, 0)).toBe('a@skola.se')

    await click(root.querySelectorAll('[data-testid="remove-email"]')[0])

    expect(root.querySelectorAll('[data-testid="email-row"]')).toHaveLength(2)
    expect(emailRowAddress(root, 0)).toBe('b@privat.se')
    expect(emailRowAddress(root, 1)).toBe('c@arbete.se')
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
  })

  it('puts each per-row error id in the ROW that is wrong, not in every row', async () => {
    const { root } = await mountView()
    await addEmails(root, ['a@skola.se', 'not-an-email', 'c@arbete.se'])
    expect(testids(root)).not.toContain('email-value-error')

    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    // Exactly ONE of the three rows carries the FORMAT error…
    expect(root.querySelectorAll('[data-testid="email-value-error"]')).toHaveLength(1)
    const rows = root.querySelectorAll('[data-testid="email-row"]')
    expect(rows[0].querySelector('[data-testid="email-value-error"]')).toBeNull()
    expect(text(rows[1].querySelector('[data-testid="email-value-error"]')!)).toContain(
      'e-postadress',
    )
    expect(rows[2].querySelector('[data-testid="email-value-error"]')).toBeNull()
    // …while the missing TYPE is wrong in all three.
    expect(root.querySelectorAll('[data-testid="email-type-error"]')).toHaveLength(3)
  })

  it('keeps the soft personnummer warning a DIFFERENT id from the blocking error', async () => {
    const { root } = await mountView()
    createMock.mockResolvedValue(undefined)

    // Empty: the REQUIRED error, no warning — the two never coexist.
    await blur(testid(root, 'civic-no'))
    expect(root.querySelector('[data-testid="civic-no-error"]')).not.toBeNull()
    expect(root.querySelector('[data-testid="civic-no-warning"]')).toBeNull()

    // A bad checksum: the WARNING only, and it must not block the save.
    await setValue(testid(root, 'given-name'), 'Anna')
    await setValue(testid(root, 'family-name'), 'Andersson')
    await setValue(testid(root, 'eppn'), 'anna@skola.se')
    await setValue(testid(root, 'civic-no'), '19900101-0000')
    await blur(testid(root, 'civic-no'))
    expect(testid(root, 'civic-no-warning').getAttribute('role')).toBe('status')
    expect(root.querySelector('[data-testid="civic-no-error"]')).toBeNull()

    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('exposes form-error from SaveBar on a server 400, and only then', async () => {
    const { root } = await mountView()
    expect(testids(root)).not.toContain('form-error')

    createMock.mockRejectedValue(
      new ApiError(400, { code: 'BAD_REQUEST', message: 'EPPN finns redan.' }),
    )
    await fillValid(root)
    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    expect(text(testid(root, 'form-error'))).toContain('EPPN finns redan.')
  })

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (an attribute
  // DISCARDED by a fragment-root component), proven by a fragment-root canary. Angular has no
  // fallthrough attributes, so no canary can be built; the equivalent failure is an id the
  // control never received. So: nothing logged at all, through every branch that renders an
  // id, and every field id sits on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logged = () =>
      [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))

    const { root } = await mountView()
    await addEmails(root, ['a@skola.se', 'not-an-email'])
    await click(testid(root, 'toggle-advanced'))
    await setValue(testid(root, 'civic-no'), '19900101-0000')
    await blur(testid(root, 'civic-no'))
    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    expect(logged().filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged()).toEqual([])
    for (const id of ['given-name', 'middle-name', 'family-name', 'eppn', 'civic-no']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(root.querySelectorAll('input[data-testid="email-value"]')).toHaveLength(2)
    expect(root.querySelectorAll('button[data-testid="email-type"]')).toHaveLength(2)
    expect(root.querySelector('[data-testid="civic-no-warning"]')).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// UC-X-06 — external identifiers (context / value / globallyUnique). The four live-probed
// gateway facts (C: a blank-but-present triplet is accepted 201; F: an explicit null is 400;
// G: `false` is a legitimate value; H: the string `"true"` is 400) are written up in the edit
// form's spec.
// ---------------------------------------------------------------------------

function extRows(root: Element) {
  return root.querySelectorAll('[data-testid="external-identifier-row"]')
}

/** Add a row and fill the fields named. */
async function addExt(
  root: Element,
  fields: { context?: string; value?: string; unique?: boolean },
) {
  await click(testid(root, 'add-external-identifier'))
  const rows = extRows(root)
  const row = rows[rows.length - 1]
  if (fields.context !== undefined) {
    await setValue(
      row.querySelector('[data-testid="external-identifier-context"]')!,
      fields.context,
    )
  }
  if (fields.value !== undefined) {
    await setValue(row.querySelector('[data-testid="external-identifier-value"]')!, fields.value)
  }
  if (fields.unique !== undefined) {
    await setChecked(
      row.querySelector('[data-testid="external-identifier-globally-unique"]')!,
      fields.unique,
    )
  }
}

describe('PersonCreateView (UC-X-06) — external identifiers', () => {
  it('starts with no identifier rows and OMITS the key when none is added', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    expect(extRows(root)).toHaveLength(0)

    await fillValid(root)
    await submit(root)

    // FACT F — the key must be ABSENT, never `externalIdentifiers: null`.
    expect('externalIdentifiers' in created()).toBe(false)
  })

  it('POSTs a complete identifier, with globallyUnique a REAL boolean', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { context: 'AD', value: 'CN=anna', unique: true })
    await submit(root)

    expect(created().externalIdentifiers).toEqual([
      { context: 'AD', value: 'CN=anna', globallyUnique: true },
    ])
    // FACT H — `toEqual` would not notice the string `"true"`, so the type is asserted.
    expect(typeof created().externalIdentifiers![0].globallyUnique).toBe('boolean')
  })

  // FACT G — `false` is a value, not an absence, and a complete row carrying it is sent.
  it('POSTs globallyUnique:false for a complete row with the box unticked', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { context: 'SIS', value: 'sis-9' })
    await submit(root)

    expect(created().externalIdentifiers).toEqual([
      { context: 'SIS', value: 'sis-9', globallyUnique: false },
    ])
  })

  it('POSTs several identifiers in the order they were added', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { context: 'AD', value: 'CN=anna', unique: true })
    await addExt(root, { context: 'SIS', value: 'sis-9' })
    await submit(root)

    expect(created().externalIdentifiers).toEqual([
      { context: 'AD', value: 'CN=anna', globallyUnique: true },
      { context: 'SIS', value: 'sis-9', globallyUnique: false },
    ])
  })

  // FACT C — the reason the rule exists at all. The gateway would answer 201.
  it('BLOCKS the save when a row has a context but no value', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { context: 'AD' })
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Identifierare krävs.')
  })

  it('BLOCKS the save when a row has a value but no context', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { value: 'CN=anna' })
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Kontext krävs.')
  })

  it('treats a ticked box with two empty strings as a present row: BOTH errors, no POST', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { unique: true })
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Kontext krävs.')
    expect(text(root)).toContain('Identifierare krävs.')
  })

  it('prunes a fully empty added row: the save goes through and OMITS the key', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, {})
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect('externalIdentifiers' in created()).toBe(false)
  })

  it('removes only the row asked for', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await addExt(root, { context: 'AD', value: 'CN=anna', unique: true })
    await addExt(root, { context: 'SIS', value: 'sis-9' })
    await click(root.querySelectorAll('[data-testid="remove-external-identifier"]')[0])
    await submit(root)

    expect(created().externalIdentifiers).toEqual([
      { context: 'SIS', value: 'sis-9', globallyUnique: false },
    ])
  })

  // REQ-UX-11: adding a row is an edit, so the leave guard has to see it.
  it('makes the form dirty once an identifier row is added', async () => {
    const { root } = await mountView()

    await click(testid(root, 'add-external-identifier'))
    await navigate('/persons')

    expect(router.url).toBe('/persons/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })
})

describe('PersonCreateView external identifier data-testid (D23 / UC-X-06)', () => {
  it('gives every identifier row the SAME bare id, one per row', async () => {
    const { root } = await mountView()
    await addExt(root, { context: 'AD', value: 'CN=anna' })
    await addExt(root, { context: 'SIS', value: 'sis-9' })

    expect(extRows(root)).toHaveLength(2)
    expect(root.querySelectorAll('[data-testid="external-identifier-value"]')).toHaveLength(2)
    // The guard rail: the shared helper REFUSES an ambiguous id.
    expect(() => testid(root, 'external-identifier-row')).toThrow(/found 2/)
    expect(testid(root, 'add-external-identifier').tagName).toBe('BUTTON')
  })

  it('carries no positional or sequential suffix on any identifier id', async () => {
    const { root } = await mountView()
    await addExt(root, { context: 'AD', value: 'CN=anna' })
    await addExt(root, {})

    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
    expect(root.querySelector('[data-testid="external-identifier-row-0"]')).toBeNull()
  })

  it('lands each id on the CONTROL a test drives, checkbox included', async () => {
    const { root } = await mountView()
    await addExt(root, {})

    expect(root.querySelectorAll('.form-field[data-testid]')).toHaveLength(0)
    const row = extRows(root)[0]
    expect(row.querySelector('[data-testid="external-identifier-context"]')!.tagName).toBe('INPUT')
    expect(row.querySelector('[data-testid="external-identifier-value"]')!.tagName).toBe('INPUT')
    // FACT H, asserted structurally: a checkbox cannot yield the string the gateway 400s on.
    const box = row.querySelector('[data-testid="external-identifier-globally-unique"]')!
    expect(box.tagName).toBe('INPUT')
    expect(box.getAttribute('type')).toBe('checkbox')
  })

  it('puts each per-row error id in the ROW that is wrong, not in every row', async () => {
    const { root } = await mountView()
    expect(testids(root)).not.toContain('external-identifier-value-error')

    await fillValid(root)
    await addExt(root, { context: 'AD', value: 'CN=anna' })
    await addExt(root, { context: 'SIS' })
    await submit(root)

    expect(root.querySelectorAll('[data-testid="external-identifier-value-error"]')).toHaveLength(1)
    const rows = extRows(root)
    expect(rows[0].querySelector('[data-testid="external-identifier-value-error"]')).toBeNull()
    expect(
      text(rows[1].querySelector('[data-testid="external-identifier-value-error"]')!),
    ).toContain('Identifierare krävs.')
  })

  // Re-expressed like 'drops no id to a fallthrough failure' above (no Vue fallthrough).
  it('drops no identifier id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountView()
    await addExt(root, { context: 'AD', value: 'CN=anna', unique: true })
    await addExt(root, {})
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['external-identifier-context', 'external-identifier-value']) {
      expect(root.querySelectorAll(`input[data-testid="${id}"]`)).toHaveLength(2)
    }
  })
})

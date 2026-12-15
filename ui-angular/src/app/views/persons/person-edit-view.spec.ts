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
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { PersonEditView } from './person-edit-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3); performWrite/presentError stay real (they just push
// toasts), exercising the success + onFieldErrors seam. organisations.list is spied too — the
// enroledAt ReferencePicker calls it when its dropdown opens (UC-X-01).
let getMock: MockInstance<typeof persons.get>
let updateMock: MockInstance<typeof persons.update>
let orgListMock: MockInstance<typeof organisations.list>
// The soft duty/enrolment check reads `GET /duties?person=` once per load; no duty by default.
let dutyListMock: MockInstance<typeof duties.list>

function org(id: string, displayName: string, schoolUnitCode: string): Organisation {
  return { id, displayName, schoolUnitCode }
}
function orgPage(data: Organisation[]): ListResponse<Organisation> {
  return { data, pageToken: null }
}

// A raw personnummer that must NEVER reach the DOM from the edit form (POLICY).
const LOADED_CIVIC = '197508121234'

function loadedPerson(overrides: Partial<Person> = {}): Person {
  return {
    id: 'p1',
    givenName: 'Anna',
    middleName: 'Karin',
    familyName: 'Andersson',
    eduPersonPrincipalNames: ['anna@skola.se'],
    civicNo: { value: LOADED_CIVIC, nationality: 'SE' },
    emails: [{ value: 'anna@skola.se', type: 'Skola elev' }],
    securityMarking: 'Ingen',
    ...overrides,
  }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host).
const routes: Routes = [
  { path: 'persons', component: Stub },
  { path: 'persons/:id/edit', component: PersonEditView, canDeactivate: [leaveGuard] },
  { path: 'persons/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id = 'p1') {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/persons/${id}/edit`)
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

function field(root: Element, label: string) {
  const formField = fieldsByLabel(root, label)[0]
  if (!formField) throw new Error(`FormField not found for label: ${label}`)
  return formField
}

function hasField(root: Element, label: string): boolean {
  return fieldsByLabel(root, label).length > 0
}

/** All FormFields whose label starts with `label` (one per enrolment row). */
function fieldsByLabel(root: Element, label: string) {
  return [...root.querySelectorAll('.form-field')].filter((f) =>
    text(f.querySelector('.form-field__label')!).trim().startsWith(label),
  )
}
const inputIn = (el: Element) => el.querySelector('input') as HTMLInputElement
/** The schoolYear <input> of the Nth enrolment row. */
function schoolYearInput(root: Element, n = 0) {
  return inputIn(fieldsByLabel(root, 'Årskurs')[n])
}
/** The educationCode <input> of the Nth enrolment row. */
function educationCodeInput(root: Element, n = 0) {
  return inputIn(fieldsByLabel(root, 'Studievägskod')[n])
}

function inputValue(root: Element, label: string): string {
  return inputIn(field(root, label)).value
}

/** The single EPPN input — a plain required FormField (ONE EPPN per person). */
function eppnInput(root: Element) {
  return inputIn(field(root, 'EPPN'))
}

function buttonByText(root: Element, label: string) {
  return [...root.querySelectorAll('button')].find((b) => text(b).includes(label))
}

function buttonByAria(root: Element, label: string) {
  return [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label)
}

/** The SelectField component inside an element (VTU `findComponent(SelectField)`). */
function selectIn(el: Element): SelectField {
  return harness.fixture.debugElement
    .queryAll(By.directive(SelectField))
    .find((d) => el.contains(d.nativeElement))!.componentInstance as SelectField
}
/** The ReferencePicker component inside an element (VTU `findComponent(ReferencePicker)`). */
function pickerIn(el: Element): ReferencePicker {
  return harness.fixture.debugElement
    .queryAll(By.directive(ReferencePicker))
    .find((d) => el.contains(d.nativeElement))!.componentInstance as ReferencePicker
}

/** The single Person of the Nth persons.update call, as a loose record. */
function updated(n = 0): Record<string, unknown> {
  return updateMock.mock.calls[n][0][0] as unknown as Record<string, unknown>
}
function updatedCivicValue(n = 0): string {
  return (updated(n)['civicNo'] as { value: string }).value
}

/** VTU `setValue`: write the value, fire `input` (or `change` for a checkbox), render. */
async function setValue(el: Element, value: string | boolean) {
  const input = el as HTMLInputElement
  if (typeof value === 'boolean') {
    input.checked = value
    input.dispatchEvent(new Event('change'))
  } else {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }
  await settle(harness.fixture)
}

async function blur(el: Element) {
  el.dispatchEvent(new Event('blur'))
  await settle(harness.fixture)
}

const { click, submit, navigate } = userActions(() => harness.fixture)

/** VTU `vm.$emit('update:modelValue', v)` on a SelectField: its model emits `valueChange`. */
async function emitSelect(el: Element, value: string) {
  selectIn(el).value.set(value)
  await settle(harness.fixture)
}

beforeEach(() => {
  getMock = vi.spyOn(persons, 'get').mockResolvedValue(loadedPerson())
  updateMock = vi.spyOn(persons, 'update')
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(orgPage([org('org-1', 'Vasa skola', 'SU-1'), org('org-2', 'Nobel', 'SU-2')]))
  dutyListMock = vi.spyOn(duties, 'list').mockResolvedValue({ data: [], pageToken: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PersonEditView (UC-PER-04) — load & prefill', () => {
  it('loads by route param and prefills names, EPPN, emails, nationality and securityMarking', async () => {
    getMock.mockResolvedValue(
      loadedPerson({
        givenName: 'Anna',
        middleName: 'Karin',
        familyName: 'Andersson',
        eduPersonPrincipalNames: ['anna@skola.se', 'anna@edu.se'],
        emails: [{ value: 'anna@privat.se', type: 'Privat' }],
        civicNo: { value: LOADED_CIVIC, nationality: 'NO' },
        securityMarking: 'Ingen',
      }),
    )
    const { root } = await mountAt('p1')

    expect(getMock).toHaveBeenCalledWith('p1')
    expect(inputValue(root, 'Förnamn')).toBe('Anna')
    expect(inputValue(root, 'Mellannamn')).toBe('Karin')
    expect(inputValue(root, 'Efternamn')).toBe('Andersson')
    // EPPN prefilled. ONE EPPN per person, so the FIRST loaded value is the one in the
    // input; the second is not lost — the preservation notice accounts for it.
    expect(eppnInput(root).value).toBe('anna@skola.se')
    expect(text(root)).toContain('ytterligare EPPN')
    // Email row prefilled.
    expect(inputValue(root, 'E-postadress')).toBe('anna@privat.se')
    // Nationality prefilled from the loaded civicNo (a normal editable field).
    expect(inputValue(root, 'Nationalitet')).toBe('NO')
    // securityMarking prefilled.
    expect(selectIn(field(root, 'Säkerhetsmarkering')).value()).toBe('Ingen')
    // Id shown read-only in the metadata section.
    expect(text(root)).toContain('p1')
  })

  // UC-INF-59 — a LOADED email may have no type. The row holds '' for that (its "nothing
  // selected" state), which makes the type select show its placeholder. This pins the
  // BINDING only; the D17 describe below pins whether such a row may be saved.
  it('prefills an empty type for a loaded email that has none', async () => {
    getMock.mockResolvedValue(loadedPerson({ emails: [{ value: 'anna@privat.se', type: null }] }))
    const { root } = await mountAt('p1')

    expect(inputValue(root, 'E-postadress')).toBe('anna@privat.se')
    expect(selectIn(field(root, 'Typ')).value()).toBe('')
  })

  it('shows a skeleton while loading', async () => {
    let resolve!: (p: Person) => void
    getMock.mockReturnValue(new Promise<Person>((r) => (resolve = r)))

    const { root } = await mountAt('p1')

    expect(root.querySelector('.person-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolve(loadedPerson())
    await settle(harness.fixture)
    expect(root.querySelector('.person-edit__skeleton')).toBeNull()
    expect(root.querySelector('form')).not.toBeNull()
  })

  it('renders the not-found fallback with a back link on load failure', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Personen kunde inte hämtas')
    const back = buttonByText(root, 'Tillbaka')
    expect(back).toBeTruthy()
    await click(back!)
    expect(router.url).toBe('/persons')
  })
})

describe('PersonEditView (UC-PER-04) — civicNo POLICY: raw value never displayed', () => {
  it("shows the MASKED value read-only for an 'Ingen' person; raw value absent; no reveal control", async () => {
    getMock.mockResolvedValue(
      loadedPerson({
        securityMarking: 'Ingen',
        civicNo: { value: LOADED_CIVIC, nationality: 'SE' },
      }),
    )
    const { root } = await mountAt('p1')

    // Masked shown, raw 12-digit value absent from the DOM.
    expect(text(root)).toContain('19750812-••••')
    expect(root.innerHTML).not.toContain(LOADED_CIVIC)
    // No civicNo input while not in replace mode.
    expect(hasField(root, 'Nytt personnummer')).toBe(false)
    // No reveal control anywhere — this form never reveals (revealing is UC-PER-02).
    expect(buttonByText(root, 'Visa')).toBeUndefined()
  })

  it('shows the FULLY masked value for a protected person; raw value and birth-date absent', async () => {
    getMock.mockResolvedValue(
      loadedPerson({
        securityMarking: 'Skyddad folkbokföring',
        civicNo: { value: LOADED_CIVIC, nationality: 'SE' },
      }),
    )
    const { root } = await mountAt('p1')

    expect(text(root)).toContain('••••••••-••••')
    expect(root.innerHTML).not.toContain(LOADED_CIVIC)
    expect(root.innerHTML).not.toContain('19750812')
    // securityMarking prefilled to the protected value.
    expect(selectIn(field(root, 'Säkerhetsmarkering')).value()).toBe('Skyddad folkbokföring')
    // Still no reveal control anywhere.
    expect(buttonByText(root, 'Visa')).toBeUndefined()
  })
})

describe('PersonEditView (UC-PER-04) — civicNo replace flow', () => {
  it('"Ändra" swaps in an EMPTY input; a typed new value is saved; the original is never rendered', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(buttonByText(root, 'Ändra personnummer')!)

    // The new-value input is EMPTY (not prefilled with the raw value).
    const input = inputIn(field(root, 'Nytt personnummer'))
    expect(input.value).toBe('')
    expect(root.innerHTML).not.toContain(LOADED_CIVIC)

    const NEW_CIVIC = '199001019876'
    await setValue(input, NEW_CIVIC)
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedCivicValue()).toBe(NEW_CIVIC)
  })

  it('cancel-replace discards the typed value and round-trips the ORIGINAL loaded value (never rendered)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    expect(root.innerHTML).not.toContain(LOADED_CIVIC)

    await click(buttonByText(root, 'Ändra personnummer')!)
    await setValue(inputIn(field(root, 'Nytt personnummer')), '100000000000')

    await click(buttonByText(root, 'Avbryt ändring')!)

    // Back to the masked display; the raw input is gone.
    expect(hasField(root, 'Nytt personnummer')).toBe(false)
    expect(text(root)).toContain('19750812-••••')

    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    // The original loaded value round-trips unchanged, having never been displayed.
    expect(updatedCivicValue()).toBe(LOADED_CIVIC)
    expect(root.innerHTML).not.toContain(LOADED_CIVIC)
  })

  it('blocks save while in replace mode with an empty new value', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Ändra personnummer')!)
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Personnummer krävs.')
  })

  it('BLOCKS the save when the new number contains a "+" (digits, "-" and "TF" only)', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Ändra personnummer')!)

    const input = inputIn(field(root, 'Nytt personnummer'))
    await setValue(input, '19811218+9876')
    await blur(input)
    expect(text(root)).toContain('Personnumret får bara innehålla siffror, "-" och "TF".')

    await submit(root)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('accepts a "-" in the new number but strips it before saving', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Ändra personnummer')!)

    await setValue(inputIn(field(root, 'Nytt personnummer')), '19811218-9876')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedCivicValue()).toBe('198112189876')
  })

  it('shows no warning for a TF-number replacement', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Ändra personnummer')!)

    const input = inputIn(field(root, 'Nytt personnummer'))
    await setValue(input, '20100101TF01')
    await blur(input)
    expect(text(root)).not.toContain('Kontrollera personnumret')
  })

  it('shows a NON-blocking Luhn warning for a bad new value but still saves it', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Ändra personnummer')!)

    const input = inputIn(field(root, 'Nytt personnummer'))
    await setValue(input, '198112189875') // right format, wrong control digit
    await blur(input)
    expect(text(root)).toContain('Kontrollera personnumret')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedCivicValue()).toBe('198112189875')
  })
})

describe('PersonEditView (UC-PER-04) — save (no data loss)', () => {
  it('an unchanged (no-replace) save round-trips the loaded civicNo value unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedCivicValue()).toBe(LOADED_CIVIC)
  })

  it('spreads the COMPLETE loaded person: enrolments/externalIdentifiers/extra field kept; meta stripped; id unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const loaded = {
      ...loadedPerson(),
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 }],
      externalIdentifiers: [{ context: 'system-x', value: 'ext-42', globallyUnique: true }],
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
      customField: { keep: 'me' },
    } as unknown as Person
    getMock.mockResolvedValue(loaded)

    const { root } = await mountAt('p1')
    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    const sent = updated()
    // (a) unchanged id + edited field applied
    expect(sent['id']).toBe('p1')
    expect(sent['givenName']).toBe('Annika')
    // (b) ROUND-TRIP FIDELITY: load into the row editors, touch nothing, save, and the bytes
    // come back IDENTICAL, including `globallyUnique: true` as a real boolean. `customField`
    // is the one that is still a pure spread test.
    expect(sent['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 },
    ])
    expect(sent['externalIdentifiers']).toEqual([
      { context: 'system-x', value: 'ext-42', globallyUnique: true },
    ])
    expect(sent['customField']).toEqual({ keep: 'me' })
    // (c) no meta key (readOnly-on-write, stripped)
    expect('meta' in sent).toBe(false)
    // (d) civicNo round-trips (no replace)
    expect(updatedCivicValue()).toBe(LOADED_CIVIC)
    // Success toast via performWrite.
    expect(
      useToast()
        .toasts()
        .some((tItem) => tItem.variant === 'success'),
    ).toBe(true)
  })

  it('navigates to the detail page after a successful save', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(router.url).toBe('/persons/p1')
  })
})

// ONE EPPN per person (product rule), but a record already in the DB may hold several —
// those are legal on the wire and must NEVER be silently destroyed. The first is editable;
// the remainder is re-appended in ORIGINAL ORDER on save.
describe('PersonEditView (UC-PER-04) — single EPPN + preservation of extras', () => {
  it('renders exactly ONE EPPN input and no add/remove controls', async () => {
    const { root } = await mountAt('p1')

    const eppnFields = fieldsByLabel(root, 'EPPN')
    expect(eppnFields).toHaveLength(1)
    expect(eppnFields[0].querySelectorAll('input')).toHaveLength(1)
    expect(buttonByText(root, 'Lägg till EPPN')).toBeUndefined()
    expect(buttonByAria(root, 'Ta bort EPPN')).toBeUndefined()
  })

  it('THE PRESERVATION PATH: a 3-EPPN record edited in position 0 PUTs all three, in order', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        eduPersonPrincipalNames: ['anna@skola.se', 'anna@edu.se', 'anna@alumni.se'],
      }),
    )
    const { root } = await mountAt('p1')

    // Only the FIRST value is editable and only it is shown.
    expect(eppnInput(root).value).toBe('anna@skola.se')
    expect(fieldsByLabel(root, 'EPPN')).toHaveLength(1)

    await setValue(eppnInput(root), 'annika@skola.se')
    await submit(root)

    // THE WIRE PAYLOAD: edited value in position 0, the held remainder after it,
    // original order intact. Nothing dropped.
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['eduPersonPrincipalNames']).toEqual([
      'annika@skola.se',
      'anna@edu.se',
      'anna@alumni.se',
    ])
  })

  it('an UNTOUCHED 3-EPPN record round-trips all three unchanged (a no-op save loses nothing)', async () => {
    updateMock.mockResolvedValue(undefined)
    const all = ['anna@skola.se', 'anna@edu.se', 'anna@alumni.se']
    getMock.mockResolvedValue(loadedPerson({ eduPersonPrincipalNames: all }))
    const { root } = await mountAt('p1')

    // Edit an unrelated field so the save is meaningful but the EPPNs are untouched.
    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(updated()['eduPersonPrincipalNames']).toEqual(all)
  })

  it('shows a visible notice naming HOW MANY extra EPPNs are kept', async () => {
    getMock.mockResolvedValue(
      loadedPerson({
        eduPersonPrincipalNames: ['anna@skola.se', 'anna@edu.se', 'anna@alumni.se'],
      }),
    )
    const { root } = await mountAt('p1')

    const notice = root.querySelector('.person-edit__notice')
    expect(notice).not.toBeNull()
    // 3 loaded − 1 editable = 2 held.
    expect(text(notice!)).toContain('2')
    expect(text(notice!)).toContain('ytterligare EPPN')
  })

  it('shows NO notice for a single-EPPN record, and PUTs a one-element array', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1') // fixture has exactly one EPPN

    expect(root.querySelector('.person-edit__notice')).toBeNull()

    await setValue(eppnInput(root), 'annika@skola.se')
    await submit(root)

    expect(updated()['eduPersonPrincipalNames']).toEqual(['annika@skola.se'])
  })

  it('the held remainder alone does NOT make the form dirty (leaves freely)', async () => {
    getMock.mockResolvedValue(
      loadedPerson({ eduPersonPrincipalNames: ['anna@skola.se', 'anna@edu.se'] }),
    )
    await mountAt('p1')

    await harness.navigateByUrl('/persons')
    await settle(harness.fixture)
    expect(router.url).toBe('/persons')
  })
})

describe('PersonEditView (UC-PER-04) — validation', () => {
  it('blocks save when a required field (givenName) is cleared; no API call', async () => {
    const { root } = await mountAt('p1')
    await setValue(inputIn(field(root, 'Förnamn')), '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Förnamn krävs.')
  })

  it('blocks a cleared EPPN with the reworded required error; no API call', async () => {
    const { root } = await mountAt('p1')
    await setValue(eppnInput(root), '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN krävs.')
  })

  it('blocks a malformed EPPN with the format error; no API call', async () => {
    const { root } = await mountAt('p1')
    await setValue(eppnInput(root), '-anna@skola.se')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN måste ha formen namn@domän.tld')
  })

  // EPPN length (REQ-VAL-01): max 64 characters, a BLOCKING error. 65 chars blocks, 64 does not.
  it('blocks an EPPN longer than 64 characters; no API call', async () => {
    const { root } = await mountAt('p1')
    await setValue(eppnInput(root), 'a'.repeat(56) + '@skola.se') // 65 characters
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('EPPN får vara högst 64 tecken.')
  })

  it('saves an EPPN of exactly 64 characters', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    const maxLength = 'a'.repeat(55) + '@skola.se' // 64 characters

    await setValue(eppnInput(root), maxLength)
    await submit(root)

    expect(updated()['eduPersonPrincipalNames']).toEqual([maxLength])
  })

  it('removing all email rows OMITS the emails key from the payload (PUT replaces the document)', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({ emails: [{ value: 'anna@privat.se', type: 'Privat' }] }),
    )
    const { root } = await mountAt('p1')

    await click(buttonByAria(root, 'Ta bort e-postadress')!)
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()).not.toHaveProperty('emails')
  })
})

// D25 — nationality: the EMPTY case sends 'SE'; the FORMAT rule is unchanged. These assert
// the WIRE VALUE, not merely that Save was unblocked: sending '' or dropping the key would
// also unblock Save, and neither is D25.
describe('PersonEditView (UC-PER-04) — nationality empty case (D25)', () => {
  function nationalityInput(root: Element) {
    return inputIn(field(root, 'Nationalitet'))
  }
  /** The nationality actually put on the wire by the Nth update call. */
  function updatedNationality(n = 0): unknown {
    return (updated(n)['civicNo'] as Record<string, unknown>)['nationality']
  }

  it("sends nationality 'SE' when the loaded value is CLEARED (not '', not absent)", async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(loadedPerson({ civicNo: { value: LOADED_CIVIC, nationality: 'NO' } }))
    const { root } = await mountAt('p1')
    expect(inputValue(root, 'Nationalitet')).toBe('NO')

    await setValue(nationalityInput(root), '')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedNationality()).toBe('SE')
    expect('nationality' in (updated()['civicNo'] as object)).toBe(true)
    // The civicNo VALUE still round-trips untouched (POLICY).
    expect(updatedCivicValue()).toBe(LOADED_CIVIC)
  })

  it("sends 'SE' for a WHITESPACE-ONLY nationality (the field is trimmed first)", async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(nationalityInput(root), '   ')
    await submit(root)

    expect(updatedNationality()).toBe('SE')
  })

  // The design point D25 left open: 'SE' appears at payload assembly, NOT in the field.
  it('leaves the cleared input VISIBLY EMPTY and shows no error (no snap-back to SE)', async () => {
    const { root } = await mountAt('p1')

    const input = nationalityInput(root)
    await setValue(input, '')
    await blur(input)

    expect(input.value).toBe('')
    expect(text(root)).not.toContain('Nationalitet måste vara')
  })

  // D25 narrowed the EMPTY case only — the format rule must still bite for a real value.
  it.each(['X', 'SWE', 'S1', '  X  '])(
    'still BLOCKS the non-empty malformed nationality %j; no API call',
    async (bad) => {
      const { root } = await mountAt('p1')

      await setValue(nationalityInput(root), bad)
      await submit(root)

      expect(updateMock).not.toHaveBeenCalled()
      expect(text(root)).toContain('Nationalitet måste vara en ISO 3166-1 alfa-2-kod')
    },
  )

  it("sends a typed non-empty nationality AS TYPED — 'SE' is only the empty-case default", async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(nationalityInput(root), 'DK')
    await submit(root)

    expect(updatedNationality()).toBe('DK')
  })
})

// D17 — a typeless LOADED email round-trips. "Preserves the absence" means the key is
// OMITTED (`type: undefined` would still put the key on the object), so every assertion
// below uses `'type' in email`.
describe('PersonEditView (UC-PER-04) — a typeless loaded email (D17)', () => {
  /** The Nth email of the update payload, as a loose record. */
  function updatedEmail(n = 0): Record<string, unknown> {
    const emails = updated()['emails'] as Record<string, unknown>[]
    return emails[n]
  }

  /** A person whose ONE email arrived with no `type` key at all. */
  function typelessEmailPerson(): Person {
    return loadedPerson({ emails: [{ value: 'anna@privat.se' }] })
  }

  it('saves an unrelated edit without inventing a type, omitting the key entirely', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(typelessEmailPerson())
    const { root } = await mountAt('p1')

    // The edit is to a DIFFERENT field: the email row is untouched by the user.
    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    // Invariant 1: the row did not block the save.
    expect(text(root)).not.toContain('Typ krävs.')
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['givenName']).toBe('Annika')
    // Invariant 2: the absence survived, as an OMITTED key.
    expect(updatedEmail()['value']).toBe('anna@privat.se')
    expect('type' in updatedEmail()).toBe(false)
  })

  it('preserves the absence when the email VALUE itself is edited', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(typelessEmailPerson())
    const { root } = await mountAt('p1')

    // Invariant 5: changing the address does not conjure a type.
    await setValue(inputIn(field(root, 'E-postadress')), 'anna.ny@privat.se')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedEmail()['value']).toBe('anna.ny@privat.se')
    expect('type' in updatedEmail()).toBe(false)
  })

  it('saves the chosen type normally once the user picks one', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(typelessEmailPerson())
    const { root } = await mountAt('p1')

    // Invariant 4: the exemption is not stickiness — a chosen value wins. The SelectField's
    // model emits `valueChange`, the counterpart of Vue's `update:modelValue`.
    await emitSelect(field(root, 'Typ'), 'Privat')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updatedEmail()).toEqual({ value: 'anna@privat.se', type: 'Privat' })
  })

  it('does not silently drop the email when its address is cleared', async () => {
    getMock.mockResolvedValue(typelessEmailPerson())
    const { root } = await mountAt('p1')

    // A hole the D17 mechanism opens and `emailRowPresent` closes: with the type held as '',
    // clearing the address would make the row look never filled in, so it would be pruned.
    await setValue(inputIn(field(root, 'E-postadress')), '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('E-postadress krävs.')
  })

  it('still blocks a row the USER added with no type; no API call', async () => {
    getMock.mockResolvedValue(typelessEmailPerson())
    const { root } = await mountAt('p1')

    // Invariant 3: the exemption belongs to the loaded record, not to the form.
    await click(buttonByText(root, 'Lägg till e-postadress')!)
    await setValue(inputIn(fieldsByLabel(root, 'E-postadress')[1]), 'ny@privat.se')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Typ krävs.')
  })
})

describe('PersonEditView (UC-PER-04) — 400 error & dirty guard', () => {
  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/persons/p1/edit')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('leaves freely from an unchanged (clean) form', async () => {
    await mountAt('p1')
    await harness.navigateByUrl('/persons')
    await settle(harness.fixture)
    expect(router.url).toBe('/persons')
  })

  it('shows the confirm dialog when leaving an edited form (navigation held)', async () => {
    const { root } = await mountAt('p1')
    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')

    await navigate('/persons')

    expect(router.url).toBe('/persons/p1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountAt('p1')

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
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

  it('leaves freely after a successful save (no dialog)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(router.url).toBe('/persons/p1')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

describe('PersonEditView (UC-PER-05) — enrolments', () => {
  /** The Nth enrolment row's enroledAt field (UC-X-01). */
  function enroledAtPicker(root: Element, n = 0) {
    return fieldsByLabel(root, 'Skolenhet')[n]
  }
  /** Open the picker's dropdown the way a user does (its options load on open). */
  async function openEnroledAt(root: Element, n = 0) {
    await click(enroledAtPicker(root, n).querySelector('.reference-picker__trigger')!)
  }
  function enroledAtOptions(root: Element, n = 0) {
    return [...enroledAtPicker(root, n).querySelectorAll('.reference-picker__item')]
  }
  // Selection shortcut for the payload/validation cases: emit the picker's `valueChange` (Vue:
  // `update:modelValue`) — the full open/search/select interaction is covered by the picker spec.
  async function selectEnroledAt(root: Element, value: string, n = 0) {
    pickerIn(enroledAtPicker(root, n)).valueChange.emit(value)
    await settle(harness.fixture)
  }
  function selectSchoolType(root: Element, value: string, n = 0) {
    return emitSelect(fieldsByLabel(root, 'Skolform')[n], value)
  }

  it('prefills one row per loaded enrolment (org, schoolType, schoolYear, cancelled)', async () => {
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [
          {
            enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
            schoolType: 'GR',
            schoolYear: 7,
          },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY', cancelled: true },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    const schoolTypes = fieldsByLabel(root, 'Skolform')
    expect(schoolTypes).toHaveLength(2)
    expect(selectIn(schoolTypes[0]).value()).toBe('GR')
    expect(selectIn(schoolTypes[1]).value()).toBe('GY')
    // enroledAt + schoolYear prefilled from the loaded record. The picker also shows the
    // reference's readOnly displayName when the server supplied one.
    const picker = pickerIn(enroledAtPicker(root, 0))
    expect(picker.value()).toBe('org-1')
    expect(picker.selectedLabel()).toBe('Vasa skola')
    expect(schoolYearInput(root, 0).value).toBe('7')
    // cancelled state shows the Avbruten hint.
    expect(text(root)).toContain('Avbruten')
  })

  it('picks an organisation (displayName + schoolUnitCode) and saves enroledAt as an ObjectReference', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(buttonByText(root, 'Lägg till inskrivning')!)

    // The view no longer fetches organisations itself — the picker loads on open.
    expect(orgListMock).not.toHaveBeenCalled()
    await openEnroledAt(root)

    const options = enroledAtOptions(root)
    expect(options).toHaveLength(2)
    expect(text(options[0])).toContain('Vasa skola')
    expect(text(options[0])).toContain('SU-1')

    // Pick the second organisation from the dropdown.
    await click(options[1])
    await selectSchoolType(root, 'GR')
    // GR requires a school year (enrolment.schema.json's `allOf`) — supplied so this test
    // stays about the enroledAt reference rather than tripping that rule.
    await setValue(schoolYearInput(root, 0), '7')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-2' }, schoolType: 'GR', schoolYear: 7 },
    ])
  })

  it('preserves programme + untouched enroledAt (with displayName) when only schoolYear is edited', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [
          {
            enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
            schoolType: 'GR',
            schoolYear: 7,
            programme: { id: 'prog-1' },
          },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    await setValue(schoolYearInput(root, 0), '8')
    await submit(root)

    expect(updated()['enrolments']).toEqual([
      {
        enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
        schoolType: 'GR',
        schoolYear: 8,
        programme: { id: 'prog-1' },
      },
    ])
  })

  it('hides a loaded school year / education code on other school types and round-trips it', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [
          { enroledAt: { id: 'org-1' }, schoolType: 'GRS', schoolYear: 4, educationCode: 'X1' },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    expect(hasField(root, 'Årskurs')).toBe(false)
    expect(hasField(root, 'Studievägskod')).toBe(false)

    await submit(root)
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GRS', schoolYear: 4, educationCode: 'X1' },
    ])
  })

  it('has no specification field, but round-trips a loaded specification untouched', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [
          { enroledAt: { id: 'org-1' }, schoolType: 'FS', specification: 'Spec från källsystem' },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    expect(root.querySelector('[data-testid="specification"]')).toBeNull()
    expect(hasField(root, 'Specifikation')).toBe(false)

    await submit(root)
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'FS', specification: 'Spec från källsystem' },
    ])
  })

  it('sends a fresh { id } (no displayName) when the enrolment org is re-picked, keeping programme', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [
          {
            enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
            schoolType: 'GR',
            // GR requires a school year; it is part of the loaded record so this test stays
            // about the re-picked reference.
            schoolYear: 7,
            programme: { id: 'prog-1' },
          },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    await selectEnroledAt(root, 'org-2')
    await submit(root)

    expect(updated()['enrolments']).toEqual([
      {
        enroledAt: { id: 'org-2' },
        schoolType: 'GR',
        schoolYear: 7,
        programme: { id: 'prog-1' },
      },
    ])
  })

  it('blocks save when a present enrolment row has no schoolType', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolform krävs.')
  })

  it('blocks save when a present enrolment row has no organisation', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectSchoolType(root, 'GR')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolenhet krävs.')
  })

  // GR requires `schoolYear` (enrolment.schema.json); the range half is kept here and the
  // "empty is allowed" half lives in the non-GR case below.
  it('blocks schoolYear 11, and accepts an in-range year, for a GR row', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GR')
    await setValue(schoolYearInput(root, 0), '11')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Årskurs måste vara ett heltal mellan 1 och 10.')

    await setValue(schoolYearInput(root, 0), '7')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 },
    ])
  })

  // --- The two conditional rules from enrolment.schema.json's `allOf` (GY ⇒ educationCode,
  // GR ⇒ schoolYear), each with its passing control. ---

  it('blocks save when a GY row has an EMPTY educationCode, making no API call', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GY')
    await submit(root)

    // Not merely "an error rendered" — the PUT must never leave the browser.
    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Studievägskod krävs för den valda skolformen.')
  })

  it('blocks save when a GR row has an EMPTY schoolYear, making no API call', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GR')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Årskurs krävs för den valda skolformen.')
  })

  // A row carrying ONLY `schoolType: 'GY'` is NOT empty, so the rule must fire on it: what
  // this pins is that such a row is validated rather than pruned.
  it('fires the GY rule on a row where schoolType is the ONLY thing set', async () => {
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectSchoolType(root, 'GY')
    await submit(root)

    expect(text(root)).toContain('Studievägskod krävs för den valda skolformen.')
    expect(updateMock).not.toHaveBeenCalled()
  })

  // The control for the GY rule: a real code saves, and reaches the wire verbatim.
  it('saves a GY row that HAS an educationCode', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'GY')
    await setValue(educationCodeInput(root, 0), 'NAGYM01')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GY', educationCode: 'NAGYM01' },
    ])
  })

  // The control for BOTH rules, and the payload-shape guard: `FS` legitimately has no
  // education code and no school year. The `in` assertions pin the keys off the wire.
  it('saves a non-GY/GR row with both fields empty, and OMITS the keys entirely', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await selectEnroledAt(root, 'org-1')
    await selectSchoolType(root, 'FS')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const enrolment = (updated()['enrolments'] as Record<string, unknown>[])[0]
    expect(enrolment).toEqual({ enroledAt: { id: 'org-1' }, schoolType: 'FS' })
    expect('educationCode' in enrolment).toBe(false)
    expect('schoolYear' in enrolment).toBe(false)
    expect('specification' in enrolment).toBe(false)
    // And nothing anywhere in the serialised body is an empty string for these fields.
    expect(JSON.stringify(enrolment)).not.toContain('""')
  })

  // A fully-empty NEW row is pruned on submit, so neither rule may fire on it.
  it('stays silent on a fully-empty added row, which is pruned rather than validated', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GY', educationCode: 'NAGYM01' }],
      }),
    )
    const { root } = await mountAt('p1')

    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await submit(root)

    expect(text(root)).not.toContain('Studievägskod krävs')
    expect(text(root)).not.toContain('Årskurs krävs')
    expect(updateMock).toHaveBeenCalledTimes(1)
    // Only the loaded row survives; the empty one is pruned.
    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GY', educationCode: 'NAGYM01' },
    ])
  })

  it('adds and removes enrolment rows; removing ALL rows omits the enrolments key', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({ enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }] }),
    )
    const { root } = await mountAt('p1')

    expect(fieldsByLabel(root, 'Skolform')).toHaveLength(1)
    await click(buttonByText(root, 'Lägg till inskrivning')!)
    expect(fieldsByLabel(root, 'Skolform')).toHaveLength(2)

    // Remove every row (re-query each time — the list re-renders after a remove).
    let removeBtn = buttonByAria(root, 'Ta bort inskrivning')
    while (removeBtn) {
      await click(removeBtn)
      removeBtn = buttonByAria(root, 'Ta bort inskrivning')
    }
    expect(fieldsByLabel(root, 'Skolform')).toHaveLength(0)

    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()).not.toHaveProperty('enrolments')
  })

  it('toggling cancelled sends cancelled:true and shows the Avbruten hint', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      // GR requires a school year; it is part of the loaded record so this test stays about
      // the cancelled flag.
      loadedPerson({
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 }],
      }),
    )
    const { root } = await mountAt('p1')

    await setValue(
      root.querySelector('.person-edit__enrolment-cancel input[type="checkbox"]')!,
      true,
    )
    expect(text(root)).toContain('Avbruten')

    await submit(root)

    expect(updated()['enrolments']).toEqual([
      { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7, cancelled: true },
    ])
  })

  it('renders no startDate/endDate inputs (schema has none)', async () => {
    getMock.mockResolvedValue(
      loadedPerson({ enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }] }),
    )
    const { root } = await mountAt('p1')

    expect(hasField(root, 'startDate')).toBe(false)
    expect(hasField(root, 'endDate')).toBe(false)
    expect(hasField(root, 'Startdatum')).toBe(false)
    expect(hasField(root, 'Slutdatum')).toBe(false)
  })

  it('shows the dependency-order hint + create link inside the picker when no organisations exist', async () => {
    orgListMock.mockResolvedValue(orgPage([]))
    const { root } = await mountAt('p1')

    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await openEnroledAt(root)

    // The hint comes from the picker's dependency-order empty state (UC-X-01).
    expect(text(root)).toContain('Skapa en skolenhet först')
    expect(enroledAtOptions(root)).toHaveLength(0)
    const link = [...root.querySelectorAll('a')].find((a) => text(a).includes('Skapa skolenhet'))
    expect(link).toBeTruthy()
    expect(link!.getAttribute('href')).toBe('/organisations/new')
  })

  it('shows a retry affordance in the picker on org-fetch failure and populates after retry', async () => {
    orgListMock.mockReset()
    orgListMock.mockRejectedValueOnce(new Error('boom'))
    orgListMock.mockResolvedValueOnce(orgPage([org('org-1', 'Vasa skola', 'SU-1')]))
    const { root } = await mountAt('p1')

    await click(buttonByText(root, 'Lägg till inskrivning')!)
    await openEnroledAt(root)

    // presentError pushed the standard error toast; the retry lives in the dropdown.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    const retry = enroledAtPicker(root).querySelector('.reference-picker__retry')
    expect(retry).not.toBeNull()

    await click(retry!)

    expect(enroledAtOptions(root)).toHaveLength(1)
    expect(text(enroledAtOptions(root)[0])).toContain('Vasa skola')
  })
})

// UC-X-04 — stale-edit protection. The comparison matrix lives in useStaleEditGuard.spec.ts;
// this proves the wiring on this view.
describe('PersonEditView — stale-edit protection (UC-X-04)', () => {
  const V1 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' }
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  function dialogButton(label: string) {
    return [
      ...document.body.querySelector('.app-dialog__content')!.querySelectorAll('button'),
    ].find((b) => text(b).includes(label))
  }

  it('sends the PUT with no warning when meta.modified is unchanged', async () => {
    getMock.mockResolvedValue(loadedPerson({ meta: V1 }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['givenName']).toBe('Annika')
  })

  it('WARNS before the PUT when meta.modified changed, and sends nothing', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson({ meta: V1 }))
      .mockResolvedValue(loadedPerson({ meta: V2 }))
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // One primary on the screen even with the warning open (REQ-UX-18).
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('"save anyway" PUTs the edits — and still never renders the raw civicNo (POLICY)', async () => {
    // The re-GET is used ONLY for its meta.modified: the raw civicNo keeps round-tripping
    // from the ORIGINAL loaded record, and reaches no DOM node.
    getMock
      .mockResolvedValueOnce(loadedPerson({ meta: V1 }))
      .mockResolvedValue(loadedPerson({ meta: V2 }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)
    expect(document.body.innerHTML).not.toContain(LOADED_CIVIC)

    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updated()['givenName']).toBe('Annika')
    expect(updatedCivicValue()).toBe(LOADED_CIVIC)
  })

  it('saves an ABSENT meta on both sides with no warning (the documented gap)', async () => {
    // `loadedPerson()` carries NO meta at all, which is exactly the "both absent" case:
    // nothing to compare, so the save proceeds UNPROTECTED.
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('checks only on save: a load-edit-save cycle costs exactly TWO person GETs', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')
    expect(getMock).toHaveBeenCalledTimes(1)

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await setValue(inputIn(field(root, 'Efternamn')), 'Nilsson')
    expect(getMock).toHaveBeenCalledTimes(1)

    await submit(root)
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2b-i). The ROW-ID RULING — bare, repeated, unsuffixed
// ids on the row containers and on the controls inside them — is argued at the email
// fieldset of the Vue view. These specs are what make it a CONTRACT.
// ---------------------------------------------------------------------------

/** Greta: THREE email rows and TWO enrolment rows (GY + GR), so repetition is real. */
function personWithRows(): Person {
  return loadedPerson({
    emails: [
      { value: 'greta@skola.se', type: 'Skola elev' },
      { value: 'greta@privat.se', type: 'Privat' },
      { value: 'greta.g@arbete.se', type: 'Arbete övrigt' },
    ],
    enrolments: [
      { enroledAt: { id: 'org-2' }, schoolType: 'GY', educationCode: 'NANAT' },
      { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 9 },
    ],
  })
}

const all = (root: Element, id: string) => [...root.querySelectorAll(`[data-testid="${id}"]`)]

/** The address currently typed into the Nth email row, reached the documented way. */
function emailRowAddress(root: Element, n: number): string {
  const row = all(root, 'email-row')[n]
  return testid<HTMLInputElement>(row, 'email-value').value
}

describe('PersonEditView data-testid (D23 / UC-INF-74 phase 2b-i)', () => {
  it('names the form, every singleton field and the read-only id', async () => {
    const { root } = await mountAt('p1')

    // `loadedPerson()` carries ONE email, ONE EPPN and NO enrolments, so this is the
    // inventory with the repetition turned off — the singleton surface on its own.
    expect(testids(root)).toEqual([
      'person-form',
      'given-name',
      'middle-name',
      'family-name',
      'eppn',
      'civic-no-masked',
      'change-civic-no',
      'nationality',
      'email-row',
      'email-value',
      'email-type',
      'remove-email',
      'add-email',
      'add-enrolment',
      'add-external-identifier',
      'security-marking',
      'record-id',
      // `save`, `cancel` and (when it renders) `form-error` come from SaveBar itself.
      'cancel',
      'save',
    ])
    expect(text(testid(root, 'record-id')).trim()).toBe('p1')
  })

  it('lands each id on the CONTROL a test drives, never on a FormField layout wrapper', async () => {
    const { root } = await mountAt()

    expect([...root.querySelectorAll('.form-field[data-testid]')]).toEqual([])

    expect(testid(root, 'person-form').tagName).toBe('FORM')
    expect(testid(root, 'given-name').tagName).toBe('INPUT')
    expect(testid(root, 'middle-name').tagName).toBe('INPUT')
    expect(testid(root, 'family-name').tagName).toBe('INPUT')
    expect(testid(root, 'eppn').tagName).toBe('INPUT')
    expect(testid(root, 'nationality').tagName).toBe('INPUT')
    expect(testid(root, 'security-marking').getAttribute('role')).toBe('combobox')
    expect(testid(root, 'record-id').tagName).toBe('DD')
    expect(testid(root, 'email-value').tagName).toBe('INPUT')
    expect(testid(root, 'email-type').getAttribute('role')).toBe('combobox')
  })

  // -- THE RULING ------------------------------------------------------------
  it('gives every repeated row the SAME bare id, one per row', async () => {
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()

    expect(all(root, 'email-row')).toHaveLength(3)
    expect(all(root, 'enrolment-row')).toHaveLength(2)
    // Controls repeat with their row — that is the point, not an oversight.
    expect(all(root, 'email-value')).toHaveLength(3)
    expect(all(root, 'school-type')).toHaveLength(2)

    // …and the shared helper REFUSES an ambiguous id.
    expect(() => testid(root, 'email-value')).toThrow(/found 3/)
    expect(() => testid(root, 'email-row')).toThrow(/found 3/)
    // The add buttons occur once, so they stay addressable the ordinary way.
    expect(testid(root, 'add-email').tagName).toBe('BUTTON')
    expect(testid(root, 'add-enrolment').tagName).toBe('BUTTON')
  })

  it('carries no positional or sequential suffix on any id', async () => {
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()
    await click(testid(root, 'add-email'))
    await click(testid(root, 'add-enrolment'))

    // The single assertion that rejects ALL THREE rejected schemes.
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
    // Spelled out for the two a reader would actually try to write.
    expect(root.querySelector('[data-testid="email-row-0"]')).toBeNull()
    expect(root.querySelector('[data-testid="enrolment-row-0"]')).toBeNull()
  })

  it('retargets NO id when a row is deleted — position stays a property of the query', async () => {
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()

    expect(emailRowAddress(root, 0)).toBe('greta@skola.se')
    expect(emailRowAddress(root, 1)).toBe('greta@privat.se')

    await click(all(root, 'remove-email')[0])

    expect(all(root, 'email-row')).toHaveLength(2)
    // The id inventory is unchanged in SHAPE — one row's worth shorter, nothing renamed.
    expect(emailRowAddress(root, 0)).toBe('greta@privat.se')
    expect(emailRowAddress(root, 1)).toBe('greta.g@arbete.se')
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
  })

  it('puts each per-row error id in the ROW that is wrong, not in every row', async () => {
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()

    expect(testids(root)).not.toContain('email-value-error')

    // Break the SECOND email only, and empty the GY row's education code (row 0) and the GR
    // row's school year (row 1) — a different required rule per row.
    await setValue(all(root, 'email-value')[1], 'not-an-email')
    await setValue(all(root, 'education-code')[0], '')
    // Only the GR row shows a school year field, so it is the first one.
    await setValue(all(root, 'school-year')[0], '')
    testid(root, 'person-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    // Exactly ONE of the three email rows carries the error…
    expect(all(root, 'email-value-error')).toHaveLength(1)
    // …and it is the second one, reached by scoping through its row container.
    const rows = all(root, 'email-row')
    expect(rows[0].querySelector('[data-testid="email-value-error"]')).toBeNull()
    expect(text(testid(rows[1], 'email-value-error'))).toContain('e-postadress')
    expect(rows[2].querySelector('[data-testid="email-value-error"]')).toBeNull()

    // Same for the two enrolment rows, whose required fields differ by school type.
    const enrolments = all(root, 'enrolment-row')
    expect(enrolments[0].querySelector('[data-testid="education-code-error"]')).not.toBeNull()
    expect(enrolments[0].querySelector('[data-testid="school-year-error"]')).toBeNull()
    expect(enrolments[1].querySelector('[data-testid="school-year-error"]')).not.toBeNull()
    expect(enrolments[1].querySelector('[data-testid="education-code-error"]')).toBeNull()
  })

  it('shows the cancelled hint only in the enrolment row that is ticked', async () => {
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()

    expect(testids(root)).not.toContain('enrolment-cancelled-hint')
    await setValue(all(root, 'enrolment-cancelled')[1], true)

    const enrolments = all(root, 'enrolment-row')
    expect(enrolments[0].querySelector('[data-testid="enrolment-cancelled-hint"]')).toBeNull()
    expect(enrolments[1].querySelector('[data-testid="enrolment-cancelled-hint"]')).not.toBeNull()
  })

  it('swaps the civicNo ids between the two mutually exclusive branches', async () => {
    const { root } = await mountAt()

    // Masked branch: the read-only value + "Ändra", and NO input.
    expect(text(testid(root, 'civic-no-masked'))).not.toContain(LOADED_CIVIC)
    expect(root.querySelector('[data-testid="civic-no"]')).toBeNull()

    await click(testid(root, 'change-civic-no'))

    // Replace branch: the input appears and BOTH masked-branch ids are gone.
    expect(testid(root, 'civic-no').tagName).toBe('INPUT')
    expect(root.querySelector('[data-testid="civic-no-masked"]')).toBeNull()
    expect(root.querySelector('[data-testid="change-civic-no"]')).toBeNull()
    expect(testid(root, 'cancel-civic-no-change').tagName).toBe('BUTTON')

    // The soft warning is a DIFFERENT id from the required error FormField derives.
    await setValue(testid(root, 'civic-no'), '19900101-0000')
    await blur(testid(root, 'civic-no'))
    expect(testid(root, 'civic-no-warning').getAttribute('role')).toBe('status')
    expect(root.querySelector('[data-testid="civic-no-error"]')).toBeNull()
  })

  it('exposes eppn-preserved-notice only when the record holds more EPPNs than the form shows', async () => {
    const { root: one } = await mountAt()
    expect(testids(one)).not.toContain('eppn-preserved-notice')

    // Vue unmounted and mounted a second wrapper; here the clean form is left and a FRESH
    // edit view is routed to (the view loads on mount only, so it must be a new instance).
    await harness.navigateByUrl('/persons')
    getMock.mockResolvedValue(
      loadedPerson({ eduPersonPrincipalNames: ['greta@skola.se', 'greta.extra@edu.se'] }),
    )
    await harness.navigateByUrl('/persons/p1/edit')
    await settle(harness.fixture)
    const root = harness.fixture.nativeElement as HTMLElement
    expect(testid(root, 'eppn-preserved-notice').getAttribute('role')).toBe('status')
  })

  it('renders no phase-2b ids on the not-found fallback (no form, no SaveBar)', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(testids(root)).toEqual([])
  })

  // Re-expressed: Vue's "Extraneous non-props attributes" warning (and its fragment-root
  // canary) cannot occur in Angular — attribute-selector hosts carry the caller's attributes
  // natively. The Angular form of "no id dropped": nothing logged at all through every branch
  // that renders an id, and every field id sits on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logged = () =>
      [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))

    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()
    await click(testid(root, 'add-email'))
    await click(testid(root, 'add-enrolment'))
    await click(testid(root, 'change-civic-no'))
    await setValue(all(root, 'enrolment-cancelled')[0], true)
    await submit(root)

    expect(logged().filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged()).toEqual([])
    for (const id of [
      'given-name',
      'middle-name',
      'family-name',
      'eppn',
      'civic-no',
      'nationality',
    ]) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(all(root, 'email-value').every((el) => el.tagName === 'INPUT')).toBe(true)
    expect(all(root, 'enroled-at').every((el) => el.tagName === 'INPUT')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// UC-X-06 — external identifiers (context / value / globallyUnique). The gateway requires
// all three keys PRESENT but no `minLength`, so (probed live):
//   C  `{ context: "", value: "", globallyUnique: true }`  → 201 ACCEPTED (junk stored)
//   F  `externalIdentifiers: null`                          → 400
//   G  `globallyUnique: false` + real context/value         → 201 (false is a VALUE)
//   H  `globallyUnique: "true"` (a string)                  → 400
// Each has a test below that fails if the implementation forgets it.
// ---------------------------------------------------------------------------

/** The identifier rows currently rendered, reached the documented (bare, repeated) way. */
function extRows(root: Element) {
  return all(root, 'external-identifier-row')
}
function extContext(root: Element, n: number): string {
  return testid<HTMLInputElement>(extRows(root)[n], 'external-identifier-context').value
}
function extValue(root: Element, n: number): string {
  return testid<HTMLInputElement>(extRows(root)[n], 'external-identifier-value').value
}
function extUnique(root: Element, n: number): boolean {
  return testid<HTMLInputElement>(extRows(root)[n], 'external-identifier-globally-unique').checked
}

/** Fill the Nth row; only the fields named are touched. */
async function fillExt(
  root: Element,
  n: number,
  fields: { context?: string; value?: string; unique?: boolean },
) {
  const row = () => extRows(root)[n]
  if (fields.context !== undefined) {
    await setValue(testid(row(), 'external-identifier-context'), fields.context)
  }
  if (fields.value !== undefined) {
    await setValue(testid(row(), 'external-identifier-value'), fields.value)
  }
  if (fields.unique !== undefined) {
    await setValue(testid(row(), 'external-identifier-globally-unique'), fields.unique)
  }
}

/** The `externalIdentifiers` of the Nth PUT — `undefined` when the key was omitted. */
function sentIdentifiers(n = 0): unknown {
  return updated(n)['externalIdentifiers']
}

/** A loaded person carrying the two identifiers most of these specs work with. */
function personWithIdentifiers(): Person {
  return loadedPerson({
    externalIdentifiers: [
      { context: 'AD', value: 'CN=greta', globallyUnique: true },
      { context: 'SIS', value: 'sis-9', globallyUnique: false },
    ],
  })
}

/** A loaded person carrying exactly one, globallyUnique. */
function personWithOneIdentifier(): Person {
  return loadedPerson({
    externalIdentifiers: [{ context: 'AD', value: 'CN=greta', globallyUnique: true }],
  })
}

describe('PersonEditView (UC-X-06) — external identifiers: load & round-trip', () => {
  it('loads each identifier into its own row, checkbox included', async () => {
    getMock.mockResolvedValue(personWithIdentifiers())
    const { root } = await mountAt()

    expect(extRows(root)).toHaveLength(2)
    expect(extContext(root, 0)).toBe('AD')
    expect(extValue(root, 0)).toBe('CN=greta')
    expect(extUnique(root, 0)).toBe(true)
    expect(extContext(root, 1)).toBe('SIS')
    expect(extValue(root, 1)).toBe('sis-9')
    // FACT G — a loaded `false` is a SET value and must survive as an unticked box.
    expect(extUnique(root, 1)).toBe(false)
  })

  // The `globallyUnique: false` twin of the round-trip pin earlier in this file.
  it('ROUND-TRIP: a globallyUnique:false identifier, untouched, PUTs back identical', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        externalIdentifiers: [{ context: 'SIS', value: 'sis-9', globallyUnique: false }],
      }),
    )
    const { root } = await mountAt()

    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(sentIdentifiers()).toEqual([{ context: 'SIS', value: 'sis-9', globallyUnique: false }])
  })

  // The per-row preservation rule: the row re-emits the identifier from its ORIGINAL object.
  it('preserves an unknown field on an identifier it loaded and re-emitted', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(
      loadedPerson({
        externalIdentifiers: [
          { context: 'AD', value: 'CN=greta', globallyUnique: true, note: 'keep me' },
        ],
      } as unknown as Partial<Person>),
    )
    const { root } = await mountAt()

    await fillExt(root, 0, { value: 'CN=greta2' })
    await submit(root)

    expect(sentIdentifiers()).toEqual([
      { context: 'AD', value: 'CN=greta2', globallyUnique: true, note: 'keep me' },
    ])
  })
})

describe('PersonEditView (UC-X-06) — external identifiers: the triplet rule on save', () => {
  it('PUTs a newly added complete identifier, with globallyUnique a REAL boolean', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 0, { context: 'AD', value: 'CN=greta', unique: true })
    await submit(root)

    expect(sentIdentifiers()).toEqual([{ context: 'AD', value: 'CN=greta', globallyUnique: true }])
    // FACT H — `globallyUnique: "true"` is rejected 400; only this notices a string.
    const sent = sentIdentifiers() as { globallyUnique: unknown }[]
    expect(typeof sent[0].globallyUnique).toBe('boolean')
  })

  // FACT G, on the write side.
  it('PUTs globallyUnique:false for a complete row with the box unticked', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 0, { context: 'SIS', value: 'sis-9' })
    await submit(root)

    expect(sentIdentifiers()).toEqual([{ context: 'SIS', value: 'sis-9', globallyUnique: false }])
  })

  // FACT C — the whole reason this validation exists. The server would take the blank.
  it('BLOCKS the save when a row has a context but no value', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 0, { context: 'AD' })
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Identifierare krävs.')
  })

  it('BLOCKS the save when a row has a value but no context', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 0, { value: 'CN=greta' })
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Kontext krävs.')
  })

  // A tick is an EDIT, so the row is present and shouts; it is not emptiness to prune.
  it('treats a ticked box with two empty strings as a present row: BOTH errors, no PUT', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 0, { unique: true })
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Kontext krävs.')
    expect(text(root)).toContain('Identifierare krävs.')
  })

  // An accidental click on Add cannot wedge the form shut.
  it('prunes a fully empty added row: the save goes through and OMITS the key', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(testid(root, 'add-external-identifier'))
    await setValue(inputIn(field(root, 'Förnamn')), 'Annika')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect('externalIdentifiers' in updated()).toBe(false)
  })

  // FACT F — removing the last row must DELETE the key, never send null or [].
  it('OMITS the key when the last identifier is removed — never null, never []', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(personWithOneIdentifier())
    const { root } = await mountAt()

    await click(all(root, 'remove-external-identifier')[0])
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = updated()
    expect('externalIdentifiers' in sent).toBe(false)
    expect(sent['externalIdentifiers']).toBeUndefined()
  })

  it('removes only the row asked for when several are loaded', async () => {
    updateMock.mockResolvedValue(undefined)
    getMock.mockResolvedValue(personWithIdentifiers())
    const { root } = await mountAt()

    await click(all(root, 'remove-external-identifier')[0])
    await submit(root)

    expect(sentIdentifiers()).toEqual([{ context: 'SIS', value: 'sis-9', globallyUnique: false }])
  })

  // REQ-UX-11: the leave guard is only honest if an identifier-only edit counts as dirty.
  it('makes the form dirty when only an identifier changed', async () => {
    getMock.mockResolvedValue(personWithOneIdentifier())
    const { root } = await mountAt()

    await fillExt(root, 0, { unique: false })
    await navigate('/persons')

    expect(router.url).toBe('/persons/p1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })
})

describe('PersonEditView external identifier data-testid (D23 / UC-X-06)', () => {
  it('gives every identifier row the SAME bare id, one per row', async () => {
    getMock.mockResolvedValue(personWithIdentifiers())
    const { root } = await mountAt()

    expect(extRows(root)).toHaveLength(2)
    expect(all(root, 'external-identifier-context')).toHaveLength(2)
    expect(all(root, 'external-identifier-globally-unique')).toHaveLength(2)
    // The guard rail: the shared helper REFUSES the ambiguous id.
    expect(() => testid(root, 'external-identifier-row')).toThrow(/found 2/)
    expect(() => testid(root, 'external-identifier-value')).toThrow(/found 2/)
    // The add button occurs once, so it stays addressable the ordinary way.
    expect(testid(root, 'add-external-identifier').tagName).toBe('BUTTON')
  })

  it('carries no positional or sequential suffix on any identifier id', async () => {
    getMock.mockResolvedValue(personWithOneIdentifier())
    const { root } = await mountAt()
    await click(testid(root, 'add-external-identifier'))

    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
    expect(root.querySelector('[data-testid="external-identifier-row-0"]')).toBeNull()
  })

  it('lands each id on the CONTROL a test drives, checkbox included', async () => {
    getMock.mockResolvedValue(personWithOneIdentifier())
    const { root } = await mountAt()

    expect([...root.querySelectorAll('.form-field[data-testid]')]).toEqual([])
    const row = extRows(root)[0]
    expect(testid(row, 'external-identifier-context').tagName).toBe('INPUT')
    expect(testid(row, 'external-identifier-value').tagName).toBe('INPUT')
    // FACT H, asserted structurally: a checkbox cannot yield the string the gateway 400s on.
    const box = testid(row, 'external-identifier-globally-unique')
    expect(box.tagName).toBe('INPUT')
    expect(box.getAttribute('type')).toBe('checkbox')
  })

  it('puts each per-row error id in the ROW that is wrong, not in every row', async () => {
    getMock.mockResolvedValue(personWithIdentifiers())
    const { root } = await mountAt()
    expect(testids(root)).not.toContain('external-identifier-value-error')

    // Break the SECOND row only.
    await fillExt(root, 1, { value: '' })
    await submit(root)

    expect(all(root, 'external-identifier-value-error')).toHaveLength(1)
    const rows = extRows(root)
    expect(rows[0].querySelector('[data-testid="external-identifier-value-error"]')).toBeNull()
    expect(text(testid(rows[1], 'external-identifier-value-error'))).toContain(
      'Identifierare krävs.',
    )
  })

  // Re-expressed as above: no console output at all, and the row ids sit on their controls.
  it('drops no identifier id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    getMock.mockResolvedValue(personWithOneIdentifier())
    const { root } = await mountAt()
    await click(testid(root, 'add-external-identifier'))
    await fillExt(root, 1, { unique: true })
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    expect(all(root, 'external-identifier-context').every((el) => el.tagName === 'INPUT')).toBe(
      true,
    )
  })
})

describe('PersonEditView — soft duty/enrolment warning (client-side only)', () => {
  const oneDuty = {
    data: [{ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Lärare' } as Duty],
    pageToken: null,
  }

  it('warns but still saves when a person with a duty has an active enrolment', async () => {
    dutyListMock.mockResolvedValue(oneDuty)
    getMock.mockResolvedValue(personWithRows())
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    expect(dutyListMock).toHaveBeenCalledWith({ person: 'p1', limit: 1 })
    expect(testid(root, 'enrolment-duty-warning').getAttribute('role')).toBe('status')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('ignores cancelled enrolments, then warns as soon as one is added', async () => {
    dutyListMock.mockResolvedValue(oneDuty)
    getMock.mockResolvedValue(
      loadedPerson({
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'FS', cancelled: true }],
      }),
    )
    const { root } = await mountAt()
    expect(testids(root)).not.toContain('enrolment-duty-warning')

    await click(testid(root, 'add-enrolment'))
    expect(testids(root)).toContain('enrolment-duty-warning')
  })

  it('stays silent without a duty, and when the duty read fails', async () => {
    dutyListMock.mockRejectedValue(new Error('boom'))
    getMock.mockResolvedValue(personWithRows())
    const { root } = await mountAt()

    expect(all(root, 'enrolment-row')).toHaveLength(2)
    expect(testids(root)).not.toContain('enrolment-duty-warning')
  })
})

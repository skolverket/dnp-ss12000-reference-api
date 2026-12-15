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
import { dynamicBreadcrumbLabel } from '@/composables'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testids } from '../../../testing/testid'
import { DutyEditView } from './duty-edit-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite and useDutyReferences stay REAL, so this exercises the actual batch-lookup
// name resolution and the actual onFieldErrors seam.
//   duties.get / duties.update            — the record read + the PUT under test
//   persons.lookup / organisations.lookup — useDutyReferences' batch name lookups
//   persons.list  / organisations.list    — the two pickers (they fetch on open)
let getMock: MockInstance<typeof duties.get>
let updateMock: MockInstance<typeof duties.update>
let orgListMock: MockInstance<typeof organisations.list>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let personListMock: MockInstance<typeof persons.list>
let personLookupMock: MockInstance<typeof persons.lookup>
let personGetMock: MockInstance<typeof persons.get>

/**
 * A loaded duty in the INGEST shape: both references carry NOTHING but the id
 * (REQ-BE-02) — which is exactly why the pickers have to be seeded from the batch lookups.
 * It also carries a field the TS model does not declare (no-data-loss rule).
 */
function loadedDuty(overrides: Partial<Duty> = {}): Duty {
  return {
    id: 'd1',
    person: { id: 'p1' },
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    serverOnlyField: 'keep-me',
    ...overrides,
  } as Duty
}

function org(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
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

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host).
// Both pickers render a dependency-order create link when they come up empty.
const routes: Routes = [
  { path: 'duties', component: Stub },
  { path: 'duties/:id/edit', component: DutyEditView, canDeactivate: [leaveGuard] },
  { path: 'duties/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
  { path: 'persons/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id = 'd1') {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/duties/${id}/edit`)
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

/** VTU `wrapper.unmount()` before a second `mountAt` in the same test. */
function unmount() {
  TestBed.resetTestingModule()
}

function field(root: Element, label: string) {
  const formField = [...root.querySelectorAll('.form-field')].find((f) =>
    text(f.querySelector('.form-field__label')!).startsWith(label),
  )
  if (!formField) throw new Error(`FormField not found for label: ${label}`)
  return formField
}

const { click, submit, navigate } = userActions(() => harness.fixture)

/** VTU `findComponent(X)` inside `formField`: the component instance itself. */
function componentIn<T>(type: new (...args: never[]) => T, formField: Element): T {
  const match = harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((debug) => formField.contains(debug.nativeElement as Node))
  if (!match) throw new Error(`${type.name} not found in the field`)
  return match.componentInstance as T
}

const rolePicker = (root: Element) => componentIn(SelectField, field(root, 'Roll'))
const orgPicker = (root: Element) => componentIn(ReferencePicker, field(root, 'Skolenhet'))
const personPicker = (root: Element) => componentIn(ReferencePicker, field(root, 'Person'))

/** Enum select: set SelectField's model, exactly as a user selection does. */
async function selectDutyRole(root: Element, value: string) {
  rolePicker(root).value.set(value)
  await settle(harness.fixture)
}
/**
 * Selection shortcuts. The full open/search/select interaction against the REAL picker has
 * its own tests below. Emitting '' is exactly what the picker's own clear does.
 */
async function setDutyAt(root: Element, value: string) {
  orgPicker(root).valueChange.emit(value)
  await settle(harness.fixture)
}
async function setPerson(root: Element, value: string) {
  personPicker(root).valueChange.emit(value)
  await settle(harness.fixture)
}

/** The person field's clear affordance — the PICKER'S OWN control (REQ-UX-15). */
function personClear(root: Element) {
  return field(root, 'Person').querySelector('.reference-picker__clear') ?? undefined
}

function saveButton(root: Element) {
  return [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Spara')
}

/** The single Duty object of the Nth `duties.update` call. */
function sentDuty(n = 0): Duty {
  const items = updateMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  getMock = vi.spyOn(duties, 'get').mockResolvedValue(loadedDuty())
  updateMock = vi.spyOn(duties, 'update')
  // The batch lookups that NAME the two loaded references.
  personLookupMock = vi
    .spyOn(persons, 'lookup')
    .mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
  orgLookupMock = vi
    .spyOn(organisations, 'lookup')
    .mockResolvedValue(page([org('org-1', 'Vasa skola')]))
  // The picker sources (only hit when a dropdown is opened).
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(page([org('org-1', 'Vasa skola')]))
  personListMock = vi
    .spyOn(persons, 'list')
    .mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
  // The soft enrolment check reads the person on every pick; no enrolment by default.
  personGetMock = vi.spyOn(persons, 'get').mockResolvedValue(person('p2', 'Bo', 'Berg'))

  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('DutyEditView (UC-DUT-03 edit) — prefill', () => {
  it('loads by route param and prefills every field, the pickers showing NAMES not UUIDs', async () => {
    const { root } = await mountAt('d1')

    expect(getMock).toHaveBeenCalledWith('d1')

    // The enum select holds the EXACT contract literal.
    expect(rolePicker(root).value()).toBe('Lärare')

    // Both pickers hold the loaded ids...
    expect(orgPicker(root).value()).toBe('org-1')
    expect(personPicker(root).value()).toBe('p1')

    // ...and are SEEDED with the names the batch lookups resolved.
    expect(orgPicker(root).selectedLabel()).toBe('Vasa skola')
    expect(personPicker(root).selectedLabel()).toBe('Anna Andersson')
    expect(orgPicker(root).selectedLabel()).not.toContain('org-1')
    expect(personPicker(root).selectedLabel()).not.toContain('p1')

    // ...and that is what actually reaches the two inputs the user reads.
    const orgInput = field(root, 'Skolenhet').querySelector('input') as HTMLInputElement
    const personInput = field(root, 'Person').querySelector('input') as HTMLInputElement
    expect(orgInput.value).toBe('Vasa skola')
    expect(personInput.value).toBe('Anna Andersson')

    // The id is shown read-only in the metadata section — never an input.
    expect(text(root)).toContain('d1')
    expect(root.querySelector('details')).toBeNull()
    const inputValues = [...root.querySelectorAll('input')].map((i) => i.value)
    expect(inputValues).not.toContain('d1')
  })

  it('costs exactly THREE calls to load: the record plus ONE lookup per entity type', async () => {
    await mountAt('d1')

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1'] })
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1'] })
    // The pickers fetch only when OPENED, so they add nothing on load.
    expect(orgListMock).not.toHaveBeenCalled()
    expect(personListMock).not.toHaveBeenCalled()
  })

  it('skips the persons lookup for a duty with no person (TWO calls)', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()

    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(personPicker(root).value()).toBe('')
  })

  it('prefers an embedded displayName when the server did expand it', async () => {
    getMock.mockResolvedValue(loadedDuty({ dutyAt: { id: 'org-1', displayName: 'Vasa skola' } }))
    orgLookupMock.mockResolvedValue(page([]))
    const { root } = await mountAt()

    expect(orgPicker(root).selectedLabel()).toBe('Vasa skola')
  })

  it('seeds NO label rather than a UUID when a name cannot be resolved at all', async () => {
    personLookupMock.mockResolvedValue(page([]))
    orgLookupMock.mockResolvedValue(page([]))
    const { root } = await mountAt()

    // The picker's documented fallback takes over; a raw UUID is never written into the input.
    expect(orgPicker(root).selectedLabel()).toBe('')
    expect(personPicker(root).selectedLabel()).toBe('')
  })

  it('shows a quiet notice (no toast) when a name lookup fails, and still holds the ids', async () => {
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt()

    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    expect(orgPicker(root).value()).toBe('org-1')
  })

  it('sets the breadcrumb label to the dutyRole label (a duty has no name)', async () => {
    getMock.mockResolvedValue(loadedDuty({ dutyRole: 'Förskollärare' }))
    await mountAt()
    expect(dynamicBreadcrumbLabel()()).toBe('Förskollärare')
  })

  // UC-INF-45 — the same crumb, for a role the catalogs do not list (`dutyRole` has NO enum
  // in duty.schema.json): the trail must read the raw value, never `duties.dutyRole.Teacher`.
  it('sets the breadcrumb to the raw wire value for an UNKNOWN dutyRole', async () => {
    getMock.mockResolvedValue(loadedDuty({ dutyRole: 'Teacher' as Duty['dutyRole'] }))
    await mountAt()
    expect(dynamicBreadcrumbLabel()()).toBe('Teacher')
    expect(dynamicBreadcrumbLabel()()).not.toContain('duties.dutyRole')
  })

  it('shows a skeleton while loading, then the form', async () => {
    let resolve!: (d: Duty) => void
    getMock.mockReturnValue(new Promise<Duty>((r) => (resolve = r)))

    const { root } = await mountAt('d1')

    expect(root.querySelector('.duty-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolve(loadedDuty())
    await settle(harness.fixture)
    expect(root.querySelector('.duty-edit__skeleton')).toBeNull()
    expect(root.querySelector('form')).not.toBeNull()
  })

  // The ordering that makes the names reach the inputs: the form must not be revealed until
  // the lookups have settled, so the pickers mount with the label already in hand.
  it('keeps the skeleton up until the reference names have resolved', async () => {
    let resolveOrgLookup!: (p: ListResponse<Organisation>) => void
    orgLookupMock.mockReturnValue(
      new Promise<ListResponse<Organisation>>((r) => (resolveOrgLookup = r)),
    )

    const { root } = await mountAt('d1')

    // The record has arrived, but a name has not — the form is still not revealed.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(root.querySelector('.duty-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolveOrgLookup(page([org('org-1', 'Vasa skola')]))
    await settle(harness.fixture)

    expect(root.querySelector('form')).not.toBeNull()
    // The picker mounted WITH the name, so the input carries it from the first paint.
    const orgInput = field(root, 'Skolenhet').querySelector('input') as HTMLInputElement
    expect(orgInput.value).toBe('Vasa skola')
  })

  it('renders the not-found fallback with a back link on load failure (never stranded)', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Tjänstgöringen kunde inte hämtas')
    expect(root.querySelector('form')).toBeNull()
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()

    // A duty that never loaded has no references to resolve → ZERO lookups.
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).not.toHaveBeenCalled()

    await click(back!)
    expect(router.url).toBe('/duties')
  })
})

// THE ACCEPTANCE CRITERION: one PUT /duties, a one-item array, the UNCHANGED id (the
// endpoint is an upsert keyed by id), and the edited fields applied.
describe('DutyEditView — the PUT payload', () => {
  it('sends ONE PUT with a one-item array, the unchanged id and the edited fields', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentDuty()
    expect(sent.id).toBe('d1')
    // The VALUE stays the exact contract literal (REQ-UX-13), not a label.
    expect(sent.dutyRole).toBe('Rektor')
    expect(sent.dutyAt).toEqual({ id: 'org-1' })
    expect(sent.person).toEqual({ id: 'p1' })

    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
    expect(toasts[0].message).toBe('Tjänstgöringen uppdaterades')
    expect(router.url).toBe('/duties/d1')
  })

  // THE EASY MISTAKE: `meta` is readOnly/server-owned, so it must be STRIPPED even though
  // the loaded record carries one.
  it('sends NO `meta` key, even though the loaded duty had one', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    const sent = sentDuty()
    expect('meta' in sent).toBe(false)
    expect(sent.meta).toBeUndefined()
  })

  it('round-trips a field the TS model does not declare (no data loss)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect((sentDuty() as unknown as Record<string, unknown>)['serverOnlyField']).toBe('keep-me')
  })

  it('rewrites the references as BARE ObjectReferences (a readOnly displayName is never echoed)', async () => {
    getMock.mockResolvedValue(
      loadedDuty({
        dutyAt: { id: 'org-1', displayName: 'Vasa skola' },
        person: { id: 'p1', displayName: 'Anna Andersson' },
      }),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(sentDuty().dutyAt).toEqual({ id: 'org-1' })
    expect(sentDuty().person).toEqual({ id: 'p1' })
  })

  it('changing the organisation through the real picker sends the new reference', async () => {
    orgListMock.mockResolvedValue(
      page([org('org-1', 'Vasa skola'), org('org-9', 'Nobelgymnasiet')]),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(field(root, 'Skolenhet').querySelector('.reference-picker__trigger')!)
    const option = [...field(root, 'Skolenhet').querySelectorAll('.reference-picker__item')].find(
      (o) => text(o).includes('Nobelgymnasiet'),
    )
    expect(option).toBeTruthy()
    await click(option!)

    await submit(root)

    expect(sentDuty().dutyAt).toEqual({ id: 'org-9' })
  })
})

// THE MOST IMPORTANT BEHAVIOUR, INVERTED BY UC-INF-27: `person` is REQUIRED by
// duty.schema.json (C9). Clearing BLOCKS the save instead of shaping it, so the key can
// never leave as absent, as `{id:''}` or as `null`.
describe('DutyEditView — the required person on edit (UC-INF-27)', () => {
  // The picker's built-in clear is the ONE clear affordance on this screen (REQ-UX-15).
  it('offers exactly one clear affordance, and only while a person is set', async () => {
    const { root } = await mountAt()
    expect(personClear(root)).toBeTruthy()
    expect(field(root, 'Person').querySelectorAll('.reference-picker__clear')).toHaveLength(1)
    // No labelled clear button was added alongside it.
    expect([...root.querySelectorAll('button')].map((b) => text(b).trim())).not.toContain(
      'Rensa person',
    )

    await click(personClear(root)!)
    expect(personClear(root)).toBeUndefined()
  })

  it('has no clear affordance for a duty that never had a person', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()
    expect(personClear(root)).toBeUndefined()
  })

  // REPLACES "OMITS the `person` key entirely after clearing": there is no payload at all.
  it('BLOCKS the save after clearing the person: no PUT at all', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(personClear(root)!)
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Person'))).toContain('Person krävs.')
  })

  // After a RE-PICK the form no longer matches the loaded record: validity is driven by the
  // live form state rather than by what was loaded.
  it('still blocks when cleared AFTER re-picking a different person', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setPerson(root, 'p9')
    await click(personClear(root)!)
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Person'))).toContain('Person krävs.')
  })

  // REPLACES "keeps the key absent for a duty that arrived without a person": such a duty
  // now opens INVALID, and no person is invented for it (D5).
  it('blocks a duty that arrived WITHOUT a person, until one is picked', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Person'))).toContain('Person krävs.')

    // Supplying one unblocks it, and the PUT carries the reference.
    await setPerson(root, 'p9')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentDuty()
    expect('person' in sent).toBe(true)
    expect(sent.person).toEqual({ id: 'p9' })
    // The rest of the record is still intact — nothing else moved.
    expect(sent.id).toBe('d1')
    expect(sent.dutyAt).toEqual({ id: 'org-1' })
    expect((sent as unknown as Record<string, unknown>)['serverOnlyField']).toBe('keep-me')
  })

  it('changing the person to a different picked value sends the new reference', async () => {
    personListMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p9', 'Bertil', 'Berg')]),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(field(root, 'Person').querySelector('.reference-picker__trigger')!)
    const option = [...field(root, 'Person').querySelectorAll('.reference-picker__item')].find(
      (o) => text(o).includes('Bertil Berg'),
    )
    expect(option).toBeTruthy()
    await click(option!)

    await submit(root)

    expect(sentDuty().person).toEqual({ id: 'p9' })
  })

  it('adds a person to a duty that had none', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setPerson(root, 'p9')
    await submit(root)

    expect(sentDuty().person).toEqual({ id: 'p9' })
  })
})

// The cleared person, as a BLOCKING ERROR (UC-INF-27) — replaces "the cleared-person nudge".
describe('DutyEditView — the cleared person BLOCKS (UC-INF-27)', () => {
  const OLD_NUDGE = 'Personen är rensad.'

  it('shows no error at all on a freshly loaded form (a valid record is not nagged)', async () => {
    const { root } = await mountAt()
    expect(root.querySelector('.duty-edit__warning')).toBeNull()
    expect(field(root, 'Person').querySelector('.form-field__error')).toBeNull()
  })

  it('renders a BLOCKING field error — not a soft status — when the loaded person is removed', async () => {
    const { root } = await mountAt()

    await click(personClear(root)!)

    // The old warning element and its copy are gone.
    expect(root.querySelector('.duty-edit__warning')).toBeNull()
    expect(text(root)).not.toContain(OLD_NUDGE)
    // In its place: the field's own error, on the field it belongs to.
    const error = field(root, 'Person').querySelector('.form-field__error')
    expect(error).not.toBeNull()
    expect(text(error!)).toContain('Person krävs.')
  })

  it('the error disappears again when another person is picked', async () => {
    const { root } = await mountAt()

    await click(personClear(root)!)
    expect(field(root, 'Person').querySelector('.form-field__error')).not.toBeNull()

    await setPerson(root, 'p9')
    expect(field(root, 'Person').querySelector('.form-field__error')).toBeNull()
  })

  // A duty that arrived without a person is told on the submit attempt, not on arrival.
  it('tells a duty that arrived with no person too, once a submit is attempted', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(root.querySelector('.duty-edit__warning')).toBeNull()
    expect(text(field(root, 'Person').querySelector('.form-field__error')!)).toContain(
      'Person krävs.',
    )
  })

  it('GATES Save: no PUT, no navigation, and still ONE primary on screen (REQ-UX-18)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(personClear(root)!)
    // Save is not DISABLED — the house pattern submits and reports; the submit is refused.
    expect(saveButton(root)!.getAttribute('disabled')).toBeNull()

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(router.url).toBe('/duties/d1/edit')
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })
})

// UC-INF-31 — a duty that CANNOT be saved must say WHY. Asserted in BOTH directions: present
// for a record that ARRIVED without the field, absent when the user EMPTIES one that was there.
describe('DutyEditView — UC-INF-31: a duty that loaded INCOMPLETE explains itself', () => {
  function legacyNotice(root: Element) {
    return root.querySelector('.duty-edit__legacy-notice')
  }
  function personError(root: Element) {
    return field(root, 'Person').querySelector('.form-field__error')
  }

  it('states that the RECORD arrived without a person, and why the field is needed', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()

    const notice = legacyNotice(root)
    expect(notice).not.toBeNull()
    // A status, not an error: the user has done nothing wrong (REQ-UX-17).
    expect(notice!.getAttribute('role')).toBe('status')

    const noticeText = text(notice!)
    // (a) the gap came with the RECORD, not from an edit the user made...
    expect(noticeText).toContain('saknade person när den lästes in')
    // (b) ...WHY the field is required — DNP provisioning, not "the API rejects it" (D5)...
    expect(noticeText).toContain('DNP-provisionering till Skolverket')
    // (c) ...and that the record must be completed before it can be saved.
    expect(noticeText).toContain('innan tjänstgöringen kan sparas')

    // DISTINGUISHABLE from the ordinary required error, which has not armed yet on load.
    expect(personError(root)).toBeNull()
    expect(root.querySelector('.duty-edit__warning')).toBeNull()
  })

  // THE OTHER DIRECTION: the emptiness is the user's own doing — no notice.
  it('does NOT appear when the user CLEARS a person that WAS present', async () => {
    const { root } = await mountAt()
    expect(legacyNotice(root)).toBeNull()

    await click(personClear(root)!)

    // The ordinary required error arms...
    expect(text(personError(root)!)).toContain('Person krävs.')
    // ...and the record-level claim stays absent.
    expect(legacyNotice(root)).toBeNull()
    expect(text(root)).not.toContain('saknade person när den lästes in')
  })

  // It describes the LOADED RECORD, not the current input.
  it('PERSISTS after the user picks a person and clears the field again', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()
    expect(legacyNotice(root)).not.toBeNull()

    await setPerson(root, 'p9')
    expect(legacyNotice(root)).not.toBeNull()

    await setPerson(root, '')
    expect(legacyNotice(root)).not.toBeNull()
  })

  // The notice EXPLAINS the block; it does not lift it. Asserted on the WIRE (C3).
  it('explains the block without weakening it: no PUT until a person is picked', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(legacyNotice(root)).not.toBeNull()
    expect(text(personError(root)!)).toContain('Person krävs.')

    await setPerson(root, 'p9')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentDuty()
    expect('person' in sent).toBe(true)
    expect(sent.person).toEqual({ id: 'p9' })
    // Nothing else moved to get there — no person was invented for the user (D5).
    expect(sent.id).toBe('d1')
    expect(sent.dutyAt).toEqual({ id: 'org-1' })
  })

  // REQ-UX-18 / REQ-UX-15: the notice adds no control at all.
  it('adds no button of its own, so the screen still has exactly ONE primary', async () => {
    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()

    expect(legacyNotice(root)!.querySelectorAll('button')).toHaveLength(0)
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Spara')
  })
})

describe('DutyEditView — validation and submit mechanics', () => {
  it('blocks submit with an inline error when dutyAt is cleared; makes no API call', async () => {
    const { root } = await mountAt()

    await setDutyAt(root, '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Skolenhet'))).toContain('Skolenhet krävs.')
  })

  it('blocks submit with an inline error when dutyRole is cleared; makes no API call', async () => {
    const { root } = await mountAt()

    await selectDutyRole(root, '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Roll'))).toContain('Roll krävs.')
  })

  // The UC-ORG-02 double-submit regression: Save is a type="submit" button and the form's
  // (submit) is the ONLY handler, so a click and Enter each fire it once.
  it('clicking Save submits exactly once', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    const save = saveButton(root)!
    expect(save.getAttribute('type')).toBe('submit')
    await click(save)

    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('Enter (the native form submit) submits exactly once', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

// The 400: no field information at all, so the server's message is rendered in the SaveBar
// and NEVER attributed to a field by guessing.
describe('DutyEditView — server 400 (UC-X-01 seam)', () => {
  it("renders the server's message as a form-level error and does not navigate", async () => {
    updateMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Person hittades inte.' }),
    )
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Person hittades inte.')
    // Vue: push not called with duty-detail, route still duty-edit.
    expect(router.url).toBe('/duties/d1/edit')
    // The error toast was suppressed (onFieldErrors returned true).
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('does NOT fabricate a per-field error from the message text', async () => {
    updateMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Person hittades inte.' }),
    )
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(field(root, 'Person').querySelector('.form-field__error')).toBeNull()
    expect(field(root, 'Skolenhet').querySelector('.form-field__error')).toBeNull()
    expect(field(root, 'Roll').querySelector('.form-field__error')).toBeNull()
  })
})

describe('DutyEditView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from an unchanged (clean) form', async () => {
    await mountAt()
    await harness.navigateByUrl('/duties')
    await settle(harness.fixture)
    expect(router.url).toBe('/duties')
  })

  it('shows the confirm dialog when leaving an edited form (navigation held)', async () => {
    const { root } = await mountAt()
    await selectDutyRole(root, 'Rektor')

    await navigate('/duties')

    expect(router.url).toBe('/duties/d1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountAt()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await selectDutyRole(root, 'Rektor')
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

  it('treats a cleared person as an unsaved change', async () => {
    const { root } = await mountAt()
    await click(personClear(root)!)

    await navigate('/duties')

    expect(router.url).toBe('/duties/d1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  it('confirming the dialog completes the navigation', async () => {
    const { root } = await mountAt()
    await selectDutyRole(root, 'Rektor')

    await navigate('/duties')
    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/duties')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountAt()
    await selectDutyRole(root, 'Rektor')

    await navigate('/duties')
    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/duties/d1/edit')
    // Vue: `findComponent(AppDialog).exists()` — the dialog component is still mounted
    // (closed, its body destroyed), i.e. the view was not torn down.
    expect(root.querySelector('app-dialog')).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(router.url).toBe('/duties/d1')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// UC-X-04 — stale-edit protection. The comparison matrix lives in useStaleEditGuard.spec.ts;
// this proves the wiring on this view, and that the check does NOT re-pay for the lookups.
describe('DutyEditView — stale-edit protection (UC-X-04)', () => {
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  function dialogButton(label: string) {
    return [
      ...document.body.querySelector('.app-dialog__content')!.querySelectorAll('button'),
    ].find((b) => text(b).includes(label))
  }

  it('sends the PUT with no warning when meta.modified is unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentDuty().dutyRole).toBe('Rektor')
  })

  it('WARNS before the PUT when meta.modified changed, and sends nothing', async () => {
    getMock.mockResolvedValueOnce(loadedDuty()).mockResolvedValue(loadedDuty({ meta: V2 }))
    const { root } = await mountAt('d1')

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // One primary on the screen even with the warning open (REQ-UX-18).
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('"save anyway" PUTs the edits, with `meta` still stripped', async () => {
    getMock.mockResolvedValueOnce(loadedDuty()).mockResolvedValue(loadedDuty({ meta: V2 }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentDuty().dutyRole).toBe('Rektor')
    expect('meta' in (sentDuty() as unknown as Record<string, unknown>)).toBe(false)
  })

  it('the check costs ONE duty GET and NO extra lookups; a reload re-GETs but reuses the names', async () => {
    getMock
      .mockResolvedValueOnce(loadedDuty())
      .mockResolvedValue(loadedDuty({ dutyRole: 'Kurator', meta: V2 }))
    const { root } = await mountAt('d1')

    // Load: the record plus one lookup per entity type.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)

    await selectDutyRole(root, 'Rektor')
    expect(getMock).toHaveBeenCalledTimes(1)

    await submit(root)

    // The check needs only `meta.modified`, so the two lookups are NOT repeated.
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)

    // A reload re-runs load() in full: a THIRD record GET — but no new lookups, the
    // asked-id registry already holds p1 / org-1.
    await click(dialogButton('Läs in serverns version')!)
    // 06 trap 3: the reload re-renders the form (skeleton → form), so settle once more.
    await settle(harness.fixture)

    expect(updateMock).not.toHaveBeenCalled()
    expect(getMock).toHaveBeenCalledTimes(3)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    // The server's version replaced the user's edit.
    expect(rolePicker(root).value()).toBe('Kurator')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). Guards the two near-duplicate forms against
// DRIFTING apart, and covers the two conditional ids only this screen has — each asserted
// ABSENT in the ordinary case as well as present in its own.
// ---------------------------------------------------------------------------

describe('DutyEditView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions — matching the create form', async () => {
    const { root } = await mountAt('d1')

    expect(testids(root)).toEqual([
      'duty-form',
      'duty-at',
      'duty-role',
      'person',
      // Read-only here, but the SAME id as the create form's editable override.
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="record-id"]')!).trim()).toBe('d1')
  })

  it('lands each id on the CONTROL the test drives, not on a FormField wrapper', async () => {
    const { root } = await mountAt()

    const get = (id: string) => root.querySelector(`[data-testid="${id}"]`)!
    expect(get('duty-at').getAttribute('role')).toBe('combobox')
    expect(get('person').getAttribute('role')).toBe('combobox')
    expect(get('duty-role').getAttribute('role')).toBe('combobox')
    expect(get('duty-form').tagName).toBe('FORM')
    expect(get('record-id').tagName).toBe('DD')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountAt()

    expect(testids(root)).not.toContain('person-error')

    await setDutyAt(root, '')
    await setPerson(root, '')
    await submit(root)

    expect(testids(root)).toEqual([
      'duty-form',
      'duty-at',
      'duty-at-error',
      'duty-role',
      'person',
      'person-error',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="person-error"]')!)).toContain('Person krävs.')
  })

  // UC-INF-31. `incomplete-record-notice` has to be distinguishable from the field's own
  // required error, which is the entire reason that element exists.
  it('exposes incomplete-record-notice only for a record that loaded without a person', async () => {
    const { root: ordinary } = await mountAt()
    expect(testids(ordinary)).not.toContain('incomplete-record-notice')
    unmount()

    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()

    // First in the form: it is the premise the person error below is a symptom of.
    expect(testids(root)[1]).toBe('incomplete-record-notice')
    expect(
      root.querySelector('[data-testid="incomplete-record-notice"]')!.getAttribute('role'),
    ).toBe('status')
    // …and it is a DIFFERENT element from the required error.
    await submit(root)
    expect(text(root.querySelector('[data-testid="person-error"]')!)).toContain('Person krävs.')
  })

  it('exposes reference-lookup-failed only when a name lookup degraded', async () => {
    const { root: ordinary } = await mountAt()
    expect(testids(ordinary)).not.toContain('reference-lookup-failed')
    unmount()

    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Fel.' }))
    const { root } = await mountAt()

    const notice = root.querySelector('[data-testid="reference-lookup-failed"]')
    expect(notice).not.toBeNull()
    expect(notice!.getAttribute('role')).toBe('status')
    // Degraded, never blocking: the form and its actions are still there.
    expect(root.querySelector('[data-testid="save"]')).not.toBeNull()
  })

  it('exposes form-error for a server 400', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt()

    expect(root.querySelector('[data-testid="form-error"]')).toBeNull()

    await selectDutyRole(root, 'Rektor')
    await submit(root)

    expect(text(root.querySelector('[data-testid="form-error"]')!)).toContain('Ogiltig referens.')
  })

  it('renders no phase-2a ids on the not-found fallback (no form, no SaveBar)', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(testids(root)).toEqual([])
  })

  // Re-expressed: Vue's warning cannot occur in Angular (no fallthrough attributes); no
  // console output at all and every field id on its control is the Angular form of
  // "no id dropped".
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    getMock.mockResolvedValue(loadedDuty({ person: undefined }))
    const { root } = await mountAt()
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['duty-at', 'person']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(root.querySelector('button[data-testid="duty-role"]')).not.toBeNull()
  })
})

describe('DutyEditView — soft enrolment warning (client-side only)', () => {
  it('warns but still saves when a newly picked person has an active enrolment', async () => {
    personGetMock.mockResolvedValue({
      ...person('p2', 'Bo', 'Berg'),
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 9 }],
    })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()
    // Checked on pick only: the person the duty loaded with costs no extra read.
    expect(personGetMock).not.toHaveBeenCalled()
    expect(testids(root)).not.toContain('person-enrolled-warning')

    await setPerson(root, 'p2')
    expect(personGetMock).toHaveBeenCalledWith('p2')
    expect(testids(root)).toContain('person-enrolled-warning')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

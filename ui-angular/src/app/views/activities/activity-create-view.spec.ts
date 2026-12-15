import { Component, type Type } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import {
  ApiError,
  activities,
  duties,
  groups,
  organisations,
  persons,
  skolverketOpenData,
} from '@/api'
import type { Activity, Duty, Group, ListResponse, Organisation, Person } from '@/api'
import { SelectField, useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { PICKER_PAGE_SIZE } from '@/components/pickerSources'
import { leaveGuard } from '@/leave-guard'
import { setSkolverketEnvironment } from '@/composables'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { ActivityCreateView } from './activity-create-view'
import { stubLocalStorage, text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite stay real — they just push toasts — so the real success + onFieldErrors seam
// runs. THREE list endpoints back the three pickers (groups, duties, organisations).
// `activities.list` is still spied but backs no picker: `parentActivity` is a Skolverket id.
let personLookupMock: MockInstance<typeof persons.lookup>
let createMock: MockInstance<typeof activities.create>
let activityListMock: MockInstance<typeof activities.list>
let orgListMock: MockInstance<typeof organisations.list>
let groupListMock: MockInstance<typeof groups.list>
let dutyListMock: MockInstance<typeof duties.list>
// The two school-type checks against a Skolverket test activity read the school unit (for its
// code), Skolverket's school types for it, and the picked groups. Only asked once a test
// activity is known, which by default (open data DOWN) it never is.
let orgGetMock: MockInstance<typeof organisations.get>
let schoolTypesMock: MockInstance<typeof skolverketOpenData.schoolTypesOfSchoolUnit>
let groupLookupMock: MockInstance<typeof groups.lookup>

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * A Skolverket activity id. It is a UUID because Skolverket's ids are UUIDs and because the
 * gateway enforces `format: "uuid"` on `ObjectReference.id`.
 */
const PARENT_ID = '9b2f6d40-1c3e-4a55-9f0a-77c1b0d9e412'

function org(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}
function group(id: string, displayName: string): Group {
  return { id, displayName, groupType: 'Klass', organisation: { id: 'org-1' } }
}
function duty(id: string, personName: string): Duty {
  return {
    id,
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
    person: { id: `p-${id}`, displayName: personName },
  }
}
function activity(id: string, displayName: string): Activity {
  return {
    id,
    displayName,
    activityType: 'Undervisning',
    groups: [{ id: 'g-1' }],
    organisation: { id: 'org-1' },
  }
}
function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard. Every picker renders a dependency-order
// create link when it comes up empty, hence the three `/x/new` stubs.
const routes: Routes = [
  { path: 'activities', component: Stub },
  { path: 'activities/new', component: ActivityCreateView, canDeactivate: [leaveGuard] },
  { path: 'activities/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
  { path: 'groups/new', component: Stub },
  { path: 'duties/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/activities/new')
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

/** The component instance of type `type` rendered inside the field labelled `label`. */
function componentIn<T>(root: Element, label: string, type: Type<T>): T {
  const host = field(root, label)
  const match = harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((de) => host.contains(de.nativeElement as Node))
  if (!match) throw new Error(`${type.name} not found in field: ${label}`)
  return match.injector.get(type)
}

const picker = (root: Element, label: string) => componentIn(root, label, ReferencePicker)

const { click, setValue, submit, navigate } = userActions(() => harness.fixture)

async function blur(el: Element) {
  el.dispatchEvent(new Event('blur'))
  await settle(harness.fixture)
}

/**
 * Selection shortcuts. The two MULTI editors add through the picker's `selected` output (it
 * carries the label the row renders); the two single-value fields emit their value change,
 * exactly as their components do. The full open/search/select interaction against the REAL
 * pickers has its own test below. (Vue: `findComponent(…).vm.$emit(…)`.)
 */
async function addGroup(root: Element, id: string, label: string) {
  picker(root, 'Grupper').selected.emit({ id, label })
  await settle(harness.fixture)
}
async function addTeacher(root: Element, id: string, label: string) {
  picker(root, 'Lärare').selected.emit({ id, label })
  await settle(harness.fixture)
}
async function selectOrganisation(root: Element, value: string) {
  picker(root, 'Skolenhet').valueChange.emit(value)
  await settle(harness.fixture)
}
/** The Skolverket id is TYPED: one TextInput labelled 'Aktivitets-id hos Skolverket'. */
async function setParentActivity(root: Element, value: string) {
  await setValue(field(root, 'Aktivitets-id hos Skolverket').querySelector('input')!, value)
}
async function selectActivityType(root: Element, value: string) {
  // A model signal's `set` emits `valueChange`, as reka's `update:modelValue` did.
  componentIn(root, 'Typ', SelectField).value.set(value)
  await settle(harness.fixture)
}

const nameInput = (root: Element) => field(root, 'Namn').querySelector('input')!

/** The FIVE required fields; `teachers` is the ONE field still optional. */
async function fillRequired(root: Element) {
  await setValue(nameInput(root), 'Matematik 7A')
  await addGroup(root, 'g-1', '7A')
  await selectOrganisation(root, 'org-1')
  await selectActivityType(root, 'Undervisning')
  await setParentActivity(root, PARENT_ID)
  await settle(harness.fixture)
}

/** Every required field EXCEPT `groups` — for the tests that prove the list gates Save (D33). */
async function fillAllButGroups(root: Element) {
  await setValue(nameInput(root), 'Matematik 7A')
  await selectOrganisation(root, 'org-1')
  await selectActivityType(root, 'Undervisning')
  await setParentActivity(root, PARENT_ID)
  await settle(harness.fixture)
}

/** Every required field EXCEPT `activityType` — for the tests that prove it gates Save. */
async function fillAllButActivityType(root: Element) {
  await setValue(nameInput(root), 'Matematik 7A')
  await addGroup(root, 'g-1', '7A')
  await selectOrganisation(root, 'org-1')
  await setParentActivity(root, PARENT_ID)
  await settle(harness.fixture)
}

/** Every required field EXCEPT `parentActivity` — for the tests that prove it gates Save. */
async function fillAllButParentActivity(root: Element) {
  await setValue(nameInput(root), 'Matematik 7A')
  await addGroup(root, 'g-1', '7A')
  await selectOrganisation(root, 'org-1')
  await selectActivityType(root, 'Undervisning')
  await settle(harness.fixture)
}

/** The single Activity object of the Nth `activities.create` call. */
function sentActivity(n = 0): Activity {
  const items = createMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

/** The remove buttons of one multi-reference editor, in row order. */
function removeButtons(root: Element, label: string) {
  return [...field(root, label).querySelectorAll<HTMLElement>('.activity-create__row-remove')]
}

/** The `groups` field's inline error (D33): FormField's own error paragraph. */
function groupsError(root: Element) {
  return field(root, 'Grupper').querySelector('.form-field__error')
}

function saveButton(root: Element) {
  return [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Spara')
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

// Skolverket open data (the browser-side call) is DOWN by default, so every view behaves
// exactly as it did before the integration; a test that wants the list resolves it.
let skolverketMock: MockInstance<typeof skolverketOpenData.activities>

beforeEach(() => {
  skolverketMock = vi
    .spyOn(skolverketOpenData, 'activities')
    .mockRejectedValue(new Error('open data offline'))
  createMock = vi.spyOn(activities, 'create')
  orgGetMock = vi.spyOn(organisations, 'get').mockResolvedValue(org('org-1', 'Vasa skola'))
  schoolTypesMock = vi
    .spyOn(skolverketOpenData, 'schoolTypesOfSchoolUnit')
    .mockRejectedValue(new Error('open data offline'))
  groupLookupMock = vi.spyOn(groups, 'lookup').mockResolvedValue(page<Group>([]))
  activityListMock = vi
    .spyOn(activities, 'list')
    .mockResolvedValue(page([activity('a-1', 'Matematik 6A')]))
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(page([org('org-1', 'Vasa skola')]))
  groupListMock = vi
    .spyOn(groups, 'list')
    .mockResolvedValue(page([group('g-1', '7A'), group('g-2', '7B')]))
  dutyListMock = vi
    .spyOn(duties, 'list')
    .mockResolvedValue(page([duty('d-1', 'Anna Andersson'), duty('d-2', 'Bo Berg')]))
  // Empty by default: the `duty()` fixture embeds a displayName, so the rows keep their names
  // without a lookup answer. The ingest-shape test below primes it.
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page<Person>([]))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ActivityCreateView (UC-ACT-02 create)', () => {
  it('renders with an auto-generated UUID and the advanced section collapsed', async () => {
    const { root } = await mountView()

    const details = root.querySelector('details')
    expect(details).not.toBeNull()
    expect(details!.getAttribute('open')).toBeNull()

    const idInput = field(root, 'Id').querySelector('input')!
    expect(idInput.value).toMatch(UUID_V4)
  })

  // THE ACCEPTANCE CRITERION: one POST /activities, an `activities` array of exactly one,
  // carrying the generated id and the required fields.
  it('submits a single-item array with the generated id, displayName, groups and organisation', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = field(root, 'Id').querySelector('input')!.value

    await fillRequired(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect(sent.id).toBe(generatedId)
    expect(sent.displayName).toBe('Matematik 7A')
    expect(sent.groups).toEqual([{ id: 'g-1' }])
    expect(sent.organisation).toEqual({ id: 'org-1' })

    expect(router.url).toBe(`/activities/${generatedId}`)
  })

  // `meta` is readOnly and server-owned, and neither the runtime schema nor the ingest
  // OpenAPI requires it on an Activity — so it must NOT be sent. The exhaustive key list is
  // the point: a stray `meta` cannot slip past it.
  it('sends NO `meta` key (unlike Group, which sends an inert one for conformance)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await submit(root)

    const sent = sentActivity()
    expect('meta' in sent).toBe(false)
    expect(Object.keys(sent).sort()).toEqual([
      'activityType',
      'displayName',
      'groups',
      'id',
      'organisation',
      'parentActivity',
    ])
  })

  it('serialises MULTIPLE groups and MULTIPLE teachers in pick order', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await addGroup(root, 'g-2', '7B')
    await addTeacher(root, 'd-1', 'Anna Andersson')
    await addTeacher(root, 'd-2', 'Bo Berg')
    await submit(root)

    const sent = sentActivity()
    expect(sent.groups).toEqual([{ id: 'g-1' }, { id: 'g-2' }])
    // A teacher is a reference to a DUTY, wrapped in a DutyAssignment.
    expect(sent.teachers).toEqual([{ duty: { id: 'd-1' } }, { duty: { id: 'd-2' } }])
  })

  it('omits the ONE unset optional field entirely — teachers (never "", never null, never [])', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await submit(root)

    const sent = sentActivity()
    // EMPTY `teachers` IS OMITTED, not sent as []: a POST has no prior state.
    expect('teachers' in sent).toBe(false)
    expect(sent.teachers).toBeUndefined()
  })

  it('sends activityType and parentActivity with the exact enum literal and a bare {id}', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    // Re-enter, so the assertion proves the LAST value reaches the wire.
    await selectActivityType(root, 'Provaktivitet')
    await setParentActivity(root, PARENT_ID)
    await submit(root)

    const sent = sentActivity()
    // The VALUE stays the exact contract literal (REQ-UX-13), not a label.
    expect(sent.activityType).toBe('Provaktivitet')
    expect(sent.parentActivity).toEqual({ id: PARENT_ID })
    expect(Object.keys(sent.parentActivity!)).toEqual(['id'])
  })

  it('blocks submit with inline errors when the required fields are empty; makes no API call', async () => {
    const { root } = await mountView()

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
    expect(text(root)).toContain('Skolenhet krävs.')
    expect(text(root)).toContain('Typ krävs.')
    expect(text(root)).toContain('Aktivitets-id hos Skolverket krävs.')
    // D33: the empty list is a blocking error like the four above, not a warning.
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
    expect(text(root)).not.toContain('Aktiviteten har inga grupper.')
  })

  it('blocks submit when no activityType is chosen, and makes no API call', async () => {
    const { root } = await mountView()

    await fillAllButActivityType(root)
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Typ').querySelector('.form-field__error')!)).toContain('Typ krävs.')
  })

  it('offers NO clear affordance for activityType, so no payload can omit it', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)

    // Scoped to the field, so an unrelated "Rensa" elsewhere could never decide this.
    expect(
      [...field(root, 'Typ').querySelectorAll('button')].some((b) => text(b).trim() === 'Rensa'),
    ).toBe(false)

    await submit(root)

    const sent = sentActivity()
    expect('activityType' in sent).toBe(true)
    expect(sent.activityType).toBe('Undervisning')
  })

  it('blocks submit when no parentActivity is entered, and makes no API call', async () => {
    const { root } = await mountView()

    await fillAllButParentActivity(root)
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(
      text(field(root, 'Aktivitets-id hos Skolverket').querySelector('.form-field__error')!),
    ).toContain('Aktivitets-id hos Skolverket krävs.')
  })

  it('states the requirement in ONE clause — there is no second input path to name', async () => {
    const { root } = await mountView()

    await fillAllButParentActivity(root)
    await submit(root)

    const error = text(
      field(root, 'Aktivitets-id hos Skolverket').querySelector('.form-field__error')!,
    ).trim()
    expect(error).toBe('Aktivitets-id hos Skolverket krävs.')
    expect(error).not.toContain('Välj en aktivitet i listan')
  })

  it('re-blocks the submit when the id is emptied again', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    // A TextInput marks touched on blur, like `display-name`.
    await setParentActivity(root, '')
    await blur(field(root, 'Aktivitets-id hos Skolverket').querySelector('input')!)

    expect(
      text(field(root, 'Aktivitets-id hos Skolverket').querySelector('.form-field__error')!),
    ).toContain('Aktivitets-id hos Skolverket krävs.')

    await submit(root)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('blocks a manually-entered non-UUID id with an inline error and makes no API call', async () => {
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(field(root, 'Id').querySelector('input')!, 'not-a-uuid')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Id måste vara ett giltigt UUID (v4).')
  })

  it('picks a group, a teacher and the organisation from the REAL pickers', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    // Nothing is fetched before a picker is opened; `activities.list` never is.
    expect(groupListMock).not.toHaveBeenCalled()
    expect(dutyListMock).not.toHaveBeenCalled()
    expect(orgListMock).not.toHaveBeenCalled()
    expect(activityListMock).not.toHaveBeenCalled()

    await setValue(nameInput(root), 'Matematik 7A')

    async function pickFirst(label: string) {
      await click(field(root, label).querySelector('.reference-picker__trigger')!)
      const options = field(root, label).querySelectorAll('.reference-picker__item')
      expect(options.length).toBeGreaterThan(0)
      await click(options[0])
    }

    // ORGANISATION FIRST, and the order is REQUIRED (UC-INF-10): `groups` and `teachers` are
    // disabled until there is one.
    await pickFirst('Skolenhet')
    await pickFirst('Grupper')
    await pickFirst('Lärare')

    await selectActivityType(root, 'Undervisning')
    await setParentActivity(root, PARENT_ID)

    // The row the multi editor rendered is named, not a UUID.
    expect(text(field(root, 'Grupper'))).toContain('7A')
    expect(text(field(root, 'Lärare'))).toContain('Anna Andersson')

    await submit(root)

    const sent = sentActivity()
    expect(sent.groups).toEqual([{ id: 'g-1' }])
    expect(sent.organisation).toEqual({ id: 'org-1' })
    expect(sent.teachers).toEqual([{ duty: { id: 'd-1' } }])
    expect(sent.parentActivity).toEqual({ id: PARENT_ID })
    // Never fetched: there is no activity picker to open.
    expect(activityListMock).not.toHaveBeenCalled()
  })

  it('clicking the Save button submits exactly once (no double submit)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await click(saveButton(root)!)

    // The Save button is type="submit"; the form's (submit) handler runs once — there is no
    // separate (save) binding that would fire a second time.
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('Enter in a field submits the form exactly once (REQ-UX-07/21)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    // jsdom does not synthesise the implicit submit, so it is dispatched, as the Vue spec did.
    nameInput(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
  })
})

describe('ActivityCreateView — the teacher picker names the PERSON, not the role twice', () => {
  // On ingest a duty's `person` is a bare `{ id }`; without the persons lookup in
  // `dutySource`, every option read "Lärare · Lärare" against the live API.
  it("shows the teacher's name from the persons lookup, with the role ONCE as the disambiguator", async () => {
    dutyListMock.mockResolvedValue(
      page<Duty>([
        { id: 'd-1', dutyAt: { id: 'org-1' }, dutyRole: 'Lärare', person: { id: 'p-1' } },
      ]),
    )
    personLookupMock.mockResolvedValue(
      page<Person>([
        {
          id: 'p-1',
          givenName: 'Anna',
          familyName: 'Andersson',
          eduPersonPrincipalNames: ['anna@skola.se'],
          civicNo: { value: '19750812-9876', nationality: 'SE' },
        },
      ]),
    )
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await click(field(root, 'Lärare').querySelector('.reference-picker__trigger')!)

    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p-1'] })
    const items = field(root, 'Lärare').querySelectorAll('.reference-picker__item')
    expect(items).toHaveLength(1)
    expect(text(items[0])).toContain('Anna Andersson')
    expect(text(items[0]).match(/Lärare/g)).toHaveLength(1)
  })
})

describe('ActivityCreateView — only Undervisning groups can be linked (D34)', () => {
  it('asks the server for `Undervisning` groups ONLY, under the chosen organisation', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')

    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)

    // Whole object: a query that dropped the type scope would also offer Klass/Mentor/…
    expect(groupListMock).toHaveBeenCalledTimes(1)
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })
    // The teachers picker is untouched by the ruling.
    await click(field(root, 'Lärare').querySelector('.reference-picker__trigger')!)
    expect(dutyListMock).toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE, organisation: 'org-1' })
  })
})

describe('ActivityCreateView — groups are required (D33: block, never warn)', () => {
  it('does NOT save with an EMPTY groups list; shows the inline error and makes no API call', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    // Everything else that gates Save is filled; only `groups` is empty.
    await fillAllButGroups(root)
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
    // The ERROR anatomy, not D26's sibling warning.
    expect(root.querySelector('.activity-create__warning')).toBeNull()
    expect(text(root)).not.toContain('Aktiviteten har inga grupper.')
    // After the refused attempt Save is disabled until the form is valid (REQ-VAL-01).
    expect(saveButton(root)!.getAttribute('disabled')).not.toBeNull()
  })

  it('does not show the error on a pristine form (before any touch or submit)', async () => {
    const { root } = await mountView()
    expect(groupsError(root)).toBeNull()
  })

  it('removing the last group raises the error at once; re-adding one clears it and the save goes through', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await addGroup(root, 'g-2', '7B')
    expect(removeButtons(root, 'Grupper')).toHaveLength(2)

    // Down to one: nothing to say.
    await click(removeButtons(root, 'Grupper')[1])
    expect(removeButtons(root, 'Grupper')).toHaveLength(1)
    expect(groupsError(root)).toBeNull()

    // Down to zero: the error appears WITHOUT a submit, and a submit is refused.
    await click(removeButtons(root, 'Grupper')[0])
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
    await submit(root)
    expect(createMock).not.toHaveBeenCalled()

    // Adding a group back retires the error and the save goes through with that row.
    await addGroup(root, 'g-3', '7C')
    expect(groupsError(root)).toBeNull()
    await submit(root)
    expect(createMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().groups).toEqual([{ id: 'g-3' }])
  })

  it('removing a teacher leaves the form submittable (teachers are optional)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await addTeacher(root, 'd-1', 'Anna Andersson')
    await click(removeButtons(root, 'Lärare')[0])

    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect('teachers' in sentActivity()).toBe(false)
  })
})

describe('ActivityCreateView — duplicate picks', () => {
  it('refuses a duplicate group with a quiet notice and does not add it twice', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await addGroup(root, 'g-1', '7A')

    expect(removeButtons(root, 'Grupper')).toHaveLength(1)
    const notice = field(root, 'Grupper').querySelector('.activity-create__notice')
    expect(notice).not.toBeNull()
    expect(text(notice!)).toContain('Gruppen är redan tillagd.')
    // A status message, NOT a field error — nothing is wrong with the form.
    expect(notice!.getAttribute('role')).toBe('status')
    expect(field(root, 'Grupper').querySelector('.form-field__error')).toBeNull()

    await submit(root)
    expect(sentActivity().groups).toEqual([{ id: 'g-1' }])
  })

  it('refuses a duplicate teacher the same way', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await addTeacher(root, 'd-1', 'Anna Andersson')
    await addTeacher(root, 'd-1', 'Anna Andersson')

    expect(removeButtons(root, 'Lärare')).toHaveLength(1)
    expect(text(field(root, 'Lärare'))).toContain('Tjänstgöringen är redan tillagd.')

    await submit(root)
    expect(sentActivity().teachers).toEqual([{ duty: { id: 'd-1' } }])
  })

  it('clears the duplicate notice once a different group is added', async () => {
    const { root } = await mountView()

    await fillRequired(root)
    await addGroup(root, 'g-1', '7A')
    expect(field(root, 'Grupper').querySelector('.activity-create__notice')).not.toBeNull()

    await addGroup(root, 'g-2', '7B')
    expect(field(root, 'Grupper').querySelector('.activity-create__notice')).toBeNull()
    expect(removeButtons(root, 'Grupper')).toHaveLength(2)
  })
})

// The gateway's 400 body carries NO field information, so the message is rendered where the
// user can act on it (the SaveBar) and is NOT attributed to a field by guessing.
describe('ActivityCreateView — server 400 on a reference (UC-X-01 seam)', () => {
  it("renders the server's message as a form-level error and does not navigate (toast suppressed)", async () => {
    createMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Gruppen hittades inte.' }),
    )
    const { root } = await mountView()

    await fillRequired(root)
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Gruppen hittades inte.')
    // Vue: `push` not called with activity-detail, and still on `activity-create`.
    expect(router.url).toBe('/activities/new')
    // The error toast was suppressed (onFieldErrors returned true).
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('does NOT fabricate a per-field error from the message text', async () => {
    createMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Gruppen hittades inte.' }),
    )
    const { root } = await mountView()

    await fillRequired(root)
    await submit(root)

    for (const label of ['Grupper', 'Skolenhet', 'Lärare', 'Namn']) {
      expect(field(root, label).querySelector('.form-field__error')).toBeNull()
    }
  })
})

describe('ActivityCreateView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from a clean (untouched) form', async () => {
    await mountView()
    await harness.navigateByUrl('/activities')
    await settle(harness.fixture)
    expect(router.url).toBe('/activities')
  })

  it('shows the confirm dialog when leaving a dirty form (navigation held)', async () => {
    const { root } = await mountView()
    await addGroup(root, 'g-1', '7A')

    await navigate('/activities')

    expect(router.url).toBe('/activities/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await addGroup(root, 'g-1', '7A')
    await navigate('/activities')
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
    await setValue(nameInput(root), 'Matematik 7A')

    await navigate('/activities')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/activities')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountView()
    await setValue(nameInput(root), 'Matematik 7A')

    await navigate('/activities')

    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/activities/new')
    // Vue: `findComponent(AppDialog).exists()` — the dialog component stays mounted (closed).
    expect(root.querySelector('app-dialog')).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await submit(root)

    expect(router.url).toMatch(/^\/activities\/[0-9a-f-]{36}$/)
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// The `groups` picker's DEPENDENCY-ORDER nudge: with no groups to offer, the dropdown names
// the entity that must be created first and links to it.
describe('ActivityCreateView — the groups picker names its prerequisite', () => {
  it('renders the dependency-order nudge when there is no group to pick', async () => {
    groupListMock.mockResolvedValue(page<Group>([], null))
    const { root } = await mountView()

    // The organisation has to be chosen FIRST (UC-INF-10): the groups picker is disabled
    // without one.
    await selectOrganisation(root, 'org-1')

    const groupsField = field(root, 'Grupper')
    await click(groupsField.querySelector('.reference-picker__trigger')!)

    expect(groupsField.querySelector('.reference-picker__prerequisite')).not.toBeNull()
    expect(text(groupsField)).toContain('Skapa en grupp först.')
  })
})

// UC-ACT-03 — `parentActivity` IS THE SKOLVERKET ACTIVITY ID. Every assertion reads the WIRE
// VALUE at the call site (`sentActivity()`), never "a field was set".
describe('ActivityCreateView — UC-ACT-03: the Skolverket parentActivity id', () => {
  /** The field's one label. */
  const FIELD = 'Aktivitets-id hos Skolverket'

  /** A plausible Skolverket activity id: a well-formed v4 UUID. */
  const SKOLVERKET_ID = PARENT_ID
  /** A well-formed UUID that is NOT v4 (version nibble 1). The form MUST accept it. */
  const NON_V4_ID = 'c232ab00-9414-11ec-b909-0242ac120002'

  function input(root: Element) {
    return field(root, FIELD).querySelector('input')!
  }
  function fieldError(root: Element) {
    return field(root, FIELD).querySelector('.form-field__error')
  }

  it('renders ONE control for the field — a text input, with no picker and no reveal', async () => {
    const { root } = await mountView()

    expect(field(root, FIELD).querySelector('input')).not.toBeNull()
    expect(field(root, FIELD).querySelector('app-reference-picker')).toBeNull()
    // The two retired toggles, by their exact former labels.
    const buttons = [...root.querySelectorAll('button')].map((b) => text(b).trim())
    expect(buttons.some((b) => b === 'Ange id för en provaktivitet hos Skolverket')).toBe(false)
    expect(buttons.some((b) => b === 'Välj en aktivitet i stället')).toBe(false)
    // And the label the second FormField used to carry.
    expect(text(root)).not.toContain('Ange id för överordnad aktivitet')
  })

  it("states in words that the id is Skolverket's, is a UUID, and that an unlisted id still saves", async () => {
    const { root } = await mountView()

    const helper = text(field(root, FIELD).querySelector('.form-field__helper')!)
    expect(helper).toContain('utfärdas av Skolverket')
    expect(helper).toContain('UUID')
    // The id is now checked against Skolverket open data, but SOFTLY: it never blocks.
    expect(helper).toContain('inte finns i Skolverkets lista sparas ändå')
    expect(helper).toContain('med en varning när listan kunde hämtas')
  })

  // THE ACCEPTANCE CRITERION: the Skolverket UUID is what `parentActivity` carries.
  it('sends a typed UUID as parentActivity {id}', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), SKOLVERKET_ID)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    // A bare ObjectReference — no second key marking the id as external (REQ-API-00).
    expect(sent.parentActivity).toEqual({ id: SKOLVERKET_ID })
    expect(Object.keys(sent.parentActivity!)).toEqual(['id'])
    // The rest of the record is untouched.
    expect(sent.groups).toEqual([{ id: 'g-1' }])
    expect(sent.organisation).toEqual({ id: 'org-1' })
  })

  it("accepts a UUID that is not v4 (the id is Skolverket's, not one we generated)", async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), NON_V4_ID)
    await blur(input(root))
    // No inline error even after the field has been touched…
    expect(fieldError(root)).toBeNull()

    // …and the id goes out exactly as typed.
    await submit(root)
    expect(sentActivity().parentActivity).toEqual({ id: NON_V4_ID })
  })

  it('trims surrounding whitespace off a pasted id before it reaches the wire', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), `  ${SKOLVERKET_ID}\n`)
    await submit(root)

    expect(sentActivity().parentActivity).toEqual({ id: SKOLVERKET_ID })
  })

  // The gateway enforces `format: "uuid"` (measured 400s), so a paste error is named here.
  it('BLOCKS the submit on a malformed id and sends nothing at all', async () => {
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), 'inte-ett-uuid')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(fieldError(root)!)).toContain('Id måste vara ett giltigt UUID.')
  })

  it('BLOCKS a non-UUID Skolverket-looking id, which the gateway 400s', async () => {
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), 'SKOLVERKET-TEST-2026-ABC')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(fieldError(root)!)).toContain('Id måste vara ett giltigt UUID.')
  })

  it('blocks a UUID that is one character short, then sends it once corrected', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), SKOLVERKET_ID.slice(0, -1))
    await submit(root)
    expect(createMock).not.toHaveBeenCalled()

    await setValue(input(root), SKOLVERKET_ID)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().parentActivity).toEqual({ id: SKOLVERKET_ID })
  })

  it('GATES Save on an EMPTY input, and unblocks once an id is typed', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillRequired(root)
    await setValue(input(root), '')
    await blur(input(root))

    expect(text(fieldError(root)!)).toContain('Aktivitets-id hos Skolverket krävs.')

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()

    await setValue(input(root), SKOLVERKET_ID)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().parentActivity).toEqual({ id: SKOLVERKET_ID })
  })

  it('marks the field required, on the one control there is (REQ-UX-21)', async () => {
    const { root } = await mountView()

    expect(field(root, FIELD).querySelector('.form-field__required')).not.toBeNull()
    // displayName, groups, organisation, activityType, parentActivity — and NOT a second
    // marker for the same wire field.
    expect(root.querySelectorAll('.form-field__required')).toHaveLength(5)
  })

  it('keeps exactly ONE primary button (REQ-UX-18)', async () => {
    const { root } = await mountView()
    const primaries = root.querySelectorAll('.app-button--primary')

    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Spara')
  })

  it('counts a typed id as an unsaved change (REQ-UX-11)', async () => {
    const { root } = await mountView()

    await setValue(input(root), SKOLVERKET_ID)
    await navigate('/activities')

    expect(router.url).toBe('/activities/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })
})

// UC-INF-10 — an activity may not reference a group or a duty belonging to a DIFFERENT
// organisation than its own. The rule is CLIENT-SIDE ONLY, which is why the scope is asserted
// as the EXACT query object.
describe('ActivityCreateView (UC-INF-10) — group & duty pickers are org-scoped', () => {
  /** Open one picker's dropdown through its trigger, as a user does. */
  async function openPicker(root: Element, label: string) {
    await click(field(root, label).querySelector('.reference-picker__trigger')!)
  }

  it('sends the organisation as `organisation[]` for groups and scalar `organisation` for duties', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')

    await openPicker(root, 'Grupper')
    await openPicker(root, 'Lärare')

    // The ASYMMETRY is the contract's (§7.1). Asserted as WHOLE objects.
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })
    expect(dutyListMock).toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE, organisation: 'org-1' })
  })

  it('re-queries under the NEW organisation when the pick changes', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await openPicker(root, 'Grupper')
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })

    await selectOrganisation(root, 'org-2')
    await openPicker(root, 'Grupper')

    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-2'],
      groupType: ['Undervisning'],
    })
    // And it never falls back to the unscoped query.
    expect(groupListMock).not.toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE })
  })

  it('DISABLES both pickers until an organisation is chosen, and says why in the helper', async () => {
    const { root } = await mountView()

    for (const label of ['Grupper', 'Lärare']) {
      expect(picker(root, label).disabled()).toBe(true)
      // The rendered input, not just the input property — that is what the user meets.
      expect(field(root, label).querySelector('input')!.getAttribute('disabled')).not.toBeNull()
      expect(text(field(root, label).querySelector('.form-field__helper')!).trim()).toBe(
        'Välj skolenhet först. Grupper och lärare hämtas därifrån.',
      )
    }

    // Nothing may be fetched from a disabled picker, however it is prodded.
    await openPicker(root, 'Grupper')
    await openPicker(root, 'Lärare')
    expect(groupListMock).not.toHaveBeenCalled()
    expect(dutyListMock).not.toHaveBeenCalled()

    // Choosing an organisation unlocks them and restores each field's own helper.
    await selectOrganisation(root, 'org-1')
    for (const label of ['Grupper', 'Lärare']) {
      expect(picker(root, label).disabled()).toBe(false)
      expect(field(root, label).querySelector('input')!.getAttribute('disabled')).toBeNull()
    }
    expect(text(field(root, 'Grupper').querySelector('.form-field__helper')!).trim()).toBe(
      'Endast undervisningsgrupper kan kopplas. Minst en grupp krävs. Lägg till grupper en i taget.',
    )
    expect(text(field(root, 'Lärare').querySelector('.form-field__helper')!).trim()).toBe(
      'Valfri. En lärare är en tjänstgöring, inte en person.',
    )
  })

  it('CLEARS the picked groups and teachers when the organisation changes, and says so', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, 'g-1', '7A')
    await addTeacher(root, 'd-1', 'Anna Andersson')

    // PRECONDITION: there really are picks to lose, and no notice yet.
    expect(removeButtons(root, 'Grupper')).toHaveLength(1)
    expect(removeButtons(root, 'Lärare')).toHaveLength(1)
    expect(root.querySelector('.activity-create__scope-notice')).toBeNull()

    await selectOrganisation(root, 'org-2')

    expect(removeButtons(root, 'Grupper')).toHaveLength(0)
    expect(removeButtons(root, 'Lärare')).toHaveLength(0)
    expect(text(field(root, 'Grupper'))).not.toContain('7A')
    expect(text(field(root, 'Lärare'))).not.toContain('Anna Andersson')

    // VISIBLY: the loss is stated, with its reason, and both lists are named.
    const notice = root.querySelector('.activity-create__scope-notice')
    expect(notice).not.toBeNull()
    expect(text(notice!)).toContain('Skolenheten ändrades')
    expect(text(notice!)).toContain('Valda grupper togs bort')
    expect(text(notice!)).toContain('Valda lärare togs bort')

    // The emptied list raises its error at once, without waiting for a submit attempt (D33).
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
  })

  it('names only the list that ACTUALLY had rows', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addTeacher(root, 'd-1', 'Anna Andersson')

    await selectOrganisation(root, 'org-2')

    const notice = root.querySelector('.activity-create__scope-notice')!
    expect(text(notice)).toContain('Valda lärare togs bort')
    expect(text(notice)).not.toContain('Valda grupper togs bort')
    // …and the groups error was not armed by a removal that never happened.
    expect(groupsError(root)).toBeNull()
  })

  it('does NOT clear or notify when the SAME organisation is picked again', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, 'g-1', '7A')

    await selectOrganisation(root, 'org-1')

    expect(removeButtons(root, 'Grupper')).toHaveLength(1)
    expect(text(field(root, 'Grupper'))).toContain('7A')
    expect(root.querySelector('.activity-create__scope-notice')).toBeNull()
  })

  it('sends only the picks made under the organisation that was kept', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    // Pick, change your mind, rebuild.
    await selectOrganisation(root, 'org-1')
    await addGroup(root, 'g-old', 'Gammal')
    await selectOrganisation(root, 'org-2')

    await setValue(nameInput(root), 'Matematik 7A')
    await addGroup(root, 'g-2', '7B')
    await selectActivityType(root, 'Undervisning')
    await setParentActivity(root, PARENT_ID)

    await submit(root)

    const sent = sentActivity()
    expect(sent.organisation).toEqual({ id: 'org-2' })
    // The discarded group is genuinely gone from the PAYLOAD, not merely hidden on screen.
    expect(sent.groups).toEqual([{ id: 'g-2' }])
  })
})

// data-testid (D23 / UC-INF-74 phase 2b-ii). The row ids carry the REFERENCED record's UUID
// (`group-row-<uuid>` / `teacher-row-<uuid>`), not phase 2b-i's bare repeated `email-row`.

/** Ends in a DIGIT, on purpose — see 'both pins cannot hold at once'. */
const GROUP_A = 'aaaaaaaa-1111-4111-8111-000000000001'
/** Ends in a LETTER — see `both pins cannot hold at once`. */
const GROUP_B = 'bbbbbbbb-2222-4222-8222-00000000000f'
const DUTY_A = 'cccccccc-3333-4333-8333-000000000003'

describe('ActivityCreateView data-testid (D23 / UC-INF-74 phase 2b-ii)', () => {
  it('names the form and every singleton control, with no rows yet', async () => {
    const { root } = await mountView()

    expect(testids(root)).toEqual([
      'activity-form',
      'display-name',
      'school-unit',
      'groups',
      'activity-type',
      'teachers',
      'skolverket-activity',
      'parent-activity',
      'toggle-advanced',
      'record-id',
      // `save`, `cancel` and (when it renders) `form-error` come from SaveBar itself.
      'cancel',
      'save',
    ])
  })

  it('lands each id on the CONTROL a test drives, never on a FormField layout wrapper', async () => {
    const { root } = await mountView()

    expect([...root.querySelectorAll('.form-field[data-testid]')]).toEqual([])

    expect(testid(root, 'activity-form').tagName).toBe('FORM')
    expect(testid(root, 'display-name').tagName).toBe('INPUT')
    expect(testid(root, 'groups').tagName).toBe('INPUT')
    expect(testid(root, 'school-unit').tagName).toBe('INPUT')
    expect(testid(root, 'teachers').tagName).toBe('INPUT')
    expect(testid(root, 'parent-activity').tagName).toBe('INPUT')
    expect(testid(root, 'activity-type').getAttribute('role')).toBe('combobox')
    expect(testid(root, 'toggle-advanced').tagName).toBe('SUMMARY')
    expect(testid(root, 'record-id').tagName).toBe('INPUT')
  })

  // -- THE RULING -------------------------------------------------------------
  it('keys each row on the REFERENCED record id, so the id names a group not a position', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await addGroup(root, GROUP_B, '7B')
    await addTeacher(root, DUTY_A, 'Anna Andersson')

    // Each row is addressable by the id of the thing it REFERS to…
    expect(text(testid(root, `group-row-${GROUP_A}`))).toContain('7A')
    expect(text(testid(root, `group-row-${GROUP_B}`))).toContain('7B')
    expect(text(testid(root, `teacher-row-${DUTY_A}`))).toContain('Anna Andersson')

    // …and these ARE unique, so the shared helper resolves them instead of throwing.
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(2)
    expect(root.querySelectorAll('[data-testid^="teacher-row-"]')).toHaveLength(1)

    // The control INSIDE a row stays bare and is reached THROUGH the row.
    expect(root.querySelectorAll('[data-testid="remove-group"]')).toHaveLength(2)
    expect(() => testid(root, 'remove-group')).toThrow(/found 2/)
    expect(
      testid(root, `group-row-${GROUP_B}`).querySelector('[data-testid="remove-group"]')!.tagName,
    ).toBe('BUTTON')
  })

  it('follows its row across a deletion — the property a positional id does not have', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await addGroup(root, GROUP_B, '7B')

    // Remove the FIRST row through its own id.
    await click(testid(root, `group-row-${GROUP_A}`).querySelector('[data-testid="remove-group"]')!)

    // 7B did not change its name when it moved from position 1 to position 0.
    expect(root.querySelector(`[data-testid="group-row-${GROUP_A}"]`)).toBeNull()
    expect(text(testid(root, `group-row-${GROUP_B}`))).toContain('7B')
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(1)
  })

  it('cannot produce two rows with one id — the duplicate pick is refused, not appended', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await addGroup(root, GROUP_A, '7A')

    // useMultiReferenceEditor.add() refuses a pick already in the list: `testid()`'s
    // exactly-one rule holds by construction, not by luck.
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(1)
    expect(testid(root, `group-row-${GROUP_A}`)).toBeTruthy()
    expect(testid(root, 'groups-duplicate').getAttribute('role')).toBe('status')
  })

  /** The two anti-reversion pins are INCOMPATIBLE, and that is the finding, not a bug. */
  it('both pins cannot hold at once, and 2b-i rule is FLAKY here rather than merely wrong', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await addGroup(root, GROUP_B, '7B')

    const digitRow = `group-row-${GROUP_A}` // …000000000001
    const letterRow = `group-row-${GROUP_B}` // …00000000000f

    // 2b-i's pin asserts this list is EMPTY. It catches one CORRECT id and misses the other.
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([digitRow])
    expect(/-\d+$/.test(digitRow)).toBe(true)
    expect(/-\d+$/.test(letterRow)).toBe(false)

    // …so what this view pins instead is data-independent.
    for (const [rowId, referenced] of [
      [digitRow, GROUP_A],
      [letterRow, GROUP_B],
    ] as const) {
      expect(rowId).toContain(referenced)
      expect(testid(root, rowId)).toBeTruthy()
    }
  })

  it('keeps ONE id for the parentActivity field, in every state', async () => {
    const { root } = await mountView()

    expect(testid(root, 'parent-activity').tagName).toBe('INPUT')
    expect(testid(root, 'parent-activity').getAttribute('disabled')).toBeNull()

    for (const retired of [
      'parent-activity-external',
      'open-external-parent',
      'cancel-external-parent',
    ]) {
      expect(root.querySelector(`[data-testid="${retired}"]`)).toBeNull()
    }

    // Typing does not conjure a second control or move the id.
    await setValue(testid(root, 'parent-activity'), PARENT_ID)
    expect(root.querySelectorAll('[data-testid="parent-activity"]')).toHaveLength(1)
  })

  it('exposes groups-error (FormField-derived) and never groups-warning', async () => {
    const { root } = await mountView()
    createMock.mockResolvedValue(undefined as never)
    expect(testids(root)).not.toContain('groups-error')
    expect(testids(root)).not.toContain('groups-warning')

    await fillAllButGroups(root)
    // Arm the error WITHOUT submitting: adding a group and removing it marks the field
    // touched and leaves the list empty.
    await addGroup(root, GROUP_A, '7A')
    await click(testid(root, `group-row-${GROUP_A}`).querySelector('[data-testid="remove-group"]')!)

    expect(text(testid(root, 'groups-error'))).toContain('Minst en grupp krävs.')
    expect(root.querySelector('[data-testid="groups-warning"]')).toBeNull()

    // …and the submit is refused.
    testid(root, 'activity-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('exposes school-unit-scope-notice only after an organisation change discards picks', async () => {
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    expect(testids(root)).not.toContain('school-unit-scope-notice')

    await selectOrganisation(root, 'org-2')

    expect(testid(root, 'school-unit-scope-notice').getAttribute('role')).toBe('status')
    // The rows it discarded are gone, so their ids are gone with them.
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(0)
  })

  it('drives a whole create through ids alone', async () => {
    const { root } = await mountView()
    createMock.mockResolvedValue(undefined as never)

    await setValue(testid(root, 'display-name'), 'Matematik 7A')
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await selectActivityType(root, 'Undervisning')
    await setValue(testid(root, 'parent-activity'), PARENT_ID)
    testid(root, 'activity-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(sentActivity()).toMatchObject({
      displayName: 'Matematik 7A',
      groups: [{ id: GROUP_A }],
      parentActivity: { id: PARENT_ID },
    })
  })

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (a fallthrough
  // attribute dropped), with a fragment-root canary that has no Angular counterpart. The
  // Angular equivalent is an id a control never received, so besides the (vacuous here) Vue
  // warning, nothing may be logged and every field id must sit on its control, through every
  // branch that renders an id.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    await addGroup(root, GROUP_A, '7A')
    await addTeacher(root, DUTY_A, 'Anna Andersson')
    await click(testid(root, 'toggle-advanced'))
    testid(root, 'activity-form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle(harness.fixture)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const id of ['display-name', 'school-unit', 'groups', 'teachers', 'parent-activity']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(root.querySelector('button[data-testid="activity-type"]')).not.toBeNull()
    expect(root.querySelector('input[data-testid="record-id"]')).not.toBeNull()
    expect(root.querySelector(`li[data-testid="group-row-${GROUP_A}"]`)).not.toBeNull()
    expect(root.querySelector(`li[data-testid="teacher-row-${DUTY_A}"]`)).not.toBeNull()
  })
})

// The live list from Skolverket open data (`skolverketOpenData.activities`, fetched by the
// browser). It is DOWN by default (see `beforeEach`); these tests bring it up.
describe('ActivityCreateView — Skolverket open data (the live list of test activities)', () => {
  const LISTED = {
    id: PARENT_ID,
    displayName: 'GRGRMAT01_9',
    activityType: 'Provaktivitet',
    schoolType: 'GR',
    schoolYear: 9,
  }
  /** A well-formed id the list does not have. */
  const UNLISTED_ID = 'c232ab00-9414-11ec-b909-0242ac120002'
  const skolverketPicker = (root: Element) => picker(root, 'Provaktivitet hos Skolverket')
  const idInput = (root: Element) => testid<HTMLInputElement>(root, 'parent-activity')

  it('a pick fills the id, is named back in the picker, and is what gets sent', async () => {
    skolverketMock.mockResolvedValue([LISTED])
    createMock.mockResolvedValue(undefined as never)
    const { root } = await mountView()
    await fillAllButParentActivity(root)

    skolverketPicker(root).valueChange.emit(PARENT_ID)
    await settle(harness.fixture)

    expect(idInput(root).value).toBe(PARENT_ID)
    expect(skolverketPicker(root).selectedLabel()).toBe('GRGRMAT01_9')
    expect(testids(root)).not.toContain('parent-activity-unknown')

    await submit(root)
    expect(sentActivity().parentActivity).toEqual({ id: PARENT_ID })
  })

  it('names a TYPED id too, whatever its letter case', async () => {
    skolverketMock.mockResolvedValue([LISTED])
    const { root } = await mountView()

    await setParentActivity(root, PARENT_ID.toUpperCase())

    expect(skolverketPicker(root).selectedLabel()).toBe('GRGRMAT01_9')
    expect(testids(root)).not.toContain('parent-activity-unknown')
  })

  it('warns about a well-formed id the list does not have, and still saves it', async () => {
    skolverketMock.mockResolvedValue([LISTED])
    createMock.mockResolvedValue(undefined as never)
    const { root } = await mountView()
    await fillAllButParentActivity(root)

    await setParentActivity(root, UNLISTED_ID)

    expect(testid(root, 'parent-activity-unknown').getAttribute('role')).toBe('status')
    expect(skolverketPicker(root).value()).toBe('')

    await submit(root)
    expect(sentActivity().parentActivity).toEqual({ id: UNLISTED_ID })
  })

  it('follows a change of environment made in the shell: the open form reloads the list', async () => {
    // The choice is one stored, module-level value: keep it away from the next test.
    stubLocalStorage()
    skolverketMock.mockResolvedValue([LISTED])
    const { root } = await mountView()
    await setParentActivity(root, PARENT_ID)
    expect(skolverketPicker(root).selectedLabel()).toBe('GRGRMAT01_9')

    // The other environment's list does not have this id.
    skolverketMock.mockResolvedValue([])
    setSkolverketEnvironment('dev')
    await settle(harness.fixture)

    expect(skolverketMock).toHaveBeenCalledTimes(2)
    expect(testid(root, 'parent-activity-unknown').getAttribute('role')).toBe('status')
    expect(skolverketPicker(root).value()).toBe('')

    setSkolverketEnvironment('prod')
  })

  it('warns, without blocking Save, when the school unit or a group lacks the school type of the test', async () => {
    skolverketMock.mockResolvedValue([LISTED])
    schoolTypesMock.mockResolvedValue(['GY'])
    groupLookupMock.mockResolvedValue(
      page<Group>([
        { ...group('g-1', '7A'), schoolType: 'GY' },
        { ...group('g-2', '7B'), schoolType: 'GR' },
      ]),
    )
    createMock.mockResolvedValue(undefined as never)
    const { root } = await mountView()
    await fillRequired(root)
    await addGroup(root, 'g-2', '7B')

    // The unit is asked about by its school unit CODE; the groups in ONE lookup.
    expect(orgGetMock).toHaveBeenCalledWith('org-1')
    expect(schoolTypesMock).toHaveBeenCalledWith('SU-org-1')
    expect(groupLookupMock).toHaveBeenLastCalledWith({ ids: ['g-1', 'g-2'] })
    expect(text(testid(root, 'parent-school-unit-mismatch'))).toContain(
      'gäller skolformen GR, men enligt Skolverket har skolenheten: GY.',
    )
    // Only the group of ANOTHER school type is named, with the one it has.
    expect(text(testid(root, 'parent-groups-mismatch'))).toContain('en annan: 7A (GY).')
    expect(testid(root, 'parent-groups-mismatch').getAttribute('role')).toBe('status')

    await submit(root)
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('asks nothing and warns about nothing while no Skolverket test activity is known', async () => {
    // Down (the default): the id names no test activity, so there is no school type to hold
    // the school unit or the groups against.
    const { root } = await mountView()
    await fillRequired(root)

    expect(orgGetMock).not.toHaveBeenCalled()
    expect(groupLookupMock).not.toHaveBeenCalled()
    expect(testids(root)).not.toContain('parent-school-unit-mismatch')
    expect(testids(root)).not.toContain('parent-groups-mismatch')
  })

  it('says nothing about the id when the list cannot be fetched, or while the id is malformed', async () => {
    // Down (the default): no verdict is possible, so none is shown.
    const { root } = await mountView()
    await setParentActivity(root, UNLISTED_ID)
    expect(testids(root)).not.toContain('parent-activity-unknown')

    // Malformed: that is the blocking format error's job, not this warning's.
    await setParentActivity(root, 'not-a-uuid')
    expect(testids(root)).not.toContain('parent-activity-unknown')
  })
})

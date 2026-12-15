import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ActivityEditView } from './activity-edit-view'
import { ReferencePicker } from '@/components/reference-picker'
import { PICKER_PAGE_SIZE } from '@/components/pickerSources'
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
import { dynamicBreadcrumbLabel } from '@/composables'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is silently ignored).
// presentError/performWrite and useActivityReferences stay REAL, so this exercises the
// actual batch-lookup name resolution and the actual onFieldErrors seam.
//   activities.get / activities.update — the record read + the PUT under test
//   *.lookup                           — useActivityReferences' batch name lookups
//                                        (organisations/groups/duties in parallel,
//                                        then persons CHAINED off the duties)
//   *.list                             — the pickers (they fetch on open)
let getMock: MockInstance<typeof activities.get>
let updateMock: MockInstance<typeof activities.update>
let activityListMock: MockInstance<typeof activities.list>
let activityLookupMock: MockInstance<typeof activities.lookup>
let orgListMock: MockInstance<typeof organisations.list>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let groupListMock: MockInstance<typeof groups.list>
let groupLookupMock: MockInstance<typeof groups.lookup>
let dutyListMock: MockInstance<typeof duties.list>
let dutyLookupMock: MockInstance<typeof duties.lookup>
let personLookupMock: MockInstance<typeof persons.lookup>
// The school-type check against a Skolverket test activity reads the school unit (for its
// code) and Skolverket's school types for it. Only asked once a test activity is known.
let orgGetMock: MockInstance<typeof organisations.get>
let schoolTypesMock: MockInstance<typeof skolverketOpenData.schoolTypesOfSchoolUnit>

/** The field's one label, and a Skolverket activity id (a UUID). */
const PARENT_LABEL = 'Aktivitets-id hos Skolverket'
const PARENT_ID = '9b2f6d40-1c3e-4a55-9f0a-77c1b0d9e412'
/** A DIFFERENT Skolverket id, for the tests that replace the loaded one. */
const OTHER_ID = 'aaaaaaaa-2222-4222-8222-000000000002'

/**
 * A loaded activity in the INGEST shape: every reference carries NOTHING but the id, so
 * the pickers AND the collection rows have to be named from the batch lookups. It also
 * carries a field the TS model does not declare, so the no-data-loss rule can be asserted.
 */
function loadedActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: 'a1',
    displayName: 'Matematik 7A',
    activityType: 'Undervisning',
    groups: [{ id: 'g1' }],
    teachers: [{ duty: { id: 'd1' } }],
    organisation: { id: 'org-1' },
    parentActivity: { id: PARENT_ID },
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    serverOnlyField: 'keep-me',
    ...overrides,
  } as Activity
}

function org(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}
function group(id: string, displayName: string): Group {
  return { id, displayName, groupType: 'Undervisning', organisation: { id: 'org-1' } }
}
function duty(id: string, personId?: string): Duty {
  return {
    id,
    person: personId ? { id: personId } : undefined,
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
  }
}
function person(id: string, givenName: string, familyName: string): Person {
  return {
    id,
    givenName,
    familyName,
    civicNo: { value: '19750812-9876', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}
function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host). Three of
// the pickers render a dependency-order create link when they come up empty.
const routes: Routes = [
  { path: 'activities', component: Stub },
  { path: 'activities/:id/edit', component: ActivityEditView, canDeactivate: [leaveGuard] },
  { path: 'activities/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
  { path: 'groups/new', component: Stub },
  { path: 'duties/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id = 'a1') {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/activities/${id}/edit`)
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

/** The component instances of one kind rendered inside a field (VTU `findComponent`). */
function inField<T>(root: Element, label: string, type: new (...args: never[]) => T): T[] {
  const el = field(root, label)
  return harness.fixture.debugElement
    .queryAll(By.directive(type))
    .filter((de) => el.contains(de.nativeElement))
    .map((de) => de.componentInstance as T)
}

function picker(root: Element, label: string): ReferencePicker {
  const [found] = inField(root, label, ReferencePicker)
  if (!found) throw new Error(`ReferencePicker not found in field: ${label}`)
  return found
}

const { click, setValue, submit, navigate } = userActions(() => harness.fixture)

async function blur(el: Element) {
  el.dispatchEvent(new Event('blur'))
  await settle(harness.fixture)
}

/**
 * Selection shortcuts. The two MULTI editors add through the picker's `selected` output
 * (it carries the label the row renders); the single-reference field uses its value
 * output, and the enum uses SelectField's model. Emitting '' on a picker is exactly what
 * its own clear does. The full open/search/select interaction has its own tests below.
 */
async function addGroup(root: Element, id: string, label: string) {
  picker(root, 'Grupper').selected.emit({ id, label })
  await settle(harness.fixture)
}
async function addTeacher(root: Element, id: string, label: string) {
  picker(root, 'Lärare').selected.emit({ id, label })
  await settle(harness.fixture)
}
async function setOrganisation(root: Element, value: string) {
  picker(root, 'Skolenhet').valueChange.emit(value)
  await settle(harness.fixture)
}
/** The Skolverket id is TYPED: one TextInput labelled 'Aktivitets-id hos Skolverket'. */
function setParentActivity(root: Element, value: string) {
  return setValue(parentInput(root), value)
}
function parentInput(root: Element) {
  return field(root, PARENT_LABEL).querySelector('input') as HTMLInputElement
}
function nameInput(root: Element) {
  return field(root, 'Namn').querySelector('input') as HTMLInputElement
}
function select(root: Element) {
  const [found] = inField(root, 'Typ', SelectField)
  return found
}
async function selectActivityType(root: Element, value: string) {
  select(root).value.set(value)
  await settle(harness.fixture)
}

/** The remove buttons of one multi-reference editor, in row order. */
function removeButtons(root: Element, label: string) {
  return [...field(root, label).querySelectorAll('.activity-edit__row-remove')]
}

/** The row labels of one multi-reference editor, in row order. */
function rowLabels(root: Element, label: string) {
  return [...field(root, label).querySelectorAll('.activity-edit__row-label')].map((r) =>
    text(r).trim(),
  )
}

/** `activityType`'s FORMER "Rensa" clear button, kept so a test can assert its ABSENCE. */
function activityTypeClear(root: Element) {
  return [...field(root, 'Typ').querySelectorAll('button')].find((b) => text(b).trim() === 'Rensa')
}

function saveButton(root: Element) {
  return [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Spara')
}

/** The `groups` field's inline error (D33): FormField's own error paragraph. */
function groupsError(root: Element) {
  return field(root, 'Grupper').querySelector('.form-field__error')
}

/** The single Activity object of the Nth `activities.update` call. */
function sentActivity(n = 0): Activity {
  const items = updateMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

/** The sent object as a bag of keys, for the `'key' in sent` assertions. */
function sentRaw(n = 0): Record<string, unknown> {
  return sentActivity(n) as unknown as Record<string, unknown>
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
  // Vue's reset `vi.fn()` returned undefined: the PUT "succeeds" unless a test says otherwise.
  getMock = vi.spyOn(activities, 'get').mockResolvedValue(loadedActivity())
  updateMock = vi.spyOn(activities, 'update').mockResolvedValue(undefined)
  orgGetMock = vi.spyOn(organisations, 'get').mockResolvedValue(org('org-1', 'Vasa skola'))
  schoolTypesMock = vi
    .spyOn(skolverketOpenData, 'schoolTypesOfSchoolUnit')
    .mockRejectedValue(new Error('open data offline'))
  // The batch lookups that NAME the loaded references. A teacher is a reference to a
  // DUTY, so its name is two hops: duties.lookup → persons.lookup.
  orgLookupMock = vi
    .spyOn(organisations, 'lookup')
    .mockResolvedValue(page([org('org-1', 'Vasa skola')]))
  groupLookupMock = vi.spyOn(groups, 'lookup').mockResolvedValue(page([group('g1', '7A')]))
  dutyLookupMock = vi.spyOn(duties, 'lookup').mockResolvedValue(page([duty('d1', 'p1')]))
  personLookupMock = vi
    .spyOn(persons, 'lookup')
    .mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
  // Primed so a test can prove they are NOT called.
  activityLookupMock = vi
    .spyOn(activities, 'lookup')
    .mockResolvedValue(page([loadedActivity({ id: 'a-parent' })]))
  // The picker sources (only hit when a dropdown is opened).
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(page([org('org-1', 'Vasa skola')]))
  groupListMock = vi.spyOn(groups, 'list').mockResolvedValue(page([group('g1', '7A')]))
  dutyListMock = vi.spyOn(duties, 'list').mockResolvedValue(page([duty('d1', 'p1')]))
  activityListMock = vi
    .spyOn(activities, 'list')
    .mockResolvedValue(page([loadedActivity({ id: 'a-parent' })]))

  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ActivityEditView (UC-ACT-04 edit) — prefill', () => {
  it('loads by route param and prefills every field, pickers AND rows showing NAMES not UUIDs', async () => {
    const { root } = await mountAt('a1')

    expect(getMock).toHaveBeenCalledWith('a1')

    // The text input and the enum select.
    expect(nameInput(root).value).toBe('Matematik 7A')
    // The VALUE stays the exact contract literal (REQ-UX-13), not a label.
    expect(select(root).value()).toBe('Undervisning')

    // The ONE remaining single picker holds the loaded id...
    const orgPicker = picker(root, 'Skolenhet')
    expect(orgPicker.value()).toBe('org-1')

    // ...and is SEEDED with the name the batch lookup resolved.
    expect(orgPicker.selectedLabel()).toBe('Vasa skola')
    expect(orgPicker.selectedLabel()).not.toContain('org-1')

    // ...and that is what actually reaches the input the user reads.
    expect((field(root, 'Skolenhet').querySelector('input') as HTMLInputElement).value).toBe(
      'Vasa skola',
    )

    // `parentActivity` reads as the raw id on purpose: it is Skolverket's.
    expect(parentInput(root).value).toBe(PARENT_ID)
    expect(inField(root, PARENT_LABEL, ReferencePicker)).toHaveLength(0)

    // THE COLLECTION ROWS are named too — neither may read as a UUID.
    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])
    expect(text(field(root, 'Grupper'))).not.toContain('g1')
    expect(text(field(root, 'Lärare'))).not.toContain('d1')
  })

  it('renders the id read-only in the metadata section, never as an input', async () => {
    const { root } = await mountAt('a1')

    expect(text(root)).toContain('Metadata')
    expect(text(root)).toContain('a1')
    // No Advanced disclosure on edit, and the id is in no input.
    expect(root.querySelector('details')).toBeNull()
    const inputValues = [...root.querySelectorAll('input')].map((i) => i.value)
    expect(inputValues).not.toContain('a1')
  })

  it('costs FIVE calls to load a fully populated activity: the record plus ONE lookup per type', async () => {
    await mountAt('a1')

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    // The request this change removed — asserted as ABSENT even with a parent set.
    expect(activityLookupMock).not.toHaveBeenCalled()

    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1'] })
    expect(groupLookupMock).toHaveBeenCalledWith({ ids: ['g1'] })
    expect(dutyLookupMock).toHaveBeenCalledWith({ ids: ['d1'] })
    // The persons hop is CHAINED off the duties, never a per-teacher GET.
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1'] })

    // The pickers fetch only when OPENED, so they add nothing on load.
    expect(orgListMock).not.toHaveBeenCalled()
    expect(groupListMock).not.toHaveBeenCalled()
    expect(dutyListMock).not.toHaveBeenCalled()
    expect(activityListMock).not.toHaveBeenCalled()
  })

  it('costs only THREE calls for the minimum record (an empty batch issues no request)', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ activityType: undefined, teachers: undefined, parentActivity: undefined }),
    )
    await mountAt('a1')

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).not.toHaveBeenCalled()
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(activityLookupMock).not.toHaveBeenCalled()
  })

  it('prefers an embedded displayName when the server did expand it', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ organisation: { id: 'org-1', displayName: 'Vasa skola' } }),
    )
    orgLookupMock.mockResolvedValue(page([]))
    const { root } = await mountAt()

    expect(picker(root, 'Skolenhet').selectedLabel()).toBe('Vasa skola')
  })

  it('seeds NO label rather than a UUID when a name cannot be resolved at all', async () => {
    orgLookupMock.mockResolvedValue(page([]))
    const { root } = await mountAt()

    // A raw UUID is never written into the input.
    expect(picker(root, 'Skolenhet').selectedLabel()).toBe('')
  })

  it('shows a quiet notice (no toast) when a name lookup fails, and still holds the ids', async () => {
    groupLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt()

    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    expect(picker(root, 'Skolenhet').value()).toBe('org-1')
  })

  it("sets the breadcrumb label to the activity's own displayName", async () => {
    getMock.mockResolvedValue(loadedActivity({ displayName: 'Svenska 8B' }))
    await mountAt()
    expect(dynamicBreadcrumbLabel()()).toBe('Svenska 8B')
  })

  it('shows a skeleton while loading, then the form', async () => {
    let resolve!: (a: Activity) => void
    getMock.mockReturnValue(new Promise<Activity>((r) => (resolve = r)))

    const { root } = await mountAt('a1')

    expect(root.querySelector('.activity-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolve(loadedActivity())
    await settle(harness.fixture)
    expect(root.querySelector('.activity-edit__skeleton')).toBeNull()
    expect(root.querySelector('form')).not.toBeNull()
  })

  // The collections' rows are plain text with no picker to catch a late label, so the
  // form must not be revealed until the lookups have settled.
  it('keeps the skeleton up until the reference names have resolved', async () => {
    let resolveGroupLookup!: (p: ListResponse<Group>) => void
    groupLookupMock.mockReturnValue(
      new Promise<ListResponse<Group>>((r) => (resolveGroupLookup = r)),
    )

    const { root } = await mountAt('a1')

    // The record has arrived, but a name has not — the form is still not revealed.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(root.querySelector('.activity-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolveGroupLookup(page([group('g1', '7A')]))
    await settle(harness.fixture)

    expect(root.querySelector('form')).not.toBeNull()
    // The rows were built WITH the name, so they carry it from the first paint.
    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
  })

  it('renders the not-found fallback with a back link on load failure (never stranded)', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Aktiviteten kunde inte hämtas')
    expect(root.querySelector('form')).toBeNull()
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()
    await click(back!)
    expect(router.url).toBe('/activities')

    // An activity that never loaded has no references to resolve → ZERO lookups.
    expect(orgLookupMock).not.toHaveBeenCalled()
    expect(groupLookupMock).not.toHaveBeenCalled()
    expect(dutyLookupMock).not.toHaveBeenCalled()
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(activityLookupMock).not.toHaveBeenCalled()
  })
})

// THE ACCEPTANCE CRITERION: one PUT /activities, a one-item array, the UNCHANGED id, and
// the edited fields applied.
describe('ActivityEditView — the PUT payload', () => {
  it('sends ONE PUT with a one-item array, the unchanged id and the edited fields', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect(sent.id).toBe('a1')
    expect(sent.displayName).toBe('Matematik 7B')
    expect(sent.organisation).toEqual({ id: 'org-1' })
    expect(sent.groups).toEqual([{ id: 'g1' }])
    expect(sent.teachers).toEqual([{ duty: { id: 'd1' } }])
    expect(sent.activityType).toBe('Undervisning')
    expect(sent.parentActivity).toEqual({ id: PARENT_ID })

    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
    expect(toasts[0].message).toBe('Aktiviteten uppdaterades')
    expect(router.url).toBe('/activities/a1')
  })

  // `meta` is readOnly/server-owned, so it must be STRIPPED.
  it('sends NO `meta` key, even though the loaded activity had one', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect('meta' in sentActivity()).toBe(false)
    expect(sentActivity().meta).toBeUndefined()
  })

  it('round-trips a field the TS model does not declare (no data loss)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(sentRaw().serverOnlyField).toBe('keep-me')
  })

  it('rewrites group references as BARE {id} (a readOnly displayName is never echoed)', async () => {
    getMock.mockResolvedValue(
      loadedActivity({
        groups: [{ id: 'g1', displayName: '7A' }],
        organisation: { id: 'org-1', displayName: 'Vasa skola' },
      }),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(sentActivity().groups).toEqual([{ id: 'g1' }])
    expect(sentActivity().organisation).toEqual({ id: 'org-1' })
  })

  // The no-data-loss rule one level DOWN: a kept teacher goes back out as the ORIGINAL
  // object rather than being rebuilt as `{duty:{id}}`.
  it("preserves a kept teacher's undeclared DutyAssignment fields (no data loss inside the collection)", async () => {
    getMock.mockResolvedValue(
      // The double cast is the POINT: these fields are undeclared by construction.
      loadedActivity({
        teachers: [{ duty: { id: 'd1' }, grader: true, minutesPlanned: 45 }],
      } as unknown as Partial<Activity>),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(sentActivity().teachers).toEqual([
      { duty: { id: 'd1' }, grader: true, minutesPlanned: 45 },
    ])
  })
})

// `teachers` is optional, and a PUT is a FULL REPLACE: an omitted key could read as "leave
// the existing teachers alone", so the key is ALWAYS sent.
describe('ActivityEditView — an emptied `teachers` is sent as an EXPLICIT [], never an omitted key', () => {
  it('sends `teachers: []` — NOT an absent key — when every teacher is removed', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    expect(removeButtons(root, 'Lärare')).toHaveLength(1)
    await click(removeButtons(root, 'Lärare')[0])
    expect(removeButtons(root, 'Lärare')).toHaveLength(0)

    await submit(root)

    // The choice, asserted both ways round so it cannot drift.
    expect('teachers' in sentActivity()).toBe(true)
    expect(sentActivity().teachers).toEqual([])

    // The rest of the record is intact — only the teachers went away.
    expect(sentActivity().id).toBe('a1')
    expect(sentActivity().groups).toEqual([{ id: 'g1' }])
    expect(sentRaw().serverOnlyField).toBe('keep-me')
  })

  it('sends `teachers: []` for an activity that never had any (one rule, one reading)', async () => {
    getMock.mockResolvedValue(loadedActivity({ teachers: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(sentActivity().teachers).toEqual([])
  })

  it('serialises added teachers as [{duty:{id}}] and drops removed ones', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await addTeacher(root, 'd9', 'Bertil Berg')
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson', 'Bertil Berg'])

    // Drop the PREFILLED one, keep the newly picked one.
    await click(removeButtons(root, 'Lärare')[0])
    await submit(root)

    expect(sentActivity().teachers).toEqual([{ duty: { id: 'd9' } }])
  })

  it('refuses a duplicate of a PREFILLED teacher with a quiet notice, never a second row', async () => {
    const { root } = await mountAt()

    await addTeacher(root, 'd1', 'Anna Andersson')

    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])
    expect(text(field(root, 'Lärare'))).toContain('Tjänstgöringen är redan tillagd.')
    expect(field(root, 'Lärare').querySelector('.form-field__error')).toBeNull()
  })
})

// The `groups` MINIMUM on edit (D33) and the group type rule (D34).
describe('ActivityEditView — only Undervisning groups may be linked (D34)', () => {
  /** A loaded activity with one `Undervisning` group (7A) and one `Klass` group (7B). */
  async function mountWithKlassGroup() {
    getMock.mockResolvedValue(loadedActivity({ groups: [{ id: 'g1' }, { id: 'g2' }] }))
    groupLookupMock.mockResolvedValue(
      page([group('g1', '7A'), { ...group('g2', '7B'), groupType: 'Klass' }]),
    )
    return mountAt()
  }

  it('asks the server for `Undervisning` groups ONLY, under the loaded organisation', async () => {
    const { root } = await mountAt()
    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)

    // Whole object: a query that dropped the type scope would offer every group type.
    expect(groupListMock).toHaveBeenCalledTimes(1)
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })
  })

  it('flags a LOADED group of another type AT LOAD, names it, and refuses the save', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountWithKlassGroup()

    // Both rows are on screen — nothing is removed for the user…
    expect(rowLabels(root, 'Grupper')).toEqual(['7A', '7B'])
    // …but the error is up BEFORE any interaction, and it names ONLY the offending row.
    expect(text(groupsError(root)!).trim()).toBe(
      'Endast undervisningsgrupper kan kopplas. Ta bort 7B.',
    )

    await submit(root)
    expect(updateMock).not.toHaveBeenCalled()
    expect(saveButton(root)!.hasAttribute('disabled')).toBe(true)
  })

  it('removing the offending row retires the error, and the save sends the rest', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountWithKlassGroup()

    await click(removeButtons(root, 'Grupper')[1])
    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(groupsError(root)).toBeNull()

    await submit(root)
    expect(sentActivity().groups).toEqual([{ id: 'g1' }])
  })

  it('does NOT block when the type is UNKNOWN (the lookup failed): no fact, no refusal', async () => {
    updateMock.mockResolvedValue(undefined)
    groupLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt()

    // The row is held by id (the degraded-lookup path), and no type is known for it.
    expect(rowLabels(root, 'Grupper')).toEqual(['g1'])
    expect(groupsError(root)).toBeNull()

    await submit(root)
    expect(sentActivity().groups).toEqual([{ id: 'g1' }])
  })
})

describe('ActivityEditView — groups are required on edit (D33: block, never warn)', () => {
  it('does NOT save with every group removed; shows the inline error and makes no API call', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(removeButtons(root, 'Grupper')[0])
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
    // The ERROR anatomy, not D26's sibling warning.
    expect(root.querySelector('.activity-edit__warning')).toBeNull()
    expect(text(root)).not.toContain('Aktiviteten har inga grupper.')
    // After the refused attempt Save is disabled until the form is valid (REQ-VAL-01).
    expect(saveButton(root)!.hasAttribute('disabled')).toBe(true)
  })

  it('shows the error on the REMOVAL itself, before any submit attempt', async () => {
    const { root } = await mountAt()

    // A freshly loaded activity that has groups says nothing…
    expect(groupsError(root)).toBeNull()
    await click(removeButtons(root, 'Grupper')[0])

    // …and the removal is the interaction that arms it, there being no blur to hang it on.
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
  })

  it('re-adding a group retires the error, and the save carries the new row', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(removeButtons(root, 'Grupper')[0])
    expect(groupsError(root)).not.toBeNull()

    await addGroup(root, 'g9', '8B')
    expect(groupsError(root)).toBeNull()

    await submit(root)
    expect(sentActivity().groups).toEqual([{ id: 'g9' }])
  })

  it('serialises added and removed groups as [{id}…]', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await addGroup(root, 'g2', '7B')
    await addGroup(root, 'g3', '7C')
    expect(rowLabels(root, 'Grupper')).toEqual(['7A', '7B', '7C'])

    await click(removeButtons(root, 'Grupper')[1])
    await submit(root)

    expect(sentActivity().groups).toEqual([{ id: 'g1' }, { id: 'g3' }])
  })

  it('refuses a duplicate of a PREFILLED group with a quiet notice, never a second row', async () => {
    const { root } = await mountAt()

    await addGroup(root, 'g1', '7A')

    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(text(field(root, 'Grupper'))).toContain('Gruppen är redan tillagd.')
  })

  it('picking a group through the REAL picker appends a named row', async () => {
    groupListMock.mockResolvedValue(page([group('g1', '7A'), group('g9', '8B')]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)
    const option = [...field(root, 'Grupper').querySelectorAll('.reference-picker__item')].find(
      (o) => text(o).includes('8B'),
    )
    expect(option).toBeTruthy()
    await click(option!)

    expect(rowLabels(root, 'Grupper')).toEqual(['7A', '8B'])

    await submit(root)
    expect(sentActivity().groups).toEqual([{ id: 'g1' }, { id: 'g9' }])
  })
})

// The two SINGLE-valued fields that UC-INF-27 turned REQUIRED: there is no clearing path
// to a saved payload at all.
describe('ActivityEditView — `activityType` / `parentActivity` are REQUIRED (UC-INF-27)', () => {
  it('offers NO clear affordance for `activityType`, so the PUT always carries it', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    expect(activityTypeClear(root)).toBeUndefined()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    const sent = sentActivity()
    expect('activityType' in sent).toBe(true)
    expect(sent.activityType).toBe('Undervisning')
  })

  it('BLOCKS the PUT after emptying `parentActivity`', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, '')
    await blur(parentInput(root))

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, PARENT_LABEL).querySelector('.form-field__error')!)).toContain(
      'Aktivitets-id hos Skolverket krävs.',
    )
  })

  // After a REPLACEMENT the form state no longer matches the spread of the loaded record,
  // so this proves validity is driven by the live form state.
  it('still blocks when `parentActivity` is emptied AFTER typing a different one', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, OTHER_ID)
    await setParentActivity(root, '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
  })

  // A legacy record opens INVALID and cannot be saved until the user supplies both.
  it('blocks an activity that arrived WITHOUT both keys, until the user supplies them', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ activityType: undefined, parentActivity: undefined }),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Typ').querySelector('.form-field__error')!)).toContain('Typ krävs.')
    expect(text(field(root, PARENT_LABEL).querySelector('.form-field__error')!)).toContain(
      'Aktivitets-id hos Skolverket krävs.',
    )

    // Supplying both unblocks it, and both reach the wire.
    await selectActivityType(root, 'Provaktivitet')
    await setParentActivity(root, OTHER_ID)
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect(sent.activityType).toBe('Provaktivitet')
    expect(sent.parentActivity).toEqual({ id: OTHER_ID })
    expect(Object.keys(sent.parentActivity!)).toEqual(['id'])
    // The rest of the record still round-trips untouched.
    expect(sentRaw().serverOnlyField).toBe('keep-me')
  })

  it('states the requirement in ONE clause — there is no second input path to name', async () => {
    const { root } = await mountAt()

    await setParentActivity(root, '')
    await blur(parentInput(root))

    const error = text(field(root, PARENT_LABEL).querySelector('.form-field__error')!).trim()
    expect(error).toBe('Aktivitets-id hos Skolverket krävs.')
    expect(error).not.toContain('Välj en aktivitet i listan')
  })

  it('sends a changed activityType as the exact contract literal, and a newly typed id', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectActivityType(root, 'Provaktivitet')
    await setParentActivity(root, OTHER_ID)
    await submit(root)

    expect(sentActivity().activityType).toBe('Provaktivitet')
    expect(sentActivity().parentActivity).toEqual({ id: OTHER_ID })
  })
})

// UC-ACT-03 on the EDIT screen: an id the user does not touch ROUND-TRIPS UNCHANGED.
describe('ActivityEditView — UC-ACT-03: the Skolverket parentActivity id', () => {
  const SKOLVERKET_ID = PARENT_ID
  const REPLACEMENT = 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70'

  // THE ONE THAT MATTERS: the id is not ours, so the screen must never "fix" it.
  it('round-trips the id UNCHANGED when another field is edited', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect(sent.displayName).toBe('Matematik 7B')
    expect(sent.parentActivity).toEqual({ id: SKOLVERKET_ID })
    expect(Object.keys(sent.parentActivity!)).toEqual(['id'])
  })

  it('prefills the input with the raw id and issues NO activities lookup', async () => {
    const { root } = await mountAt()

    expect(parentInput(root).value).toBe(SKOLVERKET_ID)
    expect(activityLookupMock).not.toHaveBeenCalled()
    // The notice that used to sit beside this input, by its retired data-testid.
    expect(root.querySelector('[data-testid="parent-activity-unresolved"]')).toBeNull()
  })

  it('replaces the id on the wire when a new one is typed over it', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, REPLACEMENT)
    await submit(root)

    expect(sentActivity().parentActivity).toEqual({ id: REPLACEMENT })
  })

  it('trims surrounding whitespace off a pasted id before it reaches the wire', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, `  ${REPLACEMENT}\n`)
    await submit(root)

    expect(sentActivity().parentActivity).toEqual({ id: REPLACEMENT })
  })

  it('BLOCKS the PUT when the input is emptied — there is no "no parent" to save', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, '')
    await blur(parentInput(root))

    expect(text(field(root, PARENT_LABEL).querySelector('.form-field__error')!)).toContain(
      'Aktivitets-id hos Skolverket krävs.',
    )

    await submit(root)
    expect(updateMock).not.toHaveBeenCalled()

    // Typing one unblocks it.
    await setParentActivity(root, REPLACEMENT)
    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().parentActivity).toEqual({ id: REPLACEMENT })
  })

  // The gateway enforces `format: "uuid"` and answers an opaque, field-less 400 otherwise.
  it('BLOCKS the PUT when the id is edited into something malformed', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setParentActivity(root, 'inte-ett-uuid')
    await blur(parentInput(root))

    expect(text(field(root, PARENT_LABEL).querySelector('.form-field__error')!)).toContain(
      'Id måste vara ett giltigt UUID.',
    )

    await submit(root)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('marks the field required, on the one control there is (REQ-UX-21)', async () => {
    const { root } = await mountAt()

    expect(field(root, PARENT_LABEL).querySelector('.form-field__required')).not.toBeNull()
    expect(inField(root, PARENT_LABEL, ReferencePicker)).toHaveLength(0)
  })

  it('keeps exactly ONE primary button (REQ-UX-18)', async () => {
    const { root } = await mountAt()
    const primaries = root.querySelectorAll('.app-button--primary')

    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Spara')
  })
})

describe('ActivityEditView — validation and submit mechanics', () => {
  it('blocks submit with an inline error when displayName is emptied; makes no API call', async () => {
    const { root } = await mountAt()

    await setValue(nameInput(root), '   ')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Namn'))).toContain('Namn krävs.')
  })

  it('blocks submit with an inline error when organisation is cleared; makes no API call', async () => {
    const { root } = await mountAt()

    await setOrganisation(root, '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(field(root, 'Skolenhet'))).toContain('Skolenhet krävs.')
  })

  // The UC-ORG-02 double-submit regression: Save is a type="submit" button and the
  // form's (submit) is the ONLY handler, so a click and Enter each fire it once.
  it('clicking Save submits exactly once', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    const save = saveButton(root)!
    expect(save.getAttribute('type')).toBe('submit')
    await click(save)

    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('Enter (the native form submit) submits exactly once', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

// The 400: no field information, so the server's message is rendered form-level and is
// NEVER attributed to a field by guessing.
describe('ActivityEditView — server 400 (UC-X-01 seam)', () => {
  it("renders the server's message as a form-level error and does not navigate", async () => {
    updateMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Gruppen hittades inte.' }),
    )
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Gruppen hittades inte.')
    expect(router.url).not.toBe('/activities/a1')
    expect(router.url).toBe('/activities/a1/edit')
    // The error toast was suppressed (onFieldErrors returned true).
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('does NOT fabricate a per-field error from the message text', async () => {
    updateMock.mockRejectedValue(
      new ApiError(400, { code: 'REF', message: 'Gruppen hittades inte.' }),
    )
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    for (const label of ['Namn', 'Grupper', 'Skolenhet', 'Typ', 'Lärare']) {
      expect(field(root, label).querySelector('.form-field__error')).toBeNull()
    }
  })
})

describe('ActivityEditView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from an unchanged (clean) form', async () => {
    await mountAt()
    await harness.navigateByUrl('/activities')
    await settle(harness.fixture)
    expect(router.url).toBe('/activities')
  })

  // The load snapshot captures the COLLECTIONS, so add-then-remove lands back on clean.
  it('leaves freely after adding and then removing the same group', async () => {
    const { root } = await mountAt()

    await addGroup(root, 'g9', '8B')
    await click(removeButtons(root, 'Grupper')[1])

    await harness.navigateByUrl('/activities')
    await settle(harness.fixture)
    expect(router.url).toBe('/activities')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })

  it('shows the confirm dialog when leaving an edited form (navigation held)', async () => {
    const { root } = await mountAt()
    await setValue(nameInput(root), 'Matematik 7B')

    await navigate('/activities')

    expect(router.url).toBe('/activities/a1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountAt()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(nameInput(root), 'Matematik 7B')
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

  it('treats a removed teacher as an unsaved change', async () => {
    const { root } = await mountAt()
    await click(removeButtons(root, 'Lärare')[0])

    await navigate('/activities')

    expect(router.url).toBe('/activities/a1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  it('confirming the dialog completes the navigation', async () => {
    const { root } = await mountAt()
    await setValue(nameInput(root), 'Matematik 7B')

    await navigate('/activities')
    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/activities')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountAt()
    await setValue(nameInput(root), 'Matematik 7B')

    await navigate('/activities')
    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/activities/a1/edit')
    // Re-expressed: VTU `findComponent(AppDialog).exists()` → the AppDialog host is still mounted.
    expect(root.querySelector('app-dialog')).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(router.url).toBe('/activities/a1')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// UC-X-04 — stale-edit protection: the wiring on this view, and that the check does NOT
// re-pay for this screen's reference lookups.
describe('ActivityEditView — stale-edit protection (UC-X-04)', () => {
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  function dialogButton(label: string) {
    return [
      ...document.body.querySelector('.app-dialog__content')!.querySelectorAll('button'),
    ].find((b) => text(b).includes(label))
  }

  it('sends the PUT with no warning when meta.modified is unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().displayName).toBe('Matematik 7B')
  })

  it('WARNS before the PUT when meta.modified changed, and sends nothing', async () => {
    getMock.mockResolvedValueOnce(loadedActivity()).mockResolvedValue(loadedActivity({ meta: V2 }))
    const { root } = await mountAt('a1')

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // One primary on the screen even with the warning open (REQ-UX-18).
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('"save anyway" PUTs the edits, with `meta` still stripped', async () => {
    getMock.mockResolvedValueOnce(loadedActivity()).mockResolvedValue(loadedActivity({ meta: V2 }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await setValue(nameInput(root), 'Matematik 7B')
    await submit(root)

    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentActivity().displayName).toBe('Matematik 7B')
    expect('meta' in sentRaw()).toBe(false)
    // The unedited server-only field still round-trips (no data loss).
    expect(sentRaw().serverOnlyField).toBe('keep-me')
  })

  it('the check costs ONE activity GET and NONE of the four lookups', async () => {
    getMock
      .mockResolvedValueOnce(loadedActivity())
      .mockResolvedValue(loadedActivity({ displayName: 'Matematik 7C', meta: V2 }))
    const { root } = await mountAt('a1')

    // Load: the record plus one lookup per referenced type.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(activityLookupMock).not.toHaveBeenCalled()

    await setValue(nameInput(root), 'Matematik 7B')
    expect(getMock).toHaveBeenCalledTimes(1)

    await submit(root)

    // The check needs only `meta.modified`: ONE extra GET, no lookups repeated.
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(activityLookupMock).not.toHaveBeenCalled()

    // Reload: a third record GET; the asked-id registry means no lookup repeats.
    await click(dialogButton('Läs in serverns version')!)
    // Trap 3: the reload re-renders the form only after its own awaits; settle again.
    await settle(harness.fixture)

    expect(updateMock).not.toHaveBeenCalled()
    expect(getMock).toHaveBeenCalledTimes(3)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(nameInput(root).value).toBe('Matematik 7C')
  })

  // UC-INF-47 — "load the server version" REPLACES both collections, so neither editor's
  // duplicate notice may survive it. The PRECONDITION (both notices on screen) is asserted.
  it('the reload CLEARS both duplicate notices, which named rows from the previous load', async () => {
    getMock.mockResolvedValueOnce(loadedActivity()).mockResolvedValue(
      loadedActivity({
        groups: [{ id: 'g9' }],
        teachers: [{ duty: { id: 'd9' } }],
        meta: V2,
      }),
    )
    groupLookupMock.mockResolvedValue(page([group('g1', '7A'), group('g9', '8B')]))
    dutyLookupMock.mockResolvedValue(page([duty('d1', 'p1'), duty('d9', 'p9')]))
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p9', 'Bertil', 'Berg')]),
    )
    const { root } = await mountAt('a1')

    // Raise BOTH notices by re-picking the prefilled rows.
    await addGroup(root, 'g1', '7A')
    await addTeacher(root, 'd1', 'Anna Andersson')

    // PRECONDITION: both quiet notices really are on screen, naming the loaded rows.
    expect(text(field(root, 'Grupper'))).toContain('Gruppen är redan tillagd.')
    expect(text(field(root, 'Lärare'))).toContain('Tjänstgöringen är redan tillagd.')
    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])

    await submit(root)
    expect(document.body.textContent).toContain('Posten har ändrats')
    await click(dialogButton('Läs in serverns version')!)
    await settle(harness.fixture)

    // The rows are the freshly fetched ones, named by the lookups...
    expect(rowLabels(root, 'Grupper')).toEqual(['8B'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Bertil Berg'])
    // ...and NEITHER notice outlived the list it described.
    expect(text(field(root, 'Grupper'))).not.toContain('redan tillagd')
    expect(text(field(root, 'Lärare'))).not.toContain('redan tillagd')
    expect(root.querySelectorAll('.activity-edit__notice')).toHaveLength(0)
  })
})

// UC-INF-31 — an activity that CANNOT be saved must say WHY. Asserted in BOTH directions:
// present for a record that ARRIVED without a field, absent when the user EMPTIES one.
describe('ActivityEditView — UC-INF-31: an activity that loaded INCOMPLETE explains itself', () => {
  function legacyNotice(root: Element) {
    return root.querySelector('.activity-edit__legacy-notice')
  }
  function activityTypeError(root: Element) {
    return field(root, 'Typ').querySelector('.form-field__error')
  }
  function parentError(root: Element) {
    return field(root, PARENT_LABEL).querySelector('.form-field__error')
  }
  function withoutBoth() {
    getMock.mockResolvedValue(
      loadedActivity({ activityType: undefined, parentActivity: undefined }),
    )
  }

  it('states that the RECORD arrived incomplete, why, and names BOTH missing fields', async () => {
    withoutBoth()
    const { root } = await mountAt()

    const notice = legacyNotice(root)
    expect(notice).not.toBeNull()
    // A status, not an error: the user has done nothing wrong (REQ-UX-17).
    expect(notice!.getAttribute('role')).toBe('status')

    const noticeText = text(notice!)
    // (a) the gap came with the RECORD, not from an edit the user made...
    expect(noticeText).toContain('saknade ett eller flera obligatoriska fält när den lästes in')
    // (b) ...WHY the fields are required...
    expect(noticeText).toContain('DNP-provisionering till Skolverket')
    // (c) ...that the record must be completed before it can be saved...
    expect(noticeText).toContain('innan aktiviteten kan sparas')
    // (d) ...and WHICH fields, in the one notice.
    expect(noticeText).toContain('Typ: välj en typ nedan.')
    expect(noticeText).toContain('Aktivitets-id hos Skolverket: hämta id:t')

    // DISTINGUISHABLE from the ordinary required errors, which have not armed yet.
    expect(activityTypeError(root)).toBeNull()
    expect(parentError(root)).toBeNull()
    expect(root.querySelector('.activity-edit__notice')).toBeNull()
  })

  it('names ONLY the field that was actually missing (activityType alone)', async () => {
    getMock.mockResolvedValue(loadedActivity({ activityType: undefined }))
    const { root } = await mountAt()

    const noticeText = text(legacyNotice(root)!)
    expect(noticeText).toContain('Typ: välj en typ nedan.')
    expect(noticeText).not.toContain('Aktivitets-id hos Skolverket: hämta id:t')
  })

  it('names ONLY the field that was actually missing (parentActivity alone)', async () => {
    getMock.mockResolvedValue(loadedActivity({ parentActivity: undefined }))
    const { root } = await mountAt()

    const noticeText = text(legacyNotice(root)!)
    expect(noticeText).toContain('Aktivitets-id hos Skolverket: hämta id:t')
    expect(noticeText).not.toContain('Typ: välj en typ nedan.')
  })

  it('keeps the C6 warning on the parentActivity line', async () => {
    getMock.mockResolvedValue(loadedActivity({ parentActivity: undefined }))
    const { root } = await mountAt()

    const noticeText = text(legacyNotice(root)!)
    expect(noticeText).toContain('Skolverkets öppna data')
    expect(noticeText).toContain(
      'Bara formen kontrolleras, så ett felaktigt id sparas utan varning',
    )

    // The retired reveal, by its exact former label — and the second FormField's label.
    expect(
      [...root.querySelectorAll('button')].some(
        (b) => text(b).trim() === 'Ange id för en provaktivitet hos Skolverket',
      ),
    ).toBe(false)
    expect(text(root)).not.toContain('Ange id för överordnad aktivitet')
    expect(noticeText).not.toContain('den enda vägen')

    // The field's one control is a plain, enabled text input — nothing to open.
    expect(parentInput(root).disabled).toBe(false)
  })

  // THE OTHER DIRECTION: the emptiness is the user's own doing, so no notice.
  it('does NOT appear when the user clears fields that WERE present', async () => {
    const { root } = await mountAt()
    expect(legacyNotice(root)).toBeNull()

    await selectActivityType(root, '')
    await setParentActivity(root, '')
    await blur(parentInput(root))

    // The ordinary required errors arm...
    expect(text(activityTypeError(root)!)).toContain('Typ krävs.')
    expect(text(parentError(root)!)).toContain('Aktivitets-id hos Skolverket krävs.')
    // ...and the record-level claim stays absent.
    expect(legacyNotice(root)).toBeNull()
    expect(text(root)).not.toContain('saknade ett eller flera obligatoriska fält')
  })

  it('treats ANY parent id as present — only a genuinely absent one is missing', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ parentActivity: { id: '9b2f6d40-1c3e-4a55-9f0a-77c1b0d9e412' } }),
    )
    const { root } = await mountAt()

    expect(legacyNotice(root)).toBeNull()
    expect(activityLookupMock).not.toHaveBeenCalled()
  })

  // It describes the LOADED RECORD, not the current input.
  it('PERSISTS after the user supplies both fields and clears them again', async () => {
    withoutBoth()
    const { root } = await mountAt()
    expect(legacyNotice(root)).not.toBeNull()

    await selectActivityType(root, 'Provaktivitet')
    await setParentActivity(root, OTHER_ID)
    expect(legacyNotice(root)).not.toBeNull()
    // Both lines are still there: the notice is about the record, not the fields' values.
    expect(text(legacyNotice(root)!)).toContain('Typ: välj en typ nedan.')

    await selectActivityType(root, '')
    await setParentActivity(root, '')
    expect(legacyNotice(root)).not.toBeNull()
  })

  // The notice EXPLAINS the block; it does not lift it. Asserted on the WIRE.
  it('explains the block without weakening it: no PUT until both fields are completed', async () => {
    withoutBoth()
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(legacyNotice(root)).not.toBeNull()
    expect(text(activityTypeError(root)!)).toContain('Typ krävs.')
    expect(text(parentError(root)!)).toContain('Aktivitets-id hos Skolverket krävs.')

    await selectActivityType(root, 'Provaktivitet')
    await setParentActivity(root, OTHER_ID)
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect('activityType' in sent).toBe(true)
    expect(sent.activityType).toBe('Provaktivitet')
    expect(sent.parentActivity).toEqual({ id: OTHER_ID })
    // Nothing else moved to get there — no value was invented for the user (D5).
    expect(sent.id).toBe('a1')
    expect(sentRaw().serverOnlyField).toBe('keep-me')
  })

  it('adds no button of its own, so the screen still has exactly ONE primary', async () => {
    withoutBoth()
    const { root } = await mountAt()

    expect(legacyNotice(root)!.querySelectorAll('button')).toHaveLength(0)
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Spara')
  })
})

// UC-INF-10 — no inter-organisation references. The FIRST test matters most: a naive
// effect on organisationId would fire on prefill and empty a perfectly good activity.
describe('ActivityEditView (UC-INF-10) — org scoping on a loaded record', () => {
  const scopeNotice = (root: Element) => root.querySelector('.activity-edit__scope-notice')

  it('LOADING a record does not clear anything and shows no notice', async () => {
    const { root } = await mountAt()

    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])
    expect(scopeNotice(root)).toBeNull()
    // PRECONDITION: the organisation really was prefilled.
    expect(picker(root, 'Skolenhet').value()).toBe('org-1')
    // …and the form is therefore still valid and still submittable.
    expect(field(root, 'Grupper').querySelector('.form-field__error')).toBeNull()
  })

  it('scopes both pickers to the LOADED organisation', async () => {
    const { root } = await mountAt()

    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)
    await click(field(root, 'Lärare').querySelector('.reference-picker__trigger')!)

    // Whole-object assertions: the unscoped `{ limit }` query the defect sent fails here.
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })
    expect(dutyListMock).toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE, organisation: 'org-1' })
  })

  it('re-queries under the NEW organisation once the user changes it', async () => {
    const { root } = await mountAt()
    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)
    // PRECONDITION: the first query used the loaded organisation.
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })

    await setOrganisation(root, 'org-9')
    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)

    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-9'],
      groupType: ['Undervisning'],
    })
    expect(groupListMock).not.toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE })
  })

  it('CLEARS the loaded groups and teachers when the user changes the organisation', async () => {
    const { root } = await mountAt()

    // PRECONDITION: server-loaded rows are on screen before the change.
    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])

    await setOrganisation(root, 'org-9')

    expect(rowLabels(root, 'Grupper')).toEqual([])
    expect(rowLabels(root, 'Lärare')).toEqual([])

    const notice = scopeNotice(root)
    expect(notice).not.toBeNull()
    expect(text(notice!)).toContain('Skolenheten ändrades')
    expect(text(notice!)).toContain('Valda grupper togs bort')
    expect(text(notice!)).toContain('Valda lärare togs bort')

    // The error arms on the change itself, and it blocks (D33).
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
  })

  it('a stale group never reaches the wire after the organisation changed', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setOrganisation(root, 'org-9')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(rowLabels(root, 'Grupper')).toEqual([])
    expect(text(groupsError(root)!)).toContain('Minst en grupp krävs.')
  })

  it('re-picking under the NEW organisation sends only the new row', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setOrganisation(root, 'org-9')
    await addGroup(root, 'g-new', '9C')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentActivity()
    expect(sent.organisation).toEqual({ id: 'org-9' })
    expect(sent.groups).toEqual([{ id: 'g-new' }])
  })

  it('DISABLES both pickers when the user clears the organisation, and says why', async () => {
    const { root } = await mountAt()
    // PRECONDITION: both pickers start ENABLED.
    expect(picker(root, 'Grupper').disabled()).toBe(false)
    expect(picker(root, 'Lärare').disabled()).toBe(false)

    await setOrganisation(root, '')

    for (const label of ['Grupper', 'Lärare']) {
      expect(picker(root, label).disabled()).toBe(true)
      expect(field(root, label).querySelector('input')!.hasAttribute('disabled')).toBe(true)
      expect(text(field(root, label).querySelector('.form-field__helper')!).trim()).toBe(
        'Välj skolenhet först. Grupper och lärare hämtas därifrån.',
      )
    }
    // Clearing the organisation is itself a departure from one, so the rows went with it.
    expect(rowLabels(root, 'Grupper')).toEqual([])
    expect(rowLabels(root, 'Lärare')).toEqual([])
  })

  it('picking an organisation after a clear rescopes, and keeps explaining the empty lists', async () => {
    const { root } = await mountAt()

    await setOrganisation(root, '')
    // PRECONDITION: the clear is what emptied the lists and raised the notice.
    expect(rowLabels(root, 'Grupper')).toEqual([])
    expect(scopeNotice(root)).not.toBeNull()

    await setOrganisation(root, 'org-9')

    // Enabled again and scoped to the new organisation.
    expect(picker(root, 'Grupper').disabled()).toBe(false)
    await click(field(root, 'Grupper').querySelector('.reference-picker__trigger')!)
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-9'],
      groupType: ['Undervisning'],
    })

    // The notice STAYS: "the previous picks were removed" is still true.
    expect(scopeNotice(root)).not.toBeNull()
  })

  it('does NOT clear when the SAME organisation is re-picked', async () => {
    const { root } = await mountAt()

    await setOrganisation(root, 'org-1')

    expect(rowLabels(root, 'Grupper')).toEqual(['7A'])
    expect(rowLabels(root, 'Lärare')).toEqual(['Anna Andersson'])
    expect(scopeNotice(root)).toBeNull()
  })
})

// data-testid (D23 / UC-INF-74 phase 2b-ii): `group-row-<uuid>` / `teacher-row-<uuid>`.
// What this view pins is data-independent: the row id CONTAINS the referenced record's id,
// and it FOLLOWS its row across a deletion.

/** UUID-shaped ids that differ ONLY in their final character — a digit vs a letter. */
const GROUP_ENDS_DIGIT = 'aaaaaaaa-1111-4111-8111-000000000001'
const GROUP_ENDS_LETTER = 'bbbbbbbb-2222-4222-8222-00000000000f'

describe('ActivityEditView data-testid (D23 / UC-INF-74 phase 2b-ii)', () => {
  it('names the form, every singleton control and the loaded rows', async () => {
    const { root } = await mountAt('a1')

    expect(testids(root)).toEqual([
      'activity-form',
      'display-name',
      'school-unit',
      'groups',
      'group-row-g1',
      'remove-group',
      'activity-type',
      'teachers',
      'teacher-row-d1',
      'remove-teacher',
      'skolverket-activity',
      'parent-activity',
      'record-id',
      // `save`, `cancel` (and `form-error`) come from SaveBar itself.
      'cancel',
      'save',
    ])
    expect(text(testid(root, 'record-id')).trim()).toBe('a1')
  })

  it('lands each id on the CONTROL a test drives, never on a FormField layout wrapper', async () => {
    const { root } = await mountAt()

    expect([...root.querySelectorAll('.form-field[data-testid]')]).toEqual([])

    expect(testid(root, 'activity-form').tagName).toBe('FORM')
    expect(testid(root, 'display-name').tagName).toBe('INPUT')
    expect(testid(root, 'groups').tagName).toBe('INPUT')
    expect(testid(root, 'school-unit').tagName).toBe('INPUT')
    expect(testid(root, 'teachers').tagName).toBe('INPUT')
    expect(testid(root, 'parent-activity').tagName).toBe('INPUT')
    expect(testid(root, 'activity-type').getAttribute('role')).toBe('combobox')
    // On an EDIT form the record id is read-only text, not an input.
    expect(testid(root, 'record-id').tagName).toBe('DD')
  })

  // -- THE RULING -------------------------------------------------------------
  it('names each SERVER-LOADED row after the id the server sent', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ groups: [{ id: GROUP_ENDS_DIGIT }, { id: GROUP_ENDS_LETTER }] }),
    )
    groupLookupMock.mockResolvedValue(
      page([group(GROUP_ENDS_DIGIT, '7A'), group(GROUP_ENDS_LETTER, '7B')]),
    )
    const { root } = await mountAt()

    expect(text(testid(root, `group-row-${GROUP_ENDS_DIGIT}`))).toContain('7A')
    expect(text(testid(root, `group-row-${GROUP_ENDS_LETTER}`))).toContain('7B')

    // The control inside a row stays bare; two rows ⇒ the bare id is ambiguous view-wide.
    expect(root.querySelectorAll('[data-testid="remove-group"]')).toHaveLength(2)
    expect(() => testid(root, 'remove-group')).toThrow(/found 2/)
  })

  it('follows its row across a deletion — the property a positional id does not have', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ groups: [{ id: GROUP_ENDS_DIGIT }, { id: GROUP_ENDS_LETTER }] }),
    )
    groupLookupMock.mockResolvedValue(
      page([group(GROUP_ENDS_DIGIT, '7A'), group(GROUP_ENDS_LETTER, '7B')]),
    )
    const { root } = await mountAt()

    // Remove the FIRST row through its OWN id.
    await click(
      testid(root, `group-row-${GROUP_ENDS_DIGIT}`).querySelector('[data-testid="remove-group"]')!,
    )

    expect(root.querySelector(`[data-testid="group-row-${GROUP_ENDS_DIGIT}"]`)).toBeNull()
    expect(text(testid(root, `group-row-${GROUP_ENDS_LETTER}`))).toContain('7B')
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(1)
  })

  it('the 2b-i pin is FLAKY here, not merely wrong', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ groups: [{ id: GROUP_ENDS_DIGIT }, { id: GROUP_ENDS_LETTER }] }),
    )
    groupLookupMock.mockResolvedValue(
      page([group(GROUP_ENDS_DIGIT, '7A'), group(GROUP_ENDS_LETTER, '7B')]),
    )
    const { root } = await mountAt()

    const digitRow = `group-row-${GROUP_ENDS_DIGIT}`
    const letterRow = `group-row-${GROUP_ENDS_LETTER}`

    // 2b-i's rule catches the digit-ending id and misses the letter-ending one.
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([digitRow])
    expect(/-\d+$/.test(digitRow)).toBe(true)
    expect(/-\d+$/.test(letterRow)).toBe(false)

    // …so THIS is what the view pins instead: data-independent, and true of both.
    for (const [rowId, referenced] of [
      [digitRow, GROUP_ENDS_DIGIT],
      [letterRow, GROUP_ENDS_LETTER],
    ] as const) {
      expect(rowId).toContain(referenced)
      // VTU `.exists()` → `testid()` throws unless exactly one element matches.
      expect(testid(root, rowId)).toBeTruthy()
    }
  })

  /**
   * `load()` fills the lists with `setRows`, which does NOT run `add()`'s duplicate guard,
   * so a record written by another client can hold the same group twice. The ambiguous id
   * is the CORRECT outcome — and the only signal that the record is malformed.
   */
  it('does not paper over a server record that holds the same group twice', async () => {
    getMock.mockResolvedValue(
      loadedActivity({ groups: [{ id: GROUP_ENDS_DIGIT }, { id: GROUP_ENDS_DIGIT }] }),
    )
    groupLookupMock.mockResolvedValue(page([group(GROUP_ENDS_DIGIT, '7A')]))
    const { root } = await mountAt()

    // Two rows really are rendered…
    expect(root.querySelectorAll('[data-testid^="group-row-"]')).toHaveLength(2)
    // …and the shared helper REFUSES the ambiguous id.
    expect(() => testid(root, `group-row-${GROUP_ENDS_DIGIT}`)).toThrow(/found 2/)
  })

  it('keeps ONE id for the parentActivity field, in every state', async () => {
    const { root } = await mountAt()

    expect(testid(root, 'parent-activity').tagName).toBe('INPUT')
    expect(testid(root, 'parent-activity').getAttribute('disabled')).toBeNull()

    for (const retired of [
      'parent-activity-external',
      'open-external-parent',
      'cancel-external-parent',
      'parent-activity-unresolved',
    ]) {
      expect(root.querySelector(`[data-testid="${retired}"]`)).toBeNull()
    }

    await setValue(testid(root, 'parent-activity'), OTHER_ID)
    expect(root.querySelectorAll('[data-testid="parent-activity"]')).toHaveLength(1)
  })

  it('exposes legacy-notice only when the loaded record is missing required fields', async () => {
    const { root: complete } = await mountAt()
    expect(testids(complete)).not.toContain('legacy-notice')
    // VTU `unmount()` + a second mount → a fresh TestBed module.
    TestBed.resetTestingModule()

    getMock.mockResolvedValue(loadedActivity({ activityType: undefined }))
    const { root } = await mountAt()
    expect(testid(root, 'legacy-notice').getAttribute('role')).toBe('status')
  })

  it('exposes groups-error (FormField-derived) and never groups-warning', async () => {
    const { root } = await mountAt()
    expect(testids(root)).not.toContain('groups-error')
    expect(testids(root)).not.toContain('groups-warning')

    // Removing the last group arms the error on the removal itself, without any submit.
    await click(testid(root, 'group-row-g1').querySelector('[data-testid="remove-group"]')!)

    // D33: the empty list is an ERROR under the id FormField derives from `testid="groups"`.
    expect(text(testid(root, 'groups-error'))).toContain('Minst en grupp krävs.')
    expect(root.querySelector('[data-testid="groups-warning"]')).toBeNull()
  })

  it('renders no phase-2b ids on the not-found fallback (no form, no SaveBar)', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(testids(root)).toEqual([])
  })

  // Re-expressed: Vue's "Extraneous non-props attributes" warning (and its fragment-root
  // canary) cannot occur in Angular. The intent — no id is silently dropped on the way to
  // its control — is asserted as: nothing at all is logged through every branch that renders
  // an id, and every field id sits on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logged = () =>
      [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))

    const { root } = await mountAt()
    await addGroup(root, GROUP_ENDS_LETTER, '7B')
    await addTeacher(root, 'd2', 'Bo Bengtsson')
    for (const id of ['display-name', 'school-unit', 'groups', 'teachers', 'parent-activity']) {
      expect(root.querySelector(`input[data-testid="${id}"]`)).not.toBeNull()
    }
    expect(root.querySelector('button[data-testid="activity-type"]')).not.toBeNull()
    await submit(testid(root, 'activity-form').parentElement!)

    expect(logged().filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged()).toEqual([])
  })
})

// The live list from Skolverket open data: DOWN by default (see `beforeEach`).
describe('ActivityEditView — Skolverket open data (the live list of test activities)', () => {
  const LISTED = {
    id: PARENT_ID,
    displayName: 'GRGRMAT01_9',
    activityType: 'Provaktivitet',
    schoolType: 'GR',
    schoolYear: 9,
  }
  const OTHER = { ...LISTED, id: OTHER_ID, displayName: 'GRGRSVE01_9' }
  const skolverketPicker = (root: Element) => picker(root, 'Provaktivitet hos Skolverket')

  it('names the STORED id in the picker, and a new pick replaces the id that is sent', async () => {
    skolverketMock.mockResolvedValue([LISTED, OTHER])
    const { root } = await mountAt()

    expect(skolverketPicker(root).value()).toBe(PARENT_ID)
    expect(skolverketPicker(root).selectedLabel()).toBe('GRGRMAT01_9')
    expect(root.querySelector('[data-testid="parent-activity-unknown"]')).toBeNull()

    skolverketPicker(root).valueChange.emit(OTHER_ID)
    await settle(harness.fixture)
    await submit(root)

    expect(updateMock.mock.calls[0][0][0].parentActivity).toEqual({ id: OTHER_ID })
  })

  it('warns on load, without blocking Save, when the school unit or a group lacks the school type of the test', async () => {
    skolverketMock.mockResolvedValue([LISTED])
    schoolTypesMock.mockResolvedValue(['GY'])
    groupLookupMock.mockResolvedValue(page<Group>([{ ...group('g1', '7A'), schoolType: 'GY' }]))
    const { root } = await mountAt()

    expect(orgGetMock).toHaveBeenCalledWith('org-1')
    expect(schoolTypesMock).toHaveBeenCalledWith('SU-org-1')
    expect(text(testid(root, 'parent-school-unit-mismatch'))).toContain(
      'gäller skolformen GR, men enligt Skolverket har skolenheten: GY.',
    )
    expect(text(testid(root, 'parent-groups-mismatch'))).toContain('en annan: 7A (GY).')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('warns, without blocking Save, when the stored id is not in the loaded list', async () => {
    skolverketMock.mockResolvedValue([OTHER])
    const { root } = await mountAt()

    expect(
      root.querySelector('[data-testid="parent-activity-unknown"]')!.getAttribute('role'),
    ).toBe('status')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

import { Component, type Type } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, groups, organisations, skolverketOpenData } from '@/api'
import type { Group, ListResponse, Organisation } from '@/api'
import { AppDialog, SelectField, useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testids as testidsIn } from '../../../testing/testid'
import { GroupCreateView } from './group-create-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite stay real — they just push toasts — so the real success + onFieldErrors seam
// runs. `organisations.list` backs the organisation ReferencePicker (it fetches on open).
let createMock: MockInstance<typeof groups.create>
let orgListMock: MockInstance<typeof organisations.list>
// The soft school-type check reads the picked school unit (for its code), then asks Skolverket
// open data for that unit's school types. Open data is DOWN by default, so the form behaves
// exactly as it did before the check existed; a test that wants an answer resolves it.
let orgGetMock: MockInstance<typeof organisations.get>
let schoolTypesMock: MockInstance<typeof skolverketOpenData.schoolTypesOfSchoolUnit>

const VALID_UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// ISO-8601 UTC instant, as produced by `Date.prototype.toISOString()`.
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/

function org(id: string, displayName: string, schoolUnitCode: string): Organisation {
  return { id, displayName, schoolUnitCode }
}
function orgPage(
  data: Organisation[],
  pageToken: string | null = null,
): ListResponse<Organisation> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host).
const routes: Routes = [
  { path: 'groups', component: Stub },
  { path: 'groups/new', component: GroupCreateView, canDeactivate: [leaveGuard] },
  { path: 'groups/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/groups/new')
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

/** Vue `findComponent(X).vm.$emit('update:modelValue', v)`: fire the control's output itself. */
async function emitIn(root: Element, label: string, type: Type<unknown>, value: string) {
  const formField = field(root, label)
  harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((de) => formField.contains(de.nativeElement))!
    .triggerEventHandler('valueChange', value)
  await settle(harness.fixture)
}

/** Enum selects: fire the exact output SelectField's model declares. */
const selectGroupType = (root: Element, value: string) =>
  emitIn(root, 'Grupptyp', SelectField, value)
const selectSchoolType = (root: Element, value: string) =>
  emitIn(root, 'Skolform', SelectField, value)
/**
 * Selection shortcut for the payload/validation cases — the full open/search/select
 * interaction against the REAL picker has its own test below.
 */
const selectOrganisation = (root: Element, value: string) =>
  emitIn(root, 'Skolenhet', ReferencePicker, value)

/**
 * Fills every REQUIRED field. `schoolType` is one of them since UC-INF-27 (group.schema.json,
 * C9). Without it here, every test that submits would be blocked by validation.
 */
async function fillValid(root: Element) {
  await setValue(input(root, 'Namn'), 'Klass 7A')
  await selectGroupType(root, 'Klass')
  await selectSchoolType(root, 'GR')
  await selectOrganisation(root, 'org-1')
}

/** The single Group object of the Nth `groups.create` call. */
function sentGroup(n = 0): Group {
  const items = createMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  createMock = vi.spyOn(groups, 'create')
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(orgPage([org('org-1', 'Vasa skola', 'SU-1')]))
  orgGetMock = vi.spyOn(organisations, 'get').mockResolvedValue(org('org-1', 'Vasa skola', 'SU-1'))
  schoolTypesMock = vi
    .spyOn(skolverketOpenData, 'schoolTypesOfSchoolUnit')
    .mockRejectedValue(new Error('open data offline'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GroupCreateView (UC-GRP-02 create)', () => {
  it('renders with an auto-generated UUID and the advanced section collapsed', async () => {
    const { root } = await mountView()

    // Advanced disclosure is closed by default (REQ-UX-01).
    const details = root.querySelector('details')
    expect(details).not.toBeNull()
    expect(details!.getAttribute('open')).toBeNull()

    // The id field carries a generated UUID v4.
    expect(input(root, 'Id').value).toMatch(UUID_V4)
  })

  it('blocks submit with inline errors when required fields are empty; makes no API call', async () => {
    const { root } = await mountView()

    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
    expect(text(root)).toContain('Grupptyp krävs.')
    // `schoolType` joined the required list in UC-INF-27 (group.schema.json — C9).
    expect(text(root)).toContain('Skolform krävs.')
    expect(text(root)).toContain('Skolenhet krävs.')
  })

  it('blocks submit when no organisation is picked (REQ-VAL-01)', async () => {
    const { root } = await mountView()

    await setValue(input(root, 'Namn'), 'Klass 7A')
    await selectGroupType(root, 'Klass')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolenhet krävs.')
  })

  // THE SCHEMA DIVERGENCE (UC-GRP-02): the ingest OpenAPI lists `meta` in `Group.required`,
  // the validating group.schema.json does not (C9/C10). This pins the payload we chose —
  // conformance with both schemas — so the key is not dropped by accident.
  it('sends `meta` with ISO-8601 created AND modified timestamps (conformance, not necessity)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(createMock).toHaveBeenCalledTimes(1)
    const meta = sentGroup().meta
    expect(meta).toBeDefined()
    expect(meta!.created).toMatch(ISO_8601)
    expect(meta!.modified).toMatch(ISO_8601)
    // …and both are real, parseable instants.
    expect(Number.isNaN(Date.parse(meta!.created))).toBe(false)
    expect(Number.isNaN(Date.parse(meta!.modified))).toBe(false)
  })

  it('submits a single-item array with the exact enum literal + ObjectReference, and navigates', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    const generatedId = input(root, 'Id').value

    await fillValid(root)
    await submit(root)

    const sent = sentGroup()
    expect(sent.id).toBe(generatedId)
    expect(sent.displayName).toBe('Klass 7A')
    // The VALUE stays the exact contract literal (REQ-UX-13), not a label.
    expect(sent.groupType).toBe('Klass')
    expect(sent.organisation).toEqual({ id: 'org-1' })
    // schoolType is REQUIRED (UC-INF-27) and therefore always on the wire.
    expect(sent.schoolType).toBe('GR')
    // No member picked → the optional key is omitted, never sent as [].
    expect('groupMemberships' in sent).toBe(false)

    // Route names do not exist in Angular: the outcome is asserted (04 §3).
    expect(router.url).toBe(`/groups/${generatedId}`)
  })

  it('sends the chosen schoolType as the exact enum literal', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    // Re-pick, to prove the LAST choice is what reaches the wire (not the first).
    await selectSchoolType(root, 'GY')
    await submit(root)

    expect(sentGroup().schoolType).toBe('GY')
  })

  // UC-INF-27: `schoolType` is REQUIRED by group.schema.json (C9). The field cannot be unset
  // at all, so no payload can be produced without it and none can carry '' or null.
  it('blocks submit when no schoolType is chosen, and makes no API call', async () => {
    const { root } = await mountView()

    await setValue(input(root, 'Namn'), 'Klass 7A')
    await selectGroupType(root, 'Klass')
    await selectOrganisation(root, 'org-1')
    await submit(root)

    expect(createMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolform krävs.')
  })

  it('offers NO clear affordance for schoolType, so no payload can omit it', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)

    // The "Rensa skolform" button is gone (UC-INF-27).
    expect(
      [...root.querySelectorAll('button')].some((b) => text(b).trim() === 'Rensa skolform'),
    ).toBe(false)

    await submit(root)

    // The key is present with a real enum literal — never absent, never '', never null.
    const sent = sentGroup()
    expect('schoolType' in sent).toBe(true)
    expect(sent.schoolType).toBe('GR')
  })

  it('picks an organisation from the real picker and sends it as an ObjectReference', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    // Nothing is fetched before the picker is opened.
    expect(orgListMock).not.toHaveBeenCalled()

    await setValue(input(root, 'Namn'), 'Klass 7A')
    await selectGroupType(root, 'Klass')
    // Required since UC-INF-27; filled so this test can reach its own subject, the picker.
    await selectSchoolType(root, 'GR')

    // Open the dropdown the way a user does; options load on open (UC-X-01).
    await click(field(root, 'Skolenhet').querySelector('.reference-picker__trigger')!)

    const options = [...field(root, 'Skolenhet').querySelectorAll('.reference-picker__item')]
    expect(options).toHaveLength(1)
    expect(text(options[0])).toContain('Vasa skola')

    await click(options[0])

    await submit(root)

    expect(sentGroup().organisation).toEqual({ id: 'org-1' })
  })

  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    createMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/groups/new')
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

    expect(sentGroup().id).toBe(VALID_UUID)
  })
})

describe('GroupCreateView — dirty-state guard (REQ-UX-11)', () => {
  it('leaves freely from a clean (untouched) form', async () => {
    await mountView()
    await harness.navigateByUrl('/groups')
    await settle(harness.fixture)
    expect(router.url).toBe('/groups')
  })

  it('shows the confirm dialog when leaving a dirty form (navigation held)', async () => {
    const { root } = await mountView()
    await setValue(input(root, 'Namn'), 'Klass 7A')

    await navigate('/groups')

    expect(router.url).toBe('/groups/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(input(root, 'Namn'), 'Klass 7A')
    await navigate('/groups')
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
    await setValue(input(root, 'Namn'), 'Klass 7A')

    await navigate('/groups')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/groups')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountView()
    await setValue(input(root, 'Namn'), 'Klass 7A')

    await navigate('/groups')

    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/groups/new')
    expect(harness.fixture.debugElement.query(By.directive(AppDialog))).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)
    await submit(root)

    expect(router.url).toMatch(/^\/groups\/[0-9a-f-]{36}$/)
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). The element each id LANDS on is asserted rather
// than assumed.
// ---------------------------------------------------------------------------

describe('GroupCreateView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions', async () => {
    const { root } = await mountView()

    expect(testidsIn(root)).toEqual([
      'group-form',
      'display-name',
      'group-type',
      'school-unit',
      'school-type',
      'members',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
  })

  it('lands each id on the CONTROL the test drives, not on a FormField wrapper', async () => {
    const { root } = await mountView()

    for (const id of ['display-name', 'record-id']) {
      expect(root.querySelector(`[data-testid="${id}"]`)!.tagName).toBe('INPUT')
    }
    // SelectField → its trigger button, ReferencePicker → its input; both comboboxes.
    for (const id of ['group-type', 'school-type', 'school-unit']) {
      expect(root.querySelector(`[data-testid="${id}"]`)!.getAttribute('role')).toBe('combobox')
    }
    expect(root.querySelector('[data-testid="group-form"]')!.tagName).toBe('FORM')
    expect(root.querySelector('[data-testid="toggle-advanced"]')!.tagName).toBe('SUMMARY')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountView()

    expect(testidsIn(root)).not.toContain('school-type-error')

    await submit(root)

    expect(testidsIn(root)).toEqual([
      'group-form',
      'display-name',
      'display-name-error',
      'group-type',
      'group-type-error',
      'school-unit',
      'school-unit-error',
      'school-type',
      'school-type-error',
      'members',
      'toggle-advanced',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="school-type-error"]')!)).toContain(
      'Skolform krävs.',
    )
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
  // besides the (vacuous here) Vue warning, nothing is logged and every field id sits on its
  // control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { root } = await mountView()
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const selector of [
      'input[data-testid="display-name"]',
      'input[data-testid="record-id"]',
      'button[data-testid="group-type"]',
      'button[data-testid="school-type"]',
      'input[data-testid="school-unit"]',
    ]) {
      expect(root.querySelector(selector)).not.toBeNull()
    }
  })
})

describe('GroupCreateView — initial members (optional)', () => {
  /** A pick in the members picker: fire the exact output the ReferencePicker declares. */
  async function addMember(root: Element, id: string, label: string, schoolTypes?: string[]) {
    const formField = field(root, 'Medlemmar')
    harness.fixture.debugElement
      .queryAll(By.directive(ReferencePicker))
      .find((de) => formField.contains(de.nativeElement))!
      .triggerEventHandler('selected', { id, label, schoolTypes })
    await settle(harness.fixture)
  }

  // Soft member check: a picked person with no enrolment in the group's school type is NAMED
  // in a warning that never blocks Save. `schoolTypes` is what the person picker reports.
  it('warns, without blocking Save, about picked members not enrolled in the school type', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root) // school type GR

    await addMember(root, 'p-1', 'Anna Andersson', ['GR'])
    await addMember(root, 'p-2', 'Bo Berg', ['GY'])
    await addMember(root, 'p-3', 'Cecilia Ceder', []) // no enrolment at all (staff)
    await addMember(root, 'p-4', 'David Dahl') // the picker said nothing: unknown, silent

    const warning = root.querySelector('[data-testid="members-not-enrolled"]')!
    expect(warning.getAttribute('role')).toBe('status')
    expect(text(warning)).toContain('skolformen GR')
    expect(text(warning)).toContain('i den: Bo Berg, Cecilia Ceder.')

    // The warning follows the group's school type, and a removed row leaves it.
    await selectSchoolType(root, 'GY')
    expect(text(root.querySelector('[data-testid="members-not-enrolled"]')!)).toContain(
      'i den: Anna Andersson, Cecilia Ceder.',
    )

    await submit(root)
    expect(sentGroup().groupMemberships).toHaveLength(4)
  })

  it('says nothing about enrolments while no school type is chosen', async () => {
    const { root } = await mountView()
    await addMember(root, 'p-2', 'Bo Berg', ['GY'])

    expect(testidsIn(root)).not.toContain('members-not-enrolled')
  })

  it('sends the picked members as person references; a duplicate and a removed row are not sent', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await fillValid(root)

    await addMember(root, 'p-1', 'Anna Andersson')
    await addMember(root, 'p-2', 'Bo Berg')
    expect(text(field(root, 'Medlemmar'))).toContain('Medlemmar (2)')

    // The same person again is refused with the quiet notice, not added twice.
    await addMember(root, 'p-1', 'Anna Andersson')
    expect(testidsIn(root)).toContain('members-duplicate')

    await click(root.querySelector('[data-testid="member-row-p-2"] [data-testid="remove-member"]')!)
    expect(testidsIn(root)).not.toContain('member-row-p-2')

    await submit(root)
    expect(sentGroup().groupMemberships).toEqual([{ person: { id: 'p-1' } }])
  })

  it('treats a picked member as unsaved work (navigation held)', async () => {
    const { root } = await mountView()
    await addMember(root, 'p-1', 'Anna Andersson')

    await navigate('/groups')

    expect(router.url).toBe('/groups/new')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })
})

describe('GroupCreateView — school type vs the school unit (Skolverket open data, soft)', () => {
  const warning = (root: Element) => root.querySelector('[data-testid="school-type-mismatch"]')

  it('warns, without blocking Save, when Skolverket lists other school types for the unit', async () => {
    schoolTypesMock.mockResolvedValue(['GY', 'VUXGY'])
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()

    await fillValid(root)

    expect(orgGetMock).toHaveBeenCalledWith('org-1')
    // Asked by the unit's school unit CODE, which is what Skolverket keys on.
    expect(schoolTypesMock).toHaveBeenCalledWith('SU-1')
    expect(warning(root)!.getAttribute('role')).toBe('status')
    expect(text(warning(root)!)).toContain('inte skolformen GR')
    expect(text(warning(root)!)).toContain('GY, VUXGY')

    // Choosing a listed school type retires it…
    await selectSchoolType(root, 'GY')
    expect(warning(root)).toBeNull()

    // …and a mismatch is still saved as chosen.
    await selectSchoolType(root, 'GR')
    await submit(root)
    expect(sentGroup().schoolType).toBe('GR')
  })

  it('stays silent when Skolverket does not know the unit, or cannot be asked', async () => {
    schoolTypesMock.mockResolvedValue(null)
    const { root } = await mountView()
    await fillValid(root)
    expect(warning(root)).toBeNull()

    schoolTypesMock.mockRejectedValue(new Error('open data offline'))
    orgGetMock.mockResolvedValue(org('org-2', 'Nobel', 'SU-2'))
    await selectOrganisation(root, 'org-2')
    expect(schoolTypesMock).toHaveBeenLastCalledWith('SU-2')
    expect(warning(root)).toBeNull()
  })

  /** What the school type select currently holds. */
  const schoolTypeValue = (root: Element) =>
    (
      harness.fixture.debugElement
        .queryAll(By.directive(SelectField))
        .find((de) => field(root, 'Skolform').contains(de.nativeElement))!
        .componentInstance as SelectField
    ).value()

  it('inherits the only school type of the school unit, and warns once the user changes it', async () => {
    schoolTypesMock.mockResolvedValue(['GY'])
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await setValue(input(root, 'Namn'), 'Klass 7A')
    await selectGroupType(root, 'Klass')

    await selectOrganisation(root, 'org-1')

    expect(schoolTypeValue(root)).toBe('GY')
    expect(text(field(root, 'Skolform'))).toContain('Skolenheten har enligt Skolverket: GY.')
    expect(warning(root)).toBeNull()

    // The user may still choose otherwise: warned, and saved as chosen.
    await selectSchoolType(root, 'GR')
    expect(text(warning(root)!)).toContain('inte skolformen GR')
    await submit(root)
    expect(sentGroup().schoolType).toBe('GR')
  })

  it('keeps a school type the user chose before the school unit, and warns instead', async () => {
    schoolTypesMock.mockResolvedValue(['GY'])
    const { root } = await mountView()

    await selectSchoolType(root, 'GR')
    await selectOrganisation(root, 'org-1')

    expect(schoolTypeValue(root)).toBe('GR')
    expect(warning(root)).not.toBeNull()
  })

  it('guesses nothing: several school types are only named, and an inherited one leaves with its unit', async () => {
    schoolTypesMock.mockResolvedValue(['GY'])
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    expect(schoolTypeValue(root)).toBe('GY')

    // Another unit, with several: the GY inherited from the first is not carried over.
    schoolTypesMock.mockResolvedValue(['GR', 'FTH'])
    orgGetMock.mockResolvedValue(org('org-2', 'Nobel', 'SU-2'))
    await selectOrganisation(root, 'org-2')
    expect(schoolTypeValue(root)).toBe('')
    expect(text(field(root, 'Skolform'))).toContain('Skolenheten har enligt Skolverket: GR, FTH.')

    // A single code this app has no school type for cannot be chosen, so it is not filled in.
    schoolTypesMock.mockResolvedValue(['NYKOD'])
    await selectOrganisation(root, 'org-1')
    expect(schoolTypeValue(root)).toBe('')
  })

  it('keeps a school type the user chose after an inherited one was cleared, even the same one', async () => {
    schoolTypesMock.mockResolvedValue(['GY'])
    const { root } = await mountView()
    await selectOrganisation(root, 'org-1')
    expect(schoolTypeValue(root)).toBe('GY')

    // The unit is cleared (the inherited GY goes with it), and the user picks GY themself.
    await selectOrganisation(root, '')
    expect(schoolTypeValue(root)).toBe('')
    await selectSchoolType(root, 'GY')

    // A unit that gives nothing to inherit must leave that choice alone.
    schoolTypesMock.mockResolvedValue(['GR', 'FTH'])
    orgGetMock.mockResolvedValue(org('org-2', 'Nobel', 'SU-2'))
    await selectOrganisation(root, 'org-2')
    expect(schoolTypeValue(root)).toBe('GY')
  })
})

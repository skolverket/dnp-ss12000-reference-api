import { Component, type Type } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, groups, organisations, skolverketOpenData } from '@/api'
import type { Group, GroupMembership, ListResponse, Organisation } from '@/api'
import { AppDialog, SelectField, useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { dynamicBreadcrumbLabel } from '@/composables'
import { leaveGuard } from '@/leave-guard'
import { settle } from '../../../testing/mountWithI18n'
import { testids as testidsIn } from '../../../testing/testid'
import { GroupEditView } from './group-edit-view'
import { text, userActions } from '../../../testing/helpers'

// The client METHODS are spied (05 §3: `vi.mock('@/api')` is ignored). presentError /
// performWrite stay real — they just push toasts — so the real success + onFieldErrors seam
// runs. `organisations.list` backs the organisation ReferencePicker (it fetches on open).
let getMock: MockInstance<typeof groups.get>
let updateMock: MockInstance<typeof groups.update>
let orgListMock: MockInstance<typeof organisations.list>
// The soft school-type check reads the picked school unit (for its code), then asks Skolverket
// open data for that unit's school types. Open data is DOWN by default, so the form behaves
// exactly as it did before the check existed; a test that wants an answer resolves it.
let orgGetMock: MockInstance<typeof organisations.get>
let schoolTypesMock: MockInstance<typeof skolverketOpenData.schoolTypesOfSchoolUnit>

// ISO-8601 UTC instant, as produced by `Date.prototype.toISOString()`.
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/

// The membership objects are module-level so object IDENTITY can be asserted on the PUT
// payload: UC-GRP-04 must round-trip the roster completely untouched (UC-GRP-03 owns it).
const ANNA: GroupMembership = { person: { id: 'p1', displayName: 'Anna Andersson' } }
const BERTIL: GroupMembership = { person: { id: 'p2', displayName: 'Bertil Berg' } }

/**
 * A loaded group carrying BOTH the memberships this form must not touch and a field our TS
 * model does not know about — the no-data-loss rule must round-trip both untouched.
 */
function loadedGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 'g1',
    displayName: 'Klass 7A',
    groupType: 'Klass',
    schoolType: 'GR',
    organisation: { id: 'org-1', displayName: 'Vasa skola' },
    groupMemberships: [ANNA, BERTIL],
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    serverOnlyField: 'keep-me',
    ...overrides,
  } as Group
}

function org(id: string, displayName: string, schoolUnitCode: string): Organisation {
  return { id, displayName, schoolUnitCode }
}
function orgPage(data: Organisation[]): ListResponse<Organisation> {
  return { data, pageToken: null }
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's <router-view> host).
const routes: Routes = [
  { path: 'groups', component: Stub },
  { path: 'groups/:id/edit', component: GroupEditView, canDeactivate: [leaveGuard] },
  { path: 'groups/:id', component: Stub },
  { path: 'organisations/new', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id = 'g1') {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/groups/${id}/edit`)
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

/** The component instance of control `type` inside the field labelled `label` (VTU findComponent). */
function controlIn<T>(root: Element, label: string, type: Type<T>): T {
  const formField = field(root, label)
  return harness.fixture.debugElement
    .queryAll(By.directive(type))
    .find((de) => formField.contains(de.nativeElement))!.componentInstance as T
}

/** Vue `findComponent(SelectField).vm.$emit('update:modelValue', v)`: fire the output itself. */
async function emitIn(root: Element, label: string, value: string) {
  const formField = field(root, label)
  harness.fixture.debugElement
    .queryAll(By.directive(SelectField))
    .find((de) => formField.contains(de.nativeElement))!
    .triggerEventHandler('valueChange', value)
  await settle(harness.fixture)
}

/** Enum selects: fire the exact output SelectField's model declares. */
const selectGroupType = (root: Element, value: string) => emitIn(root, 'Grupptyp', value)
const selectSchoolType = (root: Element, value: string) => emitIn(root, 'Skolform', value)

/** The single Group object of the Nth `groups.update` call. */
function sentGroup(n = 0): Group {
  const items = updateMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

// Native <dialog> renders IN PLACE (05 §3), so document.body sees it as Vue's teleport did.
function bodyButton(label: string) {
  return [...document.body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

beforeEach(() => {
  getMock = vi.spyOn(groups, 'get').mockResolvedValue(loadedGroup())
  updateMock = vi.spyOn(groups, 'update')
  orgListMock = vi
    .spyOn(organisations, 'list')
    .mockResolvedValue(orgPage([org('org-1', 'Vasa skola', 'SU-1')]))
  orgGetMock = vi.spyOn(organisations, 'get').mockResolvedValue(org('org-1', 'Vasa skola', 'SU-1'))
  schoolTypesMock = vi
    .spyOn(skolverketOpenData, 'schoolTypesOfSchoolUnit')
    .mockRejectedValue(new Error('open data offline'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GroupEditView (UC-GRP-04 edit)', () => {
  it('loads by route param and prefills every field, the picker showing the org NAME not its id', async () => {
    const { root } = await mountAt('g1')

    expect(getMock).toHaveBeenCalledWith('g1')
    expect(input(root, 'Namn').value).toBe('Klass 7A')
    // Enum selects hold the EXACT contract literals.
    expect(controlIn(root, 'Grupptyp', SelectField).value()).toBe('Klass')
    expect(controlIn(root, 'Skolform', SelectField).value()).toBe('GR')

    // The picker is seeded with the loaded reference's displayName (selectedLabel),
    // so a loaded organisation reads as a name, never a UUID.
    const picker = controlIn(root, 'Skolenhet', ReferencePicker)
    expect(picker.value()).toBe('org-1')
    expect(picker.selectedLabel()).toBe('Vasa skola')
    const pickerInput = input(root, 'Skolenhet')
    expect(pickerInput.value).toBe('Vasa skola')
    expect(pickerInput.value).not.toContain('org-1')

    // The id is shown read-only in the metadata section (no Advanced disclosure).
    expect(text(root)).toContain('g1')
    expect(root.querySelector('details')).toBeNull()
  })

  it('shows a skeleton while loading', async () => {
    let resolve!: (g: Group) => void
    getMock.mockReturnValue(new Promise<Group>((r) => (resolve = r)))

    const { root } = await mountAt('g1')

    // Still loading: skeleton present, no form yet.
    expect(root.querySelector('.group-edit__skeleton')).not.toBeNull()
    expect(root.querySelector('form')).toBeNull()

    resolve(loadedGroup())
    await settle(harness.fixture)
    expect(root.querySelector('.group-edit__skeleton')).toBeNull()
    expect(root.querySelector('form')).not.toBeNull()
  })

  it('renders the not-found fallback with a back link on load failure', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Gruppen kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()

    await click(back!)
    expect(router.url).toBe('/groups')
  })

  it('blocks save with an inline error when displayName is cleared; makes no API call', async () => {
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), '')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Namn krävs.')
  })

  it('sets the breadcrumb label to the group displayName', async () => {
    await mountAt('g1')
    expect(dynamicBreadcrumbLabel()()).toBe('Klass 7A')
  })

  // THE CORE: no data loss. The COMPLETE loaded group is spread into the PUT and only the
  // edited fields change. `groupMemberships` in particular must survive byte-for-byte.
  it('PUTs the COMPLETE loaded group: groupMemberships and unknown server fields untouched, id unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentGroup()

    // (a) the id never changes on edit.
    expect(sent.id).toBe('g1')
    // (b) the edited field applied; the untouched ones kept.
    expect(sent.displayName).toBe('Klass 7B')
    expect(sent.groupType).toBe('Klass')
    expect(sent.schoolType).toBe('GR')
    // (c) memberships round-trip UNTOUCHED — same objects, same displayNames. (Vue needed
    // `toRaw` to unwrap its reactive proxy; signals hold the object itself.)
    expect(sent.groupMemberships).toHaveLength(2)
    expect(sent.groupMemberships![0]).toBe(ANNA)
    expect(sent.groupMemberships![1]).toBe(BERTIL)
    expect(sent.groupMemberships![0].person!.displayName).toBe('Anna Andersson')
    // (d) a field our TS model does not even know about survives.
    expect((sent as unknown as Record<string, unknown>)['serverOnlyField']).toBe('keep-me')

    // (e) `meta` per the group rule: loaded `created` preserved, `modified` fresh.
    expect(sent.meta).toBeDefined()
    expect(sent.meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sent.meta!.modified).toMatch(ISO_8601)
    expect(sent.meta!.modified).not.toBe('2024-06-01T09:30:00Z')

    // Success toast + navigation to the detail page.
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
    expect(toasts[0].message).toBe('Gruppen uppdaterades')
    expect(router.url).toBe('/groups/g1')
  })

  it('keeps an EMPTY roster as an empty array (still no data loss)', async () => {
    getMock.mockResolvedValue(loadedGroup({ groupMemberships: [] }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect('groupMemberships' in sentGroup()).toBe(true)
    expect(sentGroup().groupMemberships).toEqual([])
  })

  it('sends the changed groupType as the exact enum literal', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectGroupType(root, 'Undervisning')
    await submit(root)

    expect(sentGroup().groupType).toBe('Undervisning')
  })

  it('changing the organisation through the real picker sends the new bare ObjectReference', async () => {
    orgListMock.mockResolvedValue(
      orgPage([org('org-1', 'Vasa skola', 'SU-1'), org('org-9', 'Nobelgymnasiet', 'SU-9')]),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    // Open the dropdown the way a user does; options load on open (UC-X-01).
    await click(field(root, 'Skolenhet').querySelector('.reference-picker__trigger')!)

    const option = [...field(root, 'Skolenhet').querySelectorAll('.reference-picker__item')].find(
      (o) => text(o).includes('Nobelgymnasiet'),
    )
    expect(option).toBeTruthy()
    await click(option!)

    await submit(root)

    // The write shape is a bare `{ id }` — the loaded reference's displayName is
    // readOnly and is never echoed back on the wire.
    expect(sentGroup().organisation).toEqual({ id: 'org-9' })
  })

  // UC-INF-27: `schoolType` is REQUIRED by group.schema.json (C9). There is no clearing path,
  // so the key is always present with a real enum literal.
  it('offers NO clear affordance for schoolType, so the PUT always carries it', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    expect(
      [...root.querySelectorAll('button')].some((b) => text(b).trim() === 'Rensa skolform'),
    ).toBe(false)

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    const sent = sentGroup()
    expect('schoolType' in sent).toBe(true)
    expect(sent.schoolType).toBe('GR')
  })

  it('blocks Save for a group that loaded WITHOUT a schoolType, until one is chosen', async () => {
    // A legacy group. It opens invalid, which is not a regression: the gateway would answer
    // 400 for such a PUT anyway. Nothing is invented for it (D5).
    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Skolform krävs.')

    // Supplying one unblocks it, and the PUT carries the chosen literal.
    await selectSchoolType(root, 'GY')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentGroup().schoolType).toBe('GY')
  })

  it('changing schoolType sends the new exact enum literal', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await selectSchoolType(root, 'GY')
    await submit(root)

    expect(sentGroup().schoolType).toBe('GY')
  })

  it('renders a 400 message as a form-level error and does not navigate (toast suppressed)', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt()

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(text(root.querySelector('.save-bar__error')!)).toContain('Ogiltig referens.')
    expect(router.url).toBe('/groups/g1/edit')
    expect(useToast().toasts()).toHaveLength(0)
  })
})

describe('GroupEditView — dirty-state guard (REQ-UX-11, useLeaveGuard)', () => {
  it('leaves freely from an unchanged (clean) form', async () => {
    await mountAt()
    await harness.navigateByUrl('/groups')
    await settle(harness.fixture)
    expect(router.url).toBe('/groups')
  })

  it('shows the confirm dialog when leaving an edited form (navigation held)', async () => {
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Klass 7B')

    await navigate('/groups')

    expect(router.url).toBe('/groups/g1/edit')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the SaveBar.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountAt()

    // Baseline: the SaveBar's Save is the screen's single primary.
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await setValue(input(root, 'Namn'), 'Klass 7B')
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
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Klass 7B')

    await navigate('/groups')

    await click(bodyButton('Lämna')!)

    expect(router.url).toBe('/groups')
  })

  it('cancelling the dialog keeps the user on the form', async () => {
    const { root } = await mountAt()
    await setValue(input(root, 'Namn'), 'Klass 7B')

    await navigate('/groups')

    await click(bodyButton('Stanna kvar')!)

    expect(router.url).toBe('/groups/g1/edit')
    expect(harness.fixture.debugElement.query(By.directive(AppDialog))).not.toBeNull()
  })

  it('leaves freely after a successful save (no dialog)', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(router.url).toBe('/groups/g1')
    expect(document.body.textContent).not.toContain('Lämna utan att spara?')
  })
})

// UC-X-04 — stale-edit protection. The comparison matrix lives in useStaleEditGuard.spec.ts;
// this proves the wiring on this view, and — because `Group` is the ONE entity that must SEND
// `meta` — that the check and the payload rule do not interfere.
describe('GroupEditView — stale-edit protection (UC-X-04)', () => {
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  function dialogButton(label: string) {
    const dialog = document.body.querySelector('.app-dialog__content')!
    return [...dialog.querySelectorAll('button')].find((b) => text(b).includes(label))
  }

  it('sends the PUT with no warning when meta.modified is unchanged', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('WARNS before the PUT when meta.modified changed, and sends nothing', async () => {
    getMock.mockResolvedValueOnce(loadedGroup()).mockResolvedValue(loadedGroup({ meta: V2 }))
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // One primary on the screen even with the warning open (REQ-UX-18).
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('"save anyway" still applies the GROUP `meta` rule: loaded `created`, fresh `modified`', async () => {
    // The guard compares two SERVER reads; the client-stamped `modified` in the payload never
    // enters the comparison, so the PUT looks exactly as it does without a stale warning.
    getMock.mockResolvedValueOnce(loadedGroup()).mockResolvedValue(loadedGroup({ meta: V2 }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = updateMock.mock.calls[0][0][0]
    expect(sent.displayName).toBe('Klass 7B')
    // `created` from the record the form LOADED (not the re-fetched copy), and a freshly
    // stamped `modified` — neither is the re-GET's V2 value.
    expect(sent.meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sent.meta!.modified).toMatch(ISO_8601)
    expect(sent.meta!.modified).not.toBe('2024-06-02T11:00:00Z')
    // The roster still round-trips untouched.
    expect(sent.groupMemberships![0]).toBe(ANNA)
  })

  it('"reload" refreshes the form from the server and sends NO PUT', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup())
      .mockResolvedValue(loadedGroup({ displayName: 'Klass 7C', meta: V2 }))
    const { root } = await mountAt('g1')

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await submit(root)

    await click(dialogButton('Läs in serverns version')!)

    expect(updateMock).not.toHaveBeenCalled()
    expect(input(root, 'Namn').value).toBe('Klass 7C')
  })

  it('checks only on save: a load-edit-save cycle costs exactly TWO group GETs', async () => {
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')
    expect(getMock).toHaveBeenCalledTimes(1)

    await setValue(input(root, 'Namn'), 'Klass 7B')
    await selectSchoolType(root, 'GY')
    expect(getMock).toHaveBeenCalledTimes(1)

    await submit(root)
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// UC-INF-31 — a group that CANNOT be saved must say WHY. THE WHOLE FEATURE IS THE
// DISTINCTION, so it is asserted in BOTH directions: present for a record that ARRIVED without
// the field, absent when the user EMPTIES one that was there.
// ---------------------------------------------------------------------------
describe('GroupEditView — UC-INF-31: a group that loaded INCOMPLETE explains itself', () => {
  const NOTICE = '.group-edit__legacy-notice'

  function legacyNotice(root: Element) {
    return root.querySelector(NOTICE)
  }
  function schoolTypeError(root: Element) {
    return field(root, 'Skolform').querySelector('.form-field__error')
  }

  it('states that the RECORD arrived without a schoolType, and why the field is needed', async () => {
    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    const { root } = await mountAt()

    const notice = legacyNotice(root)
    expect(notice).not.toBeNull()
    // A status, not an error: the user has done nothing wrong (REQ-UX-17).
    expect(notice!.getAttribute('role')).toBe('status')

    const noticeText = text(notice!)
    // (a) the gap came with the RECORD, not from an edit the user made...
    expect(noticeText).toContain('saknade skolform när den lästes in')
    // (b) ...WHY the field is required — DNP provisioning, not "the API rejects it" (D5)...
    expect(noticeText).toContain('DNP-provisionering till Skolverket')
    // (c) ...and that the record must be completed before it can be saved.
    expect(noticeText).toContain('innan gruppen kan sparas')

    // DISTINGUISHABLE from the ordinary required error, which has not even armed yet on a
    // freshly loaded form — so on load this notice is the ONLY thing on screen.
    expect(schoolTypeError(root)).toBeNull()
  })

  // THE OTHER DIRECTION. Same empty field, same blocked Save — but the emptiness is the
  // user's own doing, so there is nothing to explain and no notice.
  it('does NOT appear when the user CLEARS a schoolType that WAS present', async () => {
    const { root } = await mountAt()
    expect(legacyNotice(root)).toBeNull()

    await selectSchoolType(root, '')

    // The ordinary required error arms...
    expect(text(schoolTypeError(root)!)).toContain('Skolform krävs.')
    // ...and the record-level claim stays absent: this record was NOT stored incomplete.
    // (Matched on the notice's own sentence, not on "DNP" — the FIELD HELPER names the
    // provisioning requirement too, and always has to.)
    expect(legacyNotice(root)).toBeNull()
    expect(text(root)).not.toContain('saknade skolform när den lästes in')
  })

  // It describes the LOADED RECORD, not the current input, so supplying a value does not
  // make the record's history untrue — and clearing it again must not turn the notice into
  // a comment on what the user just did.
  it('PERSISTS after the user supplies a schoolType and clears it again', async () => {
    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    const { root } = await mountAt()
    expect(legacyNotice(root)).not.toBeNull()

    await selectSchoolType(root, 'GY')
    expect(legacyNotice(root)).not.toBeNull()

    await selectSchoolType(root, '')
    expect(legacyNotice(root)).not.toBeNull()
  })

  // The notice EXPLAINS the block; it does not lift it. Asserted on the WIRE (C3).
  it('explains the block without weakening it: no PUT until the field is completed', async () => {
    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt()

    await submit(root)

    expect(updateMock).not.toHaveBeenCalled()
    expect(legacyNotice(root)).not.toBeNull()
    expect(text(schoolTypeError(root)!)).toContain('Skolform krävs.')

    await selectSchoolType(root, 'GY')
    await submit(root)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentGroup()
    expect('schoolType' in sent).toBe(true)
    expect(sent.schoolType).toBe('GY')
    // Nothing else moved to get there — no value was invented for the user (D5).
    expect(sent.id).toBe('g1')
    expect(sent.displayName).toBe('Klass 7A')
  })

  // REQ-UX-18 / REQ-UX-15: the notice adds no control at all.
  it('adds no button of its own, so the screen still has exactly ONE primary', async () => {
    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    const { root } = await mountAt()

    expect(legacyNotice(root)!.querySelectorAll('button')).toHaveLength(0)
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Spara')
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2a). Guards the two near-duplicate forms against
// DRIFTING apart, and covers the one id only this screen has (`incomplete-record-notice`).
// ---------------------------------------------------------------------------

describe('GroupEditView data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names the form, every field and both actions — matching the create form', async () => {
    const { root } = await mountAt('g1')

    expect(testidsIn(root)).toEqual([
      'group-form',
      'display-name',
      'group-type',
      'school-unit',
      'school-type',
      // Read-only here, but the SAME id as the create form's editable override.
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="record-id"]')!).trim()).toBe('g1')
  })

  it('lands each id on the CONTROL the test drives, not on a FormField wrapper', async () => {
    const { root } = await mountAt()

    expect(root.querySelector('[data-testid="display-name"]')!.tagName).toBe('INPUT')
    for (const id of ['group-type', 'school-type', 'school-unit']) {
      expect(root.querySelector(`[data-testid="${id}"]`)!.getAttribute('role')).toBe('combobox')
    }
    expect(root.querySelector('[data-testid="group-form"]')!.tagName).toBe('FORM')
    expect(root.querySelector('[data-testid="record-id"]')!.tagName).toBe('DD')
  })

  it('materialises the field error ids when the errors actually render', async () => {
    const { root } = await mountAt()

    expect(testidsIn(root)).not.toContain('display-name-error')

    await setValue(root.querySelector('[data-testid="display-name"]')!, '')
    await selectSchoolType(root, '')
    await submit(root)

    expect(testidsIn(root)).toEqual([
      'group-form',
      'display-name',
      'display-name-error',
      'group-type',
      'school-unit',
      'school-type',
      'school-type-error',
      'record-id',
      'cancel',
      'save',
    ])
    expect(text(root.querySelector('[data-testid="display-name-error"]')!)).toContain('Namn krävs.')
  })

  // UC-INF-31. `incomplete-record-notice` has to be distinguishable from the field's own
  // required error, which is the entire reason that element exists.
  it('exposes incomplete-record-notice only for a record that loaded without a school type', async () => {
    const { root: ordinary } = await mountAt()
    expect(testidsIn(ordinary)).not.toContain('incomplete-record-notice')
    // VTU `ordinary.unmount()`: tear the first mount down before mounting the second.
    TestBed.resetTestingModule()

    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    const { root } = await mountAt()

    // First in the form: it is the premise the school-type error below is a symptom of.
    expect(testidsIn(root)[1]).toBe('incomplete-record-notice')
    expect(
      root.querySelector('[data-testid="incomplete-record-notice"]')!.getAttribute('role'),
    ).toBe('status')
    // …and it is a DIFFERENT element from the required error.
    await submit(root)
    expect(text(root.querySelector('[data-testid="school-type-error"]')!)).toContain(
      'Skolform krävs.',
    )
  })

  it('exposes form-error for a server 400', async () => {
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt()

    expect(root.querySelector('[data-testid="form-error"]')).toBeNull()

    await setValue(root.querySelector('[data-testid="display-name"]')!, 'Klass 7B')
    await submit(root)

    expect(text(root.querySelector('[data-testid="form-error"]')!)).toContain('Ogiltig referens.')
  })

  it('renders no phase-2a ids on the not-found fallback (no form, no SaveBar)', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(testidsIn(root)).toEqual([])
  })

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (a fallthrough
  // attribute dropped). The Angular equivalent is an id a control's host never received, so
  // besides the (vacuous here) Vue warning, nothing is logged and every field id sits on its
  // control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    getMock.mockResolvedValue(loadedGroup({ schoolType: undefined }))
    const { root } = await mountAt()
    await submit(root)

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
    for (const selector of [
      'input[data-testid="display-name"]',
      'button[data-testid="group-type"]',
      'button[data-testid="school-type"]',
      'input[data-testid="school-unit"]',
    ]) {
      expect(root.querySelector(selector)).not.toBeNull()
    }
  })
})

describe('GroupEditView — school type vs the school unit (Skolverket open data, soft)', () => {
  it('warns at load, without blocking Save, when the stored school type is not one the unit has', async () => {
    schoolTypesMock.mockResolvedValue(['GY'])
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    expect(orgGetMock).toHaveBeenCalledWith('org-1')
    expect(schoolTypesMock).toHaveBeenCalledWith('SU-1')
    const warning = root.querySelector('[data-testid="school-type-mismatch"]')!
    expect(warning.getAttribute('role')).toBe('status')
    expect(text(warning)).toContain('inte skolformen GR')

    await submit(root)
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('says nothing when the stored school type is one the unit has', async () => {
    schoolTypesMock.mockResolvedValue(['GR', 'FKLASS'])
    const { root } = await mountAt('g1')

    expect(root.querySelector('[data-testid="school-type-mismatch"]')).toBeNull()
  })
})

import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, groups, log, organisations, persons } from '@/api'
import type { Group, GroupMembership, ListResponse, LogEntry, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit'
import { dynamicBreadcrumbLabel } from '@/composables'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { GroupDetailView } from './group-detail-view'
import { text, userActions } from '../../../testing/helpers'

// `persons.list` backs the member ReferencePicker (it fetches on open);
// `persons.lookup` is the UC-GRP-06 roster batch (one call after the group loads);
// `organisations.lookup` is the UC-INF-48 batch that NAMES the organisation chip;
// `log.list` is the UC-MON-04 Related-logs panel's single bounded `/log` scan.
// Spied per method (05 §3: `vi.mock('@/api')` is ignored), so no test reaches the network.
let getMock: MockInstance<typeof groups.get>
let updateMock: MockInstance<typeof groups.update>
let removeMock: MockInstance<typeof groups.remove>
let personListMock: MockInstance<typeof persons.list>
let personLookupMock: MockInstance<typeof persons.lookup>
/** UC-INF-48: the ONE batch that names the organisation chip. */
let organisationLookupMock: MockInstance<typeof organisations.lookup>
let logListMock: MockInstance<typeof log.list>

// ISO-8601 UTC instant, as produced by `Date.prototype.toISOString()`.
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/

function group(overrides: Partial<Group> & { id: string }): Group {
  return {
    displayName: 'Klass 7A',
    groupType: 'Klass',
    organisation: { id: 'org-1', displayName: 'Vasa skola' },
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    ...overrides,
  }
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
function personPage(data: Person[]): ListResponse<Person> {
  return { data, pageToken: null }
}

/** What ONE `POST /organisations/lookup` answers (UC-INF-48) — unpaged, like the roster's. */
function organisationPage(data: Organisation[]): ListResponse<Organisation> {
  return { data, pageToken: null }
}
function organisation(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}

/** One `/log` page, as the client exposes it (`{data, pageToken}`). */
function logPage(logs: LogEntry[], pageToken: string | null = null): ListResponse<LogEntry> {
  return { data: logs, pageToken }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'groups', component: Stub },
  { path: 'groups/:id/edit', component: Stub },
  { path: 'groups/:id', component: GroupDetailView },
  { path: 'organisations/:id', component: Stub },
  { path: 'persons/new', component: Stub },
  { path: 'persons/:id', component: Stub },
  // The Related-logs panel's "view all in Monitoring" link target.
  { path: 'monitoring', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/groups/${id}`)
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

/** Vue's `router.push` to another detail page: the component is reused, the id changes. */
async function goTo(url: string) {
  await harness.navigateByUrl(url)
  await settle(harness.fixture)
}

const { click, setValue } = userActions(() => harness.fixture)

function button(root: Element, label: string) {
  const found = [...root.querySelectorAll('button')].find((b) => text(b).trim() === label)
  if (!found) throw new Error(`Button not found: ${label}`)
  return found
}
function hasButton(root: Element, label: string) {
  return [...root.querySelectorAll('button')].some((b) => text(b).trim() === label)
}
/** Per-row remove buttons, identified by their aria-label (icon-only). */
function removeButtons(root: Element) {
  return [...root.querySelectorAll('button')].filter((b) =>
    (b.getAttribute('aria-label') ?? '').startsWith('Ta bort '),
  )
}
/** The member rows currently rendered (read-only links or edit-mode names). */
function memberRows(root: Element) {
  return [...root.querySelectorAll('.group-detail__member')]
}
function hrefs(root: Element) {
  return [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))
}

async function openMemberEdit(root: Element) {
  await click(button(root, 'Hantera medlemmar'))
}

/** Open the picker and click the option whose label contains `label`. */
async function pickPerson(root: Element, label: string) {
  await click(root.querySelector('.reference-picker__trigger')!)
  const option = [...root.querySelectorAll('.reference-picker__item')].find((o) =>
    text(o).includes(label),
  )
  if (!option) throw new Error(`Picker option not found: ${label}`)
  await click(option)
}

/** The single Group object of the Nth `groups.update` call. */
function sentGroup(n = 0): Group {
  const items = updateMock.mock.calls[n][0]
  expect(items).toHaveLength(1)
  return items[0]
}

// Native <dialog> renders IN PLACE (05 §3); document.body is what Vue's teleport reached.
const body = document.body

beforeEach(() => {
  getMock = vi.spyOn(groups, 'get')
  updateMock = vi.spyOn(groups, 'update')
  removeMock = vi.spyOn(groups, 'remove')
  personListMock = vi.spyOn(persons, 'list').mockResolvedValue(personPage([]))
  // Default roster lookup: resolves with nothing, so the tests that do not care
  // about UC-GRP-06 exercise the degraded path (embedded name / id fallback).
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(personPage([]))
  // Default organisation lookup (UC-INF-48): resolves with nothing (embedded name, else id).
  organisationLookupMock = vi.spyOn(organisations, 'lookup').mockResolvedValue(organisationPage([]))
  // Default: the Related-logs panel finds an empty log and says so.
  logListMock = vi.spyOn(log, 'list').mockResolvedValue(logPage([]))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GroupDetailView (UC-GRP-01 detail)', () => {
  it('fetches by route param and renders identity: displayName, groupType label and schoolType', async () => {
    getMock.mockResolvedValue(
      group({
        id: 'g1',
        displayName: 'Matematik NA22',
        groupType: 'Undervisning',
        schoolType: 'GY',
      }),
    )
    const { root } = await mountAt('g1')

    expect(getMock).toHaveBeenCalledWith('g1')
    expect(text(root.querySelector('h1')!).trim()).toBe('Matematik NA22')
    // groupType shows the localised label; schoolType is an exact literal passthrough.
    expect(text(root)).toContain('Undervisning')
    expect(text(root)).toContain('GY')
  })

  // --- UC-INF-57: the groupType the catalogs do NOT list (defence in depth: the write
  // schema has an enum, but a validated WRITE says nothing about a READ). ---
  const UNKNOWN_GROUP_TYPE = 'Studiegrupp' as Group['groupType']

  // Asserted separately so a catalog edit that adds the key fails HERE, naming the reason.
  it('is asserting over a groupType the catalogs really do not list', async () => {
    const svSE = (await import('@/i18n/locales/sv-SE')).default
    const en = (await import('@/i18n/locales/en')).default
    expect(hasCatalogKey(svSE, `groups.groupType.${UNKNOWN_GROUP_TYPE}`)).toBe(false)
    expect(hasCatalogKey(en, `groups.groupType.${UNKNOWN_GROUP_TYPE}`)).toBe(false)
  })

  it('renders an UNKNOWN groupType as the raw wire value in the subtitle, never the key path', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', displayName: 'Matematik NA22', groupType: UNKNOWN_GROUP_TYPE }),
    )
    const { root } = await mountAt('g1')

    // PRECONDITION: the <h1> is the displayName and the label is the SUBTITLE beneath it.
    expect(text(root.querySelector('h1')!).trim()).toBe('Matematik NA22')
    // What the record actually holds, reported honestly (precedent C7 / UC-ACT-03).
    expect(text(root.querySelector('.group-detail__subtitle')!)).toContain('Studiegrupp')
    // And the key path reaches NO part of the page.
    expect(root.innerHTML).not.toContain('groups.groupType')
  })

  it('lists memberships as person links (displayName when present, id fallback) with the count in the heading', async () => {
    getMock.mockResolvedValue(
      group({
        id: 'g1',
        groupMemberships: [
          { person: { id: 'p1', displayName: 'Anna Andersson' } },
          { person: { id: 'p2' } },
        ],
      }),
    )
    const { root } = await mountAt('g1')

    // Count in the heading.
    expect(text(root)).toContain('Medlemmar (2)')
    // Each membership links to its person detail; name-or-id label.
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/persons/p2')
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('p2')
  })

  it('shows the "Inga medlemmar" empty text when the group has no members', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', groupMemberships: [] }))
    const { root } = await mountAt('g1')

    expect(text(root)).toContain('Medlemmar (0)')
    expect(text(root)).toContain('Inga medlemmar')
  })

  it('renders the organisation chip linking to the organisation detail (displayName when present)', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', organisation: { id: 'org-9', displayName: 'Nobel' } }),
    )
    const { root } = await mountAt('g1')

    expect(hrefs(root)).toContain('/organisations/org-9')
    expect(text(root)).toContain('Nobel')
  })

  it('falls back to the organisation id when the reference carries no displayName', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-bare' } }))
    const { root } = await mountAt('g1')

    const orgLink = [...root.querySelectorAll('a')].find(
      (a) => a.getAttribute('href') === '/organisations/org-bare',
    )
    expect(orgLink).toBeTruthy()
    expect(text(orgLink!).trim()).toBe('org-bare')
  })
})

// ---------------------------------------------------------------------------
// UC-INF-48 — the organisation chip is NAMED by a batch lookup: that the lookup is issued
// at all, the ORDER the label resolves in, and the O(1) call budget.
// ---------------------------------------------------------------------------
describe('GroupDetailView — organisation name resolution (UC-INF-48)', () => {
  /** The chip: the one link into /organisations on this page. */
  function orgLink(root: Element) {
    const link = [...root.querySelectorAll('a')].find((a) =>
      (a.getAttribute('href') ?? '').startsWith('/organisations/'),
    )
    if (!link) throw new Error('organisation chip not found')
    return link
  }

  it('names a reference that carries NO displayName from ONE /organisations/lookup', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-3' } }))
    organisationLookupMock.mockResolvedValue(
      organisationPage([organisation('org-3', 'Lindgrenskolan')]),
    )
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('Lindgrenskolan')
    // The id is still the link target, so the chip works whatever the lookup answered.
    expect(orgLink(root).getAttribute('href')).toBe('/organisations/org-3')
    // ONE call, carrying the id — the documented body and nothing else (REQ-API-00).
    expect(organisationLookupMock).toHaveBeenCalledTimes(1)
    expect(organisationLookupMock).toHaveBeenCalledWith({ ids: ['org-3'] })
  })

  it('prefers the LOOKUP result over the displayName the server embedded', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', organisation: { id: 'org-3', displayName: 'Gammalt namn' } }),
    )
    organisationLookupMock.mockResolvedValue(organisationPage([organisation('org-3', 'Nytt namn')]))
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('Nytt namn')
    expect(text(root)).not.toContain('Gammalt namn')
  })

  it('keeps the embedded displayName when the lookup omits the id (step 2)', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', organisation: { id: 'org-gone', displayName: 'Vasa skola' } }),
    )
    organisationLookupMock.mockResolvedValue(organisationPage([]))
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('Vasa skola')
  })

  it('falls back to the raw id when the lookup FAILS, quietly — no toast, page intact', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-bare' } }))
    organisationLookupMock.mockRejectedValue(
      new ApiError(500, { code: 'X', message: 'Serverfel.' }),
    )
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('org-bare')
    expect(useToast().toasts()).toHaveLength(0)
    // The record is still the page.
    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7A')
  })

  it('costs THREE calls for the whole page whatever the roster size (REQ-API-01/03)', async () => {
    getMock.mockResolvedValue(
      group({
        id: 'g1',
        organisation: { id: 'org-3' },
        groupMemberships: [
          { person: { id: 'p1' } },
          { person: { id: 'p2' } },
          { person: { id: 'p3' } },
        ],
      }),
    )
    organisationLookupMock.mockResolvedValue(
      organisationPage([organisation('org-3', 'Lindgrenskolan')]),
    )
    const { root } = await mountAt('g1')

    expect(text(root)).toContain('Lindgrenskolan')
    // The GET, ONE roster batch, ONE organisation batch.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(organisationLookupMock).toHaveBeenCalledTimes(1)
  })

  it('asks nothing when there is no organisation name to resolve twice over', async () => {
    // Navigating to another group in the SAME organisation re-renders the chip from the
    // cache and issues no second lookup (an id-keyed, append-only cache).
    getMock
      .mockResolvedValueOnce(group({ id: 'g1', organisation: { id: 'org-3' } }))
      .mockResolvedValueOnce(
        group({ id: 'g2', displayName: 'Klass 8B', organisation: { id: 'org-3' } }),
      )
    organisationLookupMock.mockResolvedValue(
      organisationPage([organisation('org-3', 'Lindgrenskolan')]),
    )
    const { root } = await mountAt('g1')

    await goTo('/groups/g2')

    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 8B')
    expect(text(root)).toContain('Lindgrenskolan')
    expect(organisationLookupMock).toHaveBeenCalledTimes(1)
  })

  // D27: the chip's two degraded states are kept SEPARATE — a failed call knows nothing
  // about any individual id, an answered-but-omitted id is a record that is gone.
  it('marks the chip when the lookup answered but OMITTED the id (the record is gone)', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-gone' } }))
    organisationLookupMock.mockResolvedValue(organisationPage([]))
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('org-gone')
    expect(text(root)).toContain('Skolenheten hittades inte')
    // The marker is BESIDE the link, not inside it: the link's name stays the id.
    expect(text(orgLink(root))).not.toContain('hittades inte')
    // A lookup that ANSWERED did not fail, so the page-level notice must stay away.
    expect(text(root)).not.toContain('Skolenhetens namn kunde inte hämtas')
  })

  it('explains a FAILED lookup with a quiet notice, and marks no reference as gone', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-bare' } }))
    organisationLookupMock.mockRejectedValue(
      new ApiError(500, { code: 'X', message: 'Serverfel.' }),
    )
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('org-bare')
    expect(text(root)).toContain('Skolenhetens namn kunde inte hämtas')
    expect(text(root)).not.toContain('Skolenheten hittades inte')
    // Still enrichment: no toast, and the record is still the page (REQ-UX-06).
    expect(useToast().toasts()).toHaveLength(0)
    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7A')
  })

  it('says nothing at all when the lookup resolves the name', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', organisation: { id: 'org-3' } }))
    organisationLookupMock.mockResolvedValue(
      organisationPage([organisation('org-3', 'Lindgrenskolan')]),
    )
    const { root } = await mountAt('g1')

    expect(text(orgLink(root)).trim()).toBe('Lindgrenskolan')
    expect(text(root)).not.toContain('Skolenheten hittades inte')
    expect(text(root)).not.toContain('Skolenhetens namn kunde inte hämtas')
  })

  it('renders the not-found fallback with a back link on fetch failure and navigates back to the list', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Gruppen kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()
    await click(back!)
    expect(router.url).toBe('/groups')
  })

  it('sets the breadcrumb label to the group displayName', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', displayName: 'Klass 7A' }))
    await mountAt('g1')
    expect(dynamicBreadcrumbLabel()()).toBe('Klass 7A')
  })

  it('renders Redigera as the ONE primary action, routing to the edit page (UC-GRP-04)', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    const { root } = await mountAt('g1')

    // Exactly one primary button on the screen (REQ-UX-18).
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')

    await click(primaries[0])
    expect(router.url).toBe('/groups/g1/edit')
  })

  // REQ-UX-18: exactly ONE filled button visible AT A TIME — dynamically, not just by default.
  it('keeps exactly one primary button as the memberships editor opens and closes', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    const { root } = await mountAt('g1')

    const primaries = () => root.querySelectorAll('.app-button--primary')
    const headerEdit = () => button(root, 'Redigera')

    expect(primaries()).toHaveLength(1)
    expect(text(primaries()[0]).trim()).toBe('Redigera')

    await openMemberEdit(root)

    // Editor open: the section Save is the one primary; Redigera is now quiet.
    expect(primaries()).toHaveLength(1)
    expect(text(primaries()[0]).trim()).toBe('Spara medlemmar')
    expect(headerEdit().classList).not.toContain('app-button--primary')
    expect(headerEdit().classList).toContain('app-button--secondary')

    // Closing the editor restores Redigera as the page's primary.
    await click(button(root, 'Avbryt'))
    expect(primaries()).toHaveLength(1)
    expect(text(primaries()[0]).trim()).toBe('Redigera')
  })
})

describe('GroupDetailView — delete (UC-GRP-05, typed confirmation)', () => {
  const DISPLAY_NAME = 'Klass 7A'
  const DETAIL = () => group({ id: 'g1', displayName: DISPLAY_NAME })

  // The header's quiet delete button (exact label; distinct from the dialog's danger confirm
  // and from the icon-only member remove buttons whose text is empty).
  function headerDelete(root: Element) {
    return [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Ta bort')
  }
  /** The dialog's danger confirm. */
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Ta bort'),
    )
  }
  const dialogInput = () => body.querySelector<HTMLInputElement>('dialog input')!

  it('renders a quiet (non-primary) "Ta bort" that opens the dialog with the dangling-activities warning', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('g1')

    const del = headerDelete(root)
    expect(del).toBeTruthy()
    // Not primary-styled — the destructive emphasis lives inside the dialog.
    expect(del!.classList).not.toContain('app-button--primary')
    expect(del!.classList).toContain('app-button--secondary')

    await click(del!)

    expect(document.body.textContent).toContain('Ta bort gruppen?')
    // Warns that the delete propagates AND that activities may dangle.
    expect(document.body.textContent).toContain('DeletedEntities')
    expect(document.body.textContent).toContain('prenumeranter')
    expect(document.body.textContent).toContain('Aktiviteter')
    expect(document.body.textContent).toContain('hängande referenser')
  })

  it('keeps the confirm disabled until the exact displayName is typed', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('g1')

    await click(headerDelete(root)!)

    const confirm = () => dangerConfirm()!

    // Initially disabled (empty input).
    expect(confirm().disabled).toBe(true)
    // Wrong text keeps it disabled (case-sensitive).
    await setValue(dialogInput(), 'klass 7a')
    expect(confirm().disabled).toBe(true)
    // Exact (case-sensitive) match enables it.
    await setValue(dialogInput(), DISPLAY_NAME)
    expect(confirm().disabled).toBe(false)
  })

  it('confirms → remove([{id}]) with an ObjectReference only, then navigates to the list', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await click(headerDelete(root)!)
    await setValue(dialogInput(), DISPLAY_NAME)
    await click(dangerConfirm()!)

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'g1' }])
    // ObjectReference only — no other fields.
    expect(Object.keys(removeMock.mock.calls[0][0][0])).toEqual(['id'])
    expect(router.url).toBe('/groups')
    // Success toast via performWrite.
    const toasts = useToast().toasts()
    expect(toasts.some((toast) => toast.variant === 'success')).toBe(true)
    expect(toasts.some((toast) => toast.message === 'Gruppen togs bort')).toBe(true)
  })

  it('surfaces a failure, keeps the dialog open with the typed text, and does not navigate', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('g1')

    await click(headerDelete(root)!)
    await setValue(dialogInput(), DISPLAY_NAME)
    await click(dangerConfirm()!)

    // Error surfaced via performWrite/presentError toast.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    // Dialog still open, typed text preserved so the user can retry.
    expect(document.body.textContent).toContain('Ta bort gruppen?')
    expect(dialogInput().value).toBe(DISPLAY_NAME)
    // No navigation on failure (and no optimistic removal).
    expect(router.url).toBe('/groups/g1')
  })

  it('cancel makes no API call; reopening starts with an empty input', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('g1')

    await click(headerDelete(root)!)
    await setValue(dialogInput(), DISPLAY_NAME)
    await click(
      [...body.querySelectorAll('dialog button')].find((b) => text(b).trim() === 'Avbryt')!,
    )

    expect(removeMock).not.toHaveBeenCalled()

    // Reopen: input is empty again (nothing destructive persisted).
    await click(headerDelete(root)!)
    expect(dialogInput().value).toBe('')
  })

  it('still has exactly one primary button (Redigera) with the delete affordance present', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('g1')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
    expect(headerDelete(root)).toBeTruthy()
    // The memberships toggle stays quiet too (UC-GRP-03 is not a primary action).
    expect(button(root, 'Hantera medlemmar').classList).toContain('app-button--secondary')
  })
})

describe('GroupDetailView — UC-GRP-03 manage memberships', () => {
  // The loaded membership objects are shared via `loaded`, so object IDENTITY can be
  // asserted on the PUT payload (the preservation rule).
  const anna: GroupMembership = { person: { id: 'p1', displayName: 'Anna Andersson' } }
  const bertil: GroupMembership = { person: { id: 'p2', displayName: 'Bertil Berg' } }

  /** A loaded group carrying an extra field our TS model does not know about. */
  function loadedGroup(memberships: GroupMembership[]): Group {
    return {
      ...group({
        id: 'g1',
        displayName: 'Klass 7A',
        groupType: 'Klass',
        schoolType: 'GR',
        organisation: { id: 'org-1', displayName: 'Vasa skola' },
        groupMemberships: memberships,
      }),
      serverOnlyField: 'keep-me',
    } as Group
  }

  it('toggles the section into edit mode: remove buttons and the person picker appear', async () => {
    getMock.mockResolvedValue(loadedGroup([anna, bertil]))
    const { root } = await mountAt('g1')

    // Read-only: no remove buttons, no picker.
    expect(removeButtons(root)).toHaveLength(0)
    expect(root.querySelector('.reference-picker__anchor')).toBeNull()

    await openMemberEdit(root)

    expect(removeButtons(root)).toHaveLength(2)
    expect(root.querySelector('.reference-picker__anchor')).not.toBeNull()
    expect(hasButton(root, 'Spara medlemmar')).toBe(true)
    expect(hasButton(root, 'Avbryt')).toBe(true)
    // The toggle itself is gone while editing.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(false)
  })

  it('Avbryt discards a pending add AND a pending remove, restoring the original roster', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    getMock.mockResolvedValue(loadedGroup([anna, bertil]))
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await click(removeButtons(root)[0]) // drop Anna
    await pickPerson(root, 'Cecilia Ceder') // add Cecilia
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Medlemmar (2)')

    await click(button(root, 'Avbryt'))

    expect(updateMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Medlemmar (2)')
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Bertil Berg')
    expect(text(root)).not.toContain('Cecilia Ceder')
    // Back to read-only.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(removeButtons(root)).toHaveLength(0)
  })

  it('adds a person through the real picker and saves with a single groups.update call', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    getMock.mockResolvedValue(loadedGroup([anna]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    // Nothing is fetched before the picker is opened.
    expect(personListMock).not.toHaveBeenCalled()

    await pickPerson(root, 'Cecilia Ceder')
    expect(memberRows(root)).toHaveLength(2)

    await click(button(root, 'Spara medlemmar'))

    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  // Soft member check, through the REAL picker: its person option carries the school types of
  // the NON-cancelled enrolments, and a picked person with none in the group's (GR) is named.
  it('warns, without blocking the save, about a picked person not enrolled in the school type', async () => {
    const cecilia: Person = {
      ...person('p3', 'Cecilia', 'Ceder'),
      enrolments: [
        { enroledAt: { id: 'org-1' }, schoolType: 'GR', cancelled: true },
        { enroledAt: { id: 'org-1' }, schoolType: 'GY' },
      ],
    }
    const david: Person = {
      ...person('p4', 'David', 'Dahl'),
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }],
    }
    personListMock.mockResolvedValue(personPage([cecilia, david]))
    getMock.mockResolvedValue(loadedGroup([anna]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder') // only a CANCELLED enrolment in GR
    await pickPerson(root, 'David Dahl') // enrolled in GR

    const warning = root.querySelector('[data-testid="members-not-enrolled"]')!
    expect(warning.getAttribute('role')).toBe('status')
    expect(text(warning)).toContain('skolformen GR')
    // Only Cecilia: David is enrolled, and Anna was a member before this edit.
    expect(text(warning)).toContain('i den: Cecilia Ceder.')

    await click(button(root, 'Spara medlemmar'))

    expect(sentGroup().groupMemberships).toHaveLength(3)
    expect(root.querySelector('[data-testid="members-not-enrolled"]')).toBeNull()
  })

  // THE CORE: the complete loaded group round-trips untouched, only `groupMemberships`
  // changes, and `meta` is sent for conformance (UC-GRP-02 quirk).
  it('PUTs the complete loaded group with only groupMemberships replaced (+ the inert conformance meta)', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    const loaded = loadedGroup([anna, bertil])
    getMock.mockResolvedValue(loaded)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(button(root, 'Spara medlemmar'))

    const sent = sentGroup()
    // (a) every loaded field round-trips untouched — including one our model does not model.
    expect(sent.id).toBe('g1')
    expect(sent.displayName).toBe('Klass 7A')
    expect(sent.groupType).toBe('Klass')
    expect(sent.schoolType).toBe('GR')
    expect(sent.organisation).toEqual({ id: 'org-1', displayName: 'Vasa skola' })
    expect((sent as unknown as Record<string, unknown>).serverOnlyField).toBe('keep-me')

    // (b) kept members are the ORIGINAL objects, never rebuilt clones; the new one is a
    // bare reference. (Vue needed `toRaw` to unwrap its reactive proxy; signals hold the
    // objects themselves.)
    expect(sent.groupMemberships).toHaveLength(3)
    expect(sent.groupMemberships![0]).toBe(anna)
    expect(sent.groupMemberships![1]).toBe(bertil)
    expect(sent.groupMemberships![0].person!.displayName).toBe('Anna Andersson')
    expect(sent.groupMemberships![2]).toEqual({ person: { id: 'p3' } })

    // (c) `meta`: `created` from the loaded group, `modified` is now.
    expect(sent.meta).toBeDefined()
    expect(sent.meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sent.meta!.modified).toMatch(ISO_8601)
    expect(sent.meta!.modified).not.toBe('2024-06-01T09:30:00Z')
  })

  it('removes a member: the removed entry is absent from the payload, the kept one preserved', async () => {
    const loaded = loadedGroup([anna, bertil])
    getMock.mockResolvedValue(loaded)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await click(removeButtons(root)[0]) // drop Anna
    await click(button(root, 'Spara medlemmar'))

    expect(sentGroup().groupMemberships).toEqual([bertil])
    expect(sentGroup().groupMemberships![0]).toBe(bertil)
  })

  // CHOICE: an emptied roster is sent as an explicit `[]`, never by omitting the key.
  it('sends an EMPTY ARRAY (not an omitted key) when every member is removed', async () => {
    getMock.mockResolvedValue(loadedGroup([anna, bertil]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await click(removeButtons(root)[0])
    await click(removeButtons(root)[0])
    await click(button(root, 'Spara medlemmar'))

    const sent = sentGroup()
    expect('groupMemberships' in sent).toBe(true)
    expect(sent.groupMemberships).toEqual([])
  })

  it('adding someone who is already a member is a no-op with an inline notice', async () => {
    personListMock.mockResolvedValue(personPage([person('p1', 'Anna', 'Andersson')]))
    getMock.mockResolvedValue(loadedGroup([anna]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Anna Andersson')

    expect(text(root)).toContain('Personen är redan medlem')
    expect(memberRows(root)).toHaveLength(1)

    await click(button(root, 'Spara medlemmar'))

    expect(sentGroup().groupMemberships).toEqual([anna])
  })

  it('a failed save shows the error toast and keeps edit mode open with the pending changes', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    getMock.mockResolvedValue(loadedGroup([anna]))
    updateMock.mockRejectedValue(new ApiError(400, { code: 'REF', message: 'Ogiltig referens.' }))
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(button(root, 'Spara medlemmar'))

    // The standard error toast fired (UC-X-05) — no inline form-error seam here.
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('error')
    expect(toasts[0].message).toBe('Ogiltig referens.')

    // Edit mode stays open with the pending roster intact so the user can retry.
    expect(hasButton(root, 'Spara medlemmar')).toBe(true)
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Cecilia Ceder')

    // Nothing was committed: cancelling restores the loaded roster.
    await click(button(root, 'Avbryt'))
    expect(memberRows(root)).toHaveLength(1)
    expect(text(root)).not.toContain('Cecilia Ceder')
  })

  it('a successful save updates local state (no refetch) and returns to read-only', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    // FIXTURE (UC-INF-21): calls 1-2 are the load and the pre-save check; call 3 is the
    // confirming read, answering with what a real gateway would then hold.
    const stored: Group = {
      ...loadedGroup([anna, { person: { id: 'p3' } }]),
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' },
    }
    getMock
      .mockResolvedValueOnce(loadedGroup([anna]))
      .mockResolvedValueOnce(loadedGroup([anna]))
      .mockResolvedValue(stored)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(button(root, 'Spara medlemmar'))

    // Success toast + back to the read-only list, now with the new member.
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
    expect(toasts[0].message).toBe('Medlemmarna uppdaterades')

    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(removeButtons(root)).toHaveLength(0)
    expect(text(root)).toContain('Medlemmar (2)')
    expect(hrefs(root)).toContain('/persons/p3')

    // THREE GETs: the initial load, UC-INF-21's pre-save check, and the confirming read
    // AFTER the write (the original "no refetch" claim is deliberately retired: holding
    // what we PUT is what made the check lie).
    expect(getMock).toHaveBeenCalledTimes(3)
    // The confirming read is the LAST call and it FOLLOWS the write...
    expect(getMock.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(
      updateMock.mock.invocationCallOrder[0],
    )
    // ...while the staleness CHECK still precedes it.
    expect(getMock.mock.invocationCallOrder[1]).toBeLessThan(updateMock.mock.invocationCallOrder[0])
  })
})

// ---------------------------------------------------------------------------
// UC-INF-21 — the UC-GRP-03 roster PUT gets the pre-save concurrency check through the
// SAME shared guard. What these pin is the WIRING on this panel.
// ---------------------------------------------------------------------------
describe('GroupDetailView — UC-INF-21 stale check on the roster save', () => {
  const ANNA: GroupMembership = { person: { id: 'p1', displayName: 'Anna Andersson' } }
  const BERTIL: GroupMembership = { person: { id: 'p2', displayName: 'Bertil Berg' } }
  /** The server's LATER version of the record: same `created`, moved `modified`. */
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  function loadedGroup(memberships: GroupMembership[], overrides: Partial<Group> = {}): Group {
    return group({ id: 'g1', schoolType: 'GR', groupMemberships: memberships, ...overrides })
  }

  /** A button inside the dialog (the panel's own buttons stay outside it). */
  function dialogButton(label: string) {
    return [...body.querySelectorAll('.app-dialog__content button')].find((b) =>
      text(b).includes(label),
    )
  }

  /** The roster panel's own Spara — never the dialog's confirm. */
  function rosterSave(root: Element) {
    return button(root, 'Spara medlemmar')
  }

  /** Open the editor, add Cecilia, press Spara. The one flow every test below shares. */
  async function editAndSave(root: Element) {
    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(rosterSave(root))
  }

  beforeEach(() => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
  })

  it('re-GETs the group before the PUT and saves when meta.modified is unchanged', async () => {
    getMock.mockResolvedValue(loadedGroup([ANNA]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await editAndSave(root)

    // The check is a SECOND GET; the THIRD is the confirming read after the write.
    expect(getMock).toHaveBeenCalledTimes(3)
    expect(getMock).toHaveBeenLastCalledWith('g1')
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    // The CHECK is a precondition, so it precedes the write.
    expect(getMock.mock.invocationCallOrder[1]).toBeLessThan(updateMock.mock.invocationCallOrder[0])
  })

  it('checks only on save: opening the editor and editing the roster cost no GET', async () => {
    getMock.mockResolvedValue(loadedGroup([ANNA]))
    const { root } = await mountAt('g1')
    expect(getMock).toHaveBeenCalledTimes(1)

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(removeButtons(root)[0])

    // Exactly ONE extra GET per save ATTEMPT — nothing per add or per remove.
    expect(getMock).toHaveBeenCalledTimes(1)
  })

  it('WARNS instead of PUTting when meta.modified moved, keeping the pending roster', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValue(loadedGroup([ANNA], { meta: V2 }))
    const { root } = await mountAt('g1')

    await editAndSave(root)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // Edit mode stays open holding the user's pending add.
    expect(hasButton(root, 'Spara medlemmar')).toBe(true)
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Cecilia Ceder')
  })

  // REQ-UX-18 (per UC-INF-20): the invariant has to hold while the third dialog is open,
  // so the count is taken over the whole document.
  it('still has exactly ONE primary button while the warning is open (REQ-UX-18)', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValue(loadedGroup([ANNA], { meta: V2 }))
    const { root } = await mountAt('g1')

    await editAndSave(root)
    expect(document.body.textContent).toContain('Posten har ändrats')

    const primaries = document.body.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(primaries[0].textContent?.trim()).toBe('Spara medlemmar')
  })

  // ⚠ THE TRAP: `savingMembers` raised before the CHECK is never lowered on the stale path.
  it('leaves Spara idle — not spinning, not disabled — once the warning opens', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValue(loadedGroup([ANNA], { meta: V2 }))
    const { root } = await mountAt('g1')

    await editAndSave(root)

    const save = rosterSave(root)
    expect(save.disabled).toBe(false)
    expect(save.getAttribute('aria-busy')).toBeNull()
    expect(save.querySelector('.app-button__spinner')).toBeNull()

    // And it is still LIVE: keep editing, press it again, and a whole second check runs.
    await click(dialogButton('Fortsätt redigera')!)
    await click(rosterSave(root))

    expect(getMock).toHaveBeenCalledTimes(3)
    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('spins Spara for the check itself and freezes Avbryt for that window', async () => {
    let releaseCheck: (() => void) | undefined
    const held = new Promise<Group>((resolve) => {
      releaseCheck = () => resolve(loadedGroup([ANNA]))
    })
    getMock.mockResolvedValueOnce(loadedGroup([ANNA])).mockImplementation(() => held)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(rosterSave(root))

    // `checking` reaches the button's `loading`.
    const save = rosterSave(root)
    expect(save.getAttribute('aria-busy')).toBe('true')
    expect(save.disabled).toBe(true)
    // Avbryt is frozen too: cancelling here would PUT an emptied roster.
    expect(button(root, 'Avbryt').disabled).toBe(true)
    expect(updateMock).not.toHaveBeenCalled()

    releaseCheck!()
    await settle(harness.fixture)

    // Settled: the PUT went out and the panel is read-only — no stuck spinner.
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(hasButton(root, 'Spara medlemmar')).toBe(false)
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
  })

  it('"Spara ändå" PUTs the pending roster over the STALE record, meta rule intact', async () => {
    // The other editor renamed the group AND replaced its roster (call 2, the check).
    // Call 3 is the confirming read: after our overwrite the gateway holds OUR record.
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValueOnce(loadedGroup([BERTIL], { displayName: 'Klass 7B', meta: V2 }))
      .mockResolvedValue(
        loadedGroup([ANNA, { person: { id: 'p3' } }], {
          meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T12:00:00Z' },
        }),
      )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await editAndSave(root)
    await click(dialogButton('Spara ändå')!)

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentGroup()
    // The roster is the USER's pending one: Anna kept as the ORIGINAL object plus Cecilia.
    expect(sent.groupMemberships).toHaveLength(2)
    expect(sent.groupMemberships![0]).toBe(ANNA)
    expect(sent.groupMemberships![1]).toEqual({ person: { id: 'p3' } })
    expect(sent.groupMemberships!.some((m) => m.person!.id === 'p2')).toBe(false)
    // ⚠ THE DOCUMENTED COST of "save anyway": the other editor's rename IS overwritten.
    expect(sent.displayName).toBe('Klass 7A')
    // The meta rule: loaded `created`, fresh `modified`, NEITHER taken from the re-GET.
    expect(sent.meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sent.meta!.modified).toMatch(ISO_8601)
    expect(sent.meta!.modified).not.toBe(V2.modified)
    // The panel commits and returns to read-only holding what it PUT.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(text(root)).toContain('Medlemmar (2)')
  })

  // `onReload` reloads through the view's own `load()`, whose first act is `exitMemberEdit()`.
  it('"Läs in serverns version" sends no PUT and leaves the panel read-only on the FRESH roster', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValue(loadedGroup([BERTIL], { displayName: 'Klass 7B', meta: V2 }))
    // The UC-GRP-06 lookup has to be re-run for the fresh ids.
    personLookupMock
      .mockResolvedValueOnce(personPage([person('p1', 'Anna', 'Andersson')]))
      .mockResolvedValue(personPage([person('p2', 'Bertil', 'Bergström')]))
    const { root } = await mountAt('g1')
    expect(text(root)).toContain('Anna Andersson')

    await editAndSave(root)
    await click(dialogButton('Läs in serverns version')!)

    expect(updateMock).not.toHaveBeenCalled()
    // DECISION: reload EXITS member-edit mode instead of re-seeding the pending roster.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(hasButton(root, 'Spara medlemmar')).toBe(false)
    expect(removeButtons(root)).toHaveLength(0)
    expect(root.querySelector('.reference-picker__anchor')).toBeNull()
    // The whole record is the server's now, and the pending add is gone with it.
    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7B')
    expect(text(root)).toContain('Medlemmar (1)')
    expect(text(root)).not.toContain('Cecilia Ceder')
    // `memberDetails` was re-resolved for the FRESH id (p2), not left holding p1's.
    expect(personLookupMock).toHaveBeenCalledTimes(2)
    expect(personLookupMock).toHaveBeenLastCalledWith({ ids: ['p2'] })
    expect(text(root)).toContain('Bertil Bergström')
    expect(text(root)).not.toContain('Anna Andersson')
  })

  // The gateway stamps `meta.modified` itself, so without the confirming read save #2
  // would warn about a concurrent editor who does not exist.
  it('two consecutive saves in one visit warn NOT ONCE and send TWO PUTs', async () => {
    personListMock.mockResolvedValue(
      personPage([person('p3', 'Cecilia', 'Ceder'), person('p4', 'David', 'Dahl')]),
    )
    // A fake gateway that stores what it is sent, but stamps `meta.modified` ITSELF.
    let stored = loadedGroup([ANNA])
    let saves = 0
    getMock.mockImplementation(async () => stored)
    updateMock.mockImplementation(async (items: Group[]) => {
      saves += 1
      stored = {
        ...items[0],
        meta: { created: '2024-01-01T08:00:00Z', modified: `2024-06-0${1 + saves}T10:00:00Z` },
      }
    })
    const { root } = await mountAt('g1')

    await editAndSave(root) // save #1 — adds Cecilia
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('Posten har ändrats')

    // Save #2 in the SAME visit, same user, nobody else involved.
    await openMemberEdit(root)
    await pickPerson(root, 'David Dahl')
    await click(rosterSave(root))

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(2)
    // Save #2 was built on the record the server actually stored after save #1.
    const second = sentGroup(1)
    expect(second.groupMemberships!.map((m) => m.person!.id)).toEqual(['p1', 'p3', 'p4'])
    expect(second.meta!.created).toBe('2024-01-01T08:00:00Z')
    // Both saves committed and the panel is read-only on the stored roster.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(text(root)).toContain('Medlemmar (3)')
  })

  it('adopts the STORED record after the write, not the locally assembled one', async () => {
    // Another editor renamed the group; what is STORED after our PUT is their name plus
    // our roster.
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValue(
        loadedGroup([ANNA, { person: { id: 'p3' } }], { displayName: 'Klass 7A (döpt om)' }),
      )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await editAndSave(root)

    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7A (döpt om)')
    expect(dynamicBreadcrumbLabel()()).toBe('Klass 7A (döpt om)')
    // Adopted WITHOUT a second roster lookup: every name on screen is already known.
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(text(root)).toContain('Medlemmar (2)')
  })

  it('keeps the saved roster on screen with a SINGLE success toast when the confirming read fails', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await editAndSave(root)

    // The write LANDED, so the screen shows the roster that was saved.
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(hasButton(root, 'Spara medlemmar')).toBe(false)
    expect(text(root)).toContain('Medlemmar (2)')
    expect(text(root)).toContain('Cecilia Ceder')
    // ONE toast, and it is the success.
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
  })

  it('discards a confirming read that lands after the user navigated to another group', async () => {
    let releaseConfirm: (() => void) | undefined
    let calls = 0
    getMock.mockImplementation(async (id: string) => {
      if (id !== 'g1') return group({ id: 'b-2', displayName: 'Betaklassen' })
      calls += 1
      if (calls <= 2) return loadedGroup([ANNA]) // load + pre-save check
      await new Promise<void>((resolve) => {
        releaseConfirm = resolve
      })
      return loadedGroup([ANNA], { displayName: 'Klass 7A (försenad)' })
    })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(rosterSave(root))

    // The PUT is done; the confirming read is still in flight.
    expect(updateMock).toHaveBeenCalledTimes(1)
    await goTo('/groups/b-2')
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')

    releaseConfirm!()
    await settle(harness.fixture)

    // g1's late record is DISCARDED: B's page keeps its own identity...
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')
    expect(text(root)).not.toContain('försenad')
    // ...and nothing is left spinning or stuck in edit mode on it.
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(hasButton(root, 'Spara medlemmar')).toBe(false)
  })

  it('a FAILED check aborts the save, toasts, and leaves the editor usable', async () => {
    getMock
      .mockResolvedValueOnce(loadedGroup([ANNA]))
      .mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('g1')

    await editAndSave(root)

    // A failed check never falls through to the PUT.
    expect(updateMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('error')
    expect(toasts[0].message).toBe('Serverfel.')
    // The edits survive and Spara is idle again, so pressing it retries.
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Cecilia Ceder')
    const save = rosterSave(root)
    expect(save.disabled).toBe(false)
    expect(save.getAttribute('aria-busy')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// UC-GRP-06 — the efficient roster: GET /groups/{id} then ONE POST /persons/lookup for
// the whole batch (REQ-API-01/03). The lookup is UNPAGED and omits ids it cannot resolve.
// ---------------------------------------------------------------------------
describe('GroupDetailView — UC-GRP-06 efficient roster', () => {
  /** A membership carrying NOTHING but the id — the ingest shape (REQ-BE-02). */
  function bare(id: string): GroupMembership {
    return { person: { id } }
  }

  it('issues EXACTLY ONE persons.lookup with every member id and renders the real names', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', groupMemberships: [bare('p1'), bare('p2'), bare('p3')] }),
    )
    personLookupMock.mockResolvedValue(
      personPage([
        person('p1', 'Anna', 'Andersson'),
        person('p2', 'Bertil', 'Berg'),
        person('p3', 'Cecilia', 'Ceder'),
      ]),
    )
    const { root } = await mountAt('g1')

    // ONE batch call carrying all three ids — and the group GET is still the only GET.
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1', 'p2', 'p3'] })
    expect(getMock).toHaveBeenCalledTimes(1)

    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Bertil Berg')
    expect(text(root)).toContain('Cecilia Ceder')
    // Names instead of UUIDs, each still deep-linking to the person detail.
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/persons/p3')
  })

  // The call count must NOT grow with N: 25 ids are one call.
  it('still issues exactly one lookup for 25 members, with all 25 ids', async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `p${i + 1}`)
    getMock.mockResolvedValue(group({ id: 'g1', groupMemberships: ids.map(bare) }))
    personLookupMock.mockResolvedValue(
      personPage(ids.map((id, i) => person(id, `Given${i + 1}`, `Family${i + 1}`))),
    )
    const { root } = await mountAt('g1')

    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock.mock.calls[0][0].ids).toHaveLength(25)
    expect(memberRows(root)).toHaveLength(25)
    expect(text(root)).toContain('Medlemmar (25)')
    // First and last rows both resolved out of the single batch.
    expect(text(root)).toContain('Given1 Family1')
    expect(text(root)).toContain('Given25 Family25')
  })

  it('never calls persons.lookup for a group with zero members', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', groupMemberships: [] }))
    const { root } = await mountAt('g1')

    expect(personLookupMock).not.toHaveBeenCalled()
    // The existing empty state is untouched.
    expect(text(root)).toContain('Medlemmar (0)')
    expect(text(root)).toContain('Inga medlemmar')
  })

  // The lookup is ENRICHMENT: its failure degrades the names, not the page, and never toasts.
  it('keeps the group and roster rendered when the lookup fails, with a quiet notice', async () => {
    getMock.mockResolvedValue(
      group({
        id: 'g1',
        displayName: 'Klass 7A',
        schoolType: 'GR',
        groupMemberships: [{ person: { id: 'p1', displayName: 'Anna Andersson' } }, bare('p2')],
      }),
    )
    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('g1')

    // The group's own fields are all still on screen.
    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7A')
    expect(text(root)).toContain('Klass')
    expect(text(root)).toContain('GR')
    expect(text(root)).toContain('Vasa skola')
    expect(text(root)).toContain('g1')

    // The roster still renders, falling back to the embedded name / the id.
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('p2')
    expect(hrefs(root)).toContain('/persons/p1')

    // A quiet inline notice, NOT a blocking error and NOT a toast.
    expect(text(root)).toContain('Medlemsuppgifterna kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('Personen hittades inte')

    // Still usable — the memberships editor opens as normal.
    await openMemberEdit(root)
    expect(hasButton(root, 'Spara medlemmar')).toBe(true)
  })

  // The result is NOT 1:1 with the request: the endpoint silently omits unresolved ids.
  it('marks a member the lookup omitted and renders the other members normally', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', groupMemberships: [bare('p1'), bare('gone'), bare('p3')] }),
    )
    personLookupMock.mockResolvedValue(
      personPage([person('p1', 'Anna', 'Andersson'), person('p3', 'Cecilia', 'Ceder')]),
    )
    const { root } = await mountAt('g1')

    expect(memberRows(root)).toHaveLength(3)
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Cecilia Ceder')

    // Exactly one row is marked, it is the unresolved one, and it still deep-links.
    const marked = memberRows(root).filter((row) => text(row).includes('Personen hittades inte'))
    expect(marked).toHaveLength(1)
    expect(text(marked[0])).toContain('gone')
    expect(marked[0].querySelector('a')!.getAttribute('href')).toBe('/persons/gone')
  })

  it('renders the MASKED civicNo as the disambiguator and never the raw one (REQ-UX-09)', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', groupMemberships: [bare('p1')] }))
    personLookupMock.mockResolvedValue(
      personPage([
        {
          ...person('p1', 'Anna', 'Andersson'),
          civicNo: { value: '19750812-9876', nationality: 'SE' },
        },
      ]),
    )
    const { root } = await mountAt('g1')

    const html = root.innerHTML
    expect(html).toContain('19750812-••••')
    // The raw personnummer NEVER reaches the DOM — not even its last four digits.
    expect(html).not.toContain('19750812-9876')
    expect(html).not.toContain('9876')
  })

  // The resolved names must survive a membership save without buying a second lookup.
  it('keeps the resolved names after a membership save, with no second lookup', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    // FIXTURE (UC-INF-21): calls 1-2 are the load and the pre-save check; call 3 is the
    // confirming read.
    getMock
      .mockResolvedValueOnce(group({ id: 'g1', groupMemberships: [bare('p1')] }))
      .mockResolvedValueOnce(group({ id: 'g1', groupMemberships: [bare('p1')] }))
      .mockResolvedValue(group({ id: 'g1', groupMemberships: [bare('p1'), bare('p3')] }))
    personLookupMock.mockResolvedValue(personPage([person('p1', 'Anna', 'Andersson')]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    expect(text(root)).toContain('Anna Andersson')

    await openMemberEdit(root)
    // Plain text while the editor is open, so following a link cannot discard changes.
    expect(root.querySelector('.group-detail__member a')).toBeNull()
    expect(text(root)).toContain('Anna Andersson')

    await pickPerson(root, 'Cecilia Ceder')
    await click(button(root, 'Spara medlemmar'))

    // Read-only again: both names survived, without a second call.
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Cecilia Ceder')
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/persons/p3')
  })
})

// UC-INF-80 — a membership that names NO person at all. The schema permits `{}`; the
// gateway's write path cannot produce it (it 500s), so this pins the READ path only.
describe('GroupDetailView — a membership that names no person (UC-INF-80)', () => {
  /** The shape the schema permits and the gateway's write path cannot produce. */
  const personless: GroupMembership = {}

  it('renders the honest state — em dash plus "Ingen person angiven" — and does not crash', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', groupMemberships: [{ person: { id: 'p1' } }, personless] }),
    )
    personLookupMock.mockResolvedValue(personPage([person('p1', 'Anna', 'Andersson')]))
    const { root } = await mountAt('g1')

    // The page is up, and the personless row is a row like any other: counted, listed.
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Medlemmar (2)')
    expect(text(root)).toContain('Anna Andersson')

    const row = testid(root, 'member-row-no-person')
    expect(text(row)).toContain('—')
    expect(text(row)).toContain('Ingen person angiven')
    // ...and NOT the other claim.
    expect(text(row)).not.toContain('Personen hittades inte')
    // No person to open, so the row is not a link and carries no `open-member`.
    expect(row.querySelector('a')).toBeNull()
    expect(row.querySelector('[data-testid="open-member"]')).toBeNull()
  })

  it('contributes no id to the UC-GRP-06 batch, so an all-personless roster costs ZERO calls', async () => {
    getMock.mockResolvedValue(group({ id: 'g1', groupMemberships: [personless, personless] }))
    const { root } = await mountAt('g1')

    expect(personLookupMock).not.toHaveBeenCalled()
    expect(memberRows(root)).toHaveLength(2)
    expect(text(root)).toContain('Medlemmar (2)')

    // THE SENTINEL IS A SENTINEL, NOT AN IDENTITY: two personless rows collide.
    expect(() => testid(root, 'member-row-no-person')).toThrow(/found 2/)
  })

  it('asks the lookup only about the memberships that name someone', async () => {
    getMock.mockResolvedValue(
      group({ id: 'g1', groupMemberships: [personless, { person: { id: 'p1' } }, personless] }),
    )
    personLookupMock.mockResolvedValue(personPage([person('p1', 'Anna', 'Andersson')]))
    await mountAt('g1')

    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1'] })
  })

  it('round-trips untouched through a roster save, and never reads as a duplicate add', async () => {
    personListMock.mockResolvedValue(personPage([person('p3', 'Cecilia', 'Ceder')]))
    getMock.mockResolvedValue(
      group({ id: 'g1', groupMemberships: [personless, { person: { id: 'p1' } }] }),
    )
    personLookupMock.mockResolvedValue(personPage([person('p1', 'Anna', 'Andersson')]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    await openMemberEdit(root)
    await pickPerson(root, 'Cecilia Ceder')
    await click(button(root, 'Spara medlemmar'))

    expect(updateMock).toHaveBeenCalledTimes(1)
    const sent = sentGroup()
    expect(sent.groupMemberships).toHaveLength(3)
    expect(sent.groupMemberships![0].person).toBeUndefined()
    expect(sent.groupMemberships![1].person!.id).toBe('p1')
    expect(sent.groupMemberships![2]).toEqual({ person: { id: 'p3' } })
  })
})

// The mandatory Related-logs panel (UC-MON-04 / REQ-REL-03). This page is the only detail
// screen that MOVES its primary, so the count has to hold in both states.
describe('GroupDetailView — Related logs panel (UC-MON-04 / REQ-REL-03)', () => {
  it('is present and shows only the entries matching this group', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'Gruppen saknar medlemmar',
          severityLevel: 'Warning',
          resourceType: 'Group',
          resourceId: 'g1',
        },
        { message: 'annan grupp', severityLevel: 'Info', resourceType: 'Group', resourceId: 'g2' },
        // An Activity entry sharing this id: right id, wrong type.
        { message: 'fel typ', severityLevel: 'Info', resourceType: 'Activity', resourceId: 'g1' },
      ]),
    )
    const { root } = await mountAt('g1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(text(root)).toContain('Gruppen saknar medlemmar')
    // Severity as icon + WORD, never colour alone (REQ-UX-17).
    expect(text(root.querySelector('.related-logs .app-badge')!).trim()).toBe('Varning')
    expect(text(root)).not.toContain('annan grupp')
    expect(text(root)).not.toContain('fel typ')
  })

  it('shows the explicit empty state when this group has no entries', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    const { root } = await mountAt('g1')

    expect(text(root)).toContain('Inga relaterade loggposter')
  })

  it('keeps exactly one primary button with the panel present, editor closed AND open', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    logListMock.mockResolvedValue(
      logPage([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Group', resourceId: 'g1' },
      ]),
    )
    const { root } = await mountAt('g1')
    const primaries = () => root.querySelectorAll('.app-button--primary')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(primaries()).toHaveLength(1)
    expect(text(primaries()[0]).trim()).toBe('Redigera')

    // Editor open: the section Save takes primacy and Redigera steps down.
    await openMemberEdit(root)
    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(primaries()).toHaveLength(1)
    expect(text(primaries()[0]).trim()).toBe('Spara medlemmar')
  })

  it('leaves the record fully rendered with a quiet notice and NO toast when /log fails', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    logListMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('g1')

    // The record is the page: identity, the organisation link, the roster section and
    // the edit action all still work.
    expect(text(root.querySelector('h1')!).trim()).toBe('Klass 7A')
    expect(text(root)).toContain('Vasa skola')
    expect(hasButton(root, 'Hantera medlemmar')).toBe(true)
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(text(root)).toContain('Loggposterna kunde inte hämtas')
    expect(text(root)).not.toContain('Inga relaterade loggposter')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('offers the REQ-REL-03 "view all in Monitoring" link without adding a button', async () => {
    getMock.mockResolvedValue(group({ id: 'g1' }))
    const { root } = await mountAt('g1')

    const link = root.querySelector('.related-logs__link')
    expect(link).not.toBeNull()
    // No ?tab= — the log tab is MonitoringView's default and carries no param.
    expect(link!.getAttribute('href')).toBe('/monitoring')
    // An <a>, not a button: the count is still exactly one, and the panel holds no button.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelector('.related-logs button')).toBeNull()
  })
})

// UC-INF-06 / REQ-UX-05 — the stale-response guard on the GROUP fetch. This screen's own
// hazard is the SECOND read: a superseded fetch must not start a roster lookup either.
describe('GroupDetailView — stale response guard (UC-INF-06 / REQ-UX-05)', () => {
  const A = () =>
    group({ id: 'a-1', displayName: 'Alfaklassen', groupMemberships: [{ person: { id: 'p-a' } }] })
  const B = () => group({ id: 'b-2', displayName: 'Betaklassen' })

  /** Deferred answer per id — eager mocks cannot test this. */
  function deferGet(answers: Record<string, Group | Error>) {
    const open: Record<string, () => void> = {}
    const held: Record<string, Promise<void>> = {}
    for (const id of Object.keys(answers)) {
      held[id] = new Promise<void>((resolve) => {
        open[id] = resolve
      })
    }
    getMock.mockImplementation(async (id: string) => {
      await held[id]
      const answer = answers[id]
      if (answer instanceof Error) throw answer
      return answer
    })
    return (id: string) => open[id]()
  }

  it('applies group B and B’s breadcrumb when A’s response resolves LAST, and starts no roster lookup for A', async () => {
    const release = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/groups/b-2')
    release('b-2')
    await settle(harness.fixture)
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')

    release('a-1')
    await settle(harness.fixture)

    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')
    expect(text(root)).not.toContain('Alfaklassen')
    expect(dynamicBreadcrumbLabel()()).toBe('Betaklassen')
    // B has no members and A never landed, so A's roster lookup is never issued.
    expect(personLookupMock).not.toHaveBeenCalled()
    // The guard changes WHICH response is applied, never how many requests are issued.
    expect(getMock).toHaveBeenCalledTimes(2)
  })

  it('a superseded REJECTION sets no failure and raises no toast', async () => {
    const release = deferGet({
      'a-1': new ApiError(500, { code: 'X', message: 'Serverfel.' }),
      'b-2': B(),
    })
    const { root } = await mountAt('a-1')

    await goTo('/groups/b-2')
    release('b-2')
    await settle(harness.fixture)

    release('a-1')
    await settle(harness.fixture)

    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')
    expect(text(root)).not.toContain('Gruppen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('a superseded response does not clear the spinner while B is still in flight', async () => {
    const release = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/groups/b-2')

    release('a-1')
    await settle(harness.fixture)

    expect(root.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(text(root)).not.toContain('Gruppen kunde inte hämtas')

    release('b-2')
    await settle(harness.fixture)
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaklassen')
  })
})

// D23 / UC-INF-74 phase 4b-ii — this screen's OWN id surface: the inherited triad plus
// the inline membership editor and the repeated member rows it edits.
// (The describe title keeps the Vue source's mis-encoded em dash byte for byte: D12.)
describe('GroupDetailView â€” data-testid (D23 / UC-INF-74 phase 4b-ii)', () => {
  // Real UUIDs: both end in digits, which is why the anti-reversion pin is `/-row-\d+$/`.
  const GRETA = '33333333-3333-4333-8333-333333333333'
  const OLOF = '77777777-7777-4777-8777-000000000001'

  const greta: GroupMembership = { person: { id: GRETA, displayName: 'Greta Andersson' } }
  const olof: GroupMembership = { person: { id: OLOF, displayName: 'Olof Ek' } }

  function roster(memberships: GroupMembership[]): Group {
    return group({ id: 'g1', displayName: 'Matematik NA21', groupMemberships: memberships })
  }

  it('names the whole loaded screen, in document order', async () => {
    getMock.mockResolvedValue(roster([greta]))
    logListMock.mockResolvedValue(
      logPage([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Group', resourceId: 'g1' },
      ]),
    )
    const { root } = await mountAt('g1')

    // The ordered inventory is the tripwire.
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      'manage-members',
      `member-row-${GRETA}`,
      'open-member',
      'related-logs',
      'log-row',
      'related-logs-view-all',
    ])
    // Nothing is addressed by its SLOT.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    // The row id is built from the PERSON id ALONE, never the track key's `-${i}`.
    expect(testids(root)).not.toContain(`member-row-${GRETA}-0`)
  })

  it('names the editor surface, and hides the read-only one, while the roster editor is open', async () => {
    getMock.mockResolvedValue(roster([greta, olof]))
    const { root } = await mountAt('g1')

    await openMemberEdit(root)

    expect(testids(root)).toEqual([
      'delete',
      'edit',
      `member-row-${GRETA}`,
      'remove-member',
      `member-row-${OLOF}`,
      'remove-member',
      'add-member',
      'cancel-members',
      'save-members',
      'related-logs',
      'related-logs-view-all',
    ])

    // The editor's pair is QUALIFIED: SaveBar's bare `save`/`cancel` claim nothing here.
    expect(testids(body)).not.toContain('save')
    expect(testids(body)).not.toContain('cancel')

    // The page-level `edit` steps down to secondary while the section editor is open.
    expect(testid(root, 'edit').classList).toContain('app-button--secondary')
    expect(testid(root, 'save-members').classList).toContain('app-button--primary')
  })

  it('scopes a row control through the row id, and deep-links the member', async () => {
    getMock.mockResolvedValue(roster([greta, olof]))
    const { root } = await mountAt('g1')

    // `testid()` throws unless exactly one element answers: the uniqueness assertion.
    const row = testid(root, `member-row-${GRETA}`)
    expect(testids(row)).toEqual(['open-member'])
    expect(testid(row, 'open-member').getAttribute('href')).toBe(`/persons/${GRETA}`)
    expect(text(row)).toContain('Greta Andersson')

    await openMemberEdit(root)

    // `remove-member` is bare and repeated, so it is reached THROUGH the row.
    await click(testid(testid(root, `member-row-${OLOF}`), 'remove-member'))
    expect(testids(root)).not.toContain(`member-row-${OLOF}`)
    expect(testids(root)).toContain(`member-row-${GRETA}`)
  })

  it('drives the whole roster save through the ids alone', async () => {
    getMock.mockResolvedValue(roster([greta, olof]))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('g1')

    // manage → remove through the row → save. No label text and no class selector.
    await click(testid(root, 'manage-members'))
    await click(testid(testid(root, `member-row-${GRETA}`), 'remove-member'))
    await click(testid(root, 'save-members'))

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(sentGroup().groupMemberships).toEqual([olof])
    // Back to read-only: the editor's ids are gone and the toggle is back.
    expect(testids(root)).toContain('manage-members')
    expect(testids(root)).not.toContain('save-members')
  })

  it('reports a record naming the same person twice, which nothing else in the stack does', async () => {
    // The gateway accepts a repeated person; this throw is the ONLY place in the stack the
    // malformed record surfaces. It is the guard rail, not a defect.
    getMock.mockResolvedValue(roster([greta, greta]))
    const { root } = await mountAt('g1')

    expect(text(root)).toContain('Medlemmar (2)')
    expect(() => testid(root, `member-row-${GRETA}`)).toThrow(
      `expected exactly one element with data-testid="member-row-${GRETA}", found 2`,
    )
  })

  it('names the back action, and only it, in the not-found state', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    // `back` lives in a branch the loaded header can never share.
    expect(testids(root)).toEqual(['back'])
    await click(testid(root, 'back'))
    expect(router.url).toBe('/groups')
  })

  it('drives the edit action through its id', async () => {
    getMock.mockResolvedValue(roster([]))
    const { root } = await mountAt('g1')

    expect(testid(root, 'edit').classList).toContain('app-button--primary')
    await click(testid(root, 'edit'))
    expect(router.url).toBe('/groups/g1/edit')
  })

  it('keeps the trigger unambiguous with the dialog it opened on screen', async () => {
    getMock.mockResolvedValue(roster([]))
    const { root } = await mountAt('g1')

    await click(testid(root, 'delete'))

    // The trigger is `delete` and the gate's own buttons are `delete-dialog-confirm` /
    // `delete-dialog-cancel`, so both are addressable at once.
    expect(testid(root, 'delete').classList).toContain('app-button--secondary')

    // Scoped to the dialog's own content element (its own id is not in the list).
    const dialog = testid(body, 'delete-dialog')
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(true)
    await setValue(testid(dialog, 'delete-confirmation'), 'Matematik NA21')
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(false)
  })
})

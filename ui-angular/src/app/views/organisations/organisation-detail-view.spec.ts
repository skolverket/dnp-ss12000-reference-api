import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, log, organisations } from '@/api'
import type { Activity, Duty, Group, ListResponse, LogEntry, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit'
import { dynamicBreadcrumbLabel } from '@/composables'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { OrganisationDetailView } from './organisation-detail-view'
import { text, userActions } from '../../../testing/helpers'

// `organisations` and `log` are spied per method (05 §3: `vi.mock('@/api')` is ignored).
// `log.list` backs the Related-logs panel (UC-MON-04 / REQ-REL-03).
//
// `groups`, `duties`, `activities` and `persons` are deliberately NOT spied: UC-ORG-05's
// panels are each defined by their QUERY, so this spec keeps the real clients and stubs
// `fetch`, which is the only way to assert what actually goes on the WIRE (correction C3).
let getMock: MockInstance<typeof organisations.get>
let removeMock: MockInstance<typeof organisations.remove>
let logListMock: MockInstance<typeof log.list>

/** One `/log` page, as the client exposes it (`{data, pageToken}`). */
function logPage(logs: LogEntry[], pageToken: string | null = null): ListResponse<LogEntry> {
  return { data: logs, pageToken }
}

// --- UC-ORG-05: the relation panels, served over a stubbed `fetch`. ---
const fetchMock = vi.fn()

/** What one endpoint answers: a page, or a failed read. */
type Served<T> = { data: T[]; pageToken?: string | null } | 'fail'

let served: {
  groups: Served<Group>
  duties: Served<Duty>
  activities: Served<Activity>
  /** The duties panel's ONE batch lookup (REQ-REL-02) — a Duty has no displayName. */
  persons: Served<Person>
  /** The fourth panel: the persons ENROLLED here (`GET /persons?relationship.*`). */
  enrolled: Served<Person>
}

/** Every endpoint answers an empty page unless a test overrides it. */
function serveRelations(overrides: Partial<typeof served> = {}) {
  served = {
    groups: { data: [] },
    duties: { data: [] },
    activities: { data: [] },
    persons: { data: [] },
    enrolled: { data: [] },
    ...overrides,
  }
}

function group(id: string, displayName: string, groupType: Group['groupType']): Group {
  return { id, displayName, groupType, organisation: { id: 'abc-123' } }
}

function duty(id: string, person: string | undefined, dutyRole: Duty['dutyRole']): Duty {
  return { id, person: person ? { id: person } : undefined, dutyAt: { id: 'abc-123' }, dutyRole }
}

function activity(id: string, displayName: string): Activity {
  return { id, displayName, groups: [{ id: 'g1' }], organisation: { id: 'abc-123' } }
}

function person(
  id: string,
  givenName: string,
  familyName: string,
  enrolments?: Person['enrolments'],
): Person {
  return {
    id,
    givenName,
    familyName,
    enrolments,
    civicNo: { value: '20120101-2380', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}

/** Route a request to its fixture. Anything unexpected fails loudly, not silently. */
function relationFetch(url: string): Promise<Response> {
  const entry = url.includes('/persons/lookup')
    ? served.persons
    : url.includes('/persons?')
      ? served.enrolled
      : url.includes('/groups')
        ? served.groups
        : url.includes('/duties')
          ? served.duties
          : url.includes('/activities')
            ? served.activities
            : undefined
  if (!entry) return Promise.reject(new Error(`unexpected fetch: ${url}`))
  if (entry === 'fail') return Promise.reject(new Error('network down'))
  return Promise.resolve({
    ok: true,
    status: 200,
    text: () =>
      Promise.resolve(JSON.stringify({ data: entry.data, pageToken: entry.pageToken ?? null })),
  } as unknown as Response)
}

/** Every URL fetched in this run — the surface REQ-API-00 is asserted against. */
function fetchUrls(): string[] {
  return fetchMock.mock.calls.map(([url]) => url as string)
}

/** The query params of the one call to `path`, as a set (fails if it was not made once). */
function paramsFor(path: string): Record<string, string> {
  const matches = fetchUrls().filter((url) => url.includes(`${path}?`))
  expect(matches).toHaveLength(1)
  return Object.fromEntries(new URLSearchParams(matches[0].split('?')[1] ?? ''))
}

// Native <dialog> renders IN PLACE (05 §3); document.body is what Vue's teleport reached.
const body = document.body
function bodyButton(label: string) {
  return [...body.querySelectorAll('button')].find((b) => text(b).includes(label))
}

// The dialog's danger confirm button (distinct from the view's quiet delete
// button, which shares the "Ta bort" label but is not danger-styled).
function dangerConfirm() {
  return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
    text(b).includes('Ta bort'),
  )
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'organisations', component: Stub },
  { path: 'organisations/:id', component: OrganisationDetailView },
  { path: 'organisations/:id/edit', component: Stub },
  // The Related-logs panel's "view all in Monitoring" link target.
  { path: 'monitoring', component: Stub },
  // Where the relation panels' rows deep-link.
  { path: 'groups/:id', component: Stub },
  { path: 'duties/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
  { path: 'persons/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/organisations/${id}`)
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

const { click, setValue } = userActions(() => harness.fixture)

/** The view's own "Ta bort" trigger (exact label; the dialog's confirm also says "Ta bort"). */
const deleteTrigger = (root: Element) =>
  [...root.querySelectorAll('button')].find((b) => text(b).trim() === 'Ta bort')!

beforeEach(() => {
  getMock = vi.spyOn(organisations, 'get')
  removeMock = vi.spyOn(organisations, 'remove')
  // Default: the Related-logs panel finds an empty log and says so.
  logListMock = vi.spyOn(log, 'list').mockResolvedValue(logPage([]))
  // Default: the relation panels each find nothing. Stubbed for EVERY test, so no test in
  // this file can reach the network.
  fetchMock.mockReset()
  serveRelations()
  fetchMock.mockImplementation((url: string) => relationFetch(url))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('OrganisationDetailView (UC-ORG-01 detail)', () => {
  it('fetches by route param and renders identity fields', async () => {
    const detail: Organisation = {
      id: 'abc-123',
      displayName: 'Vasa skola',
      schoolUnitCode: 'SU-100',
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    }
    getMock.mockResolvedValue(detail)

    const { root } = await mountAt('abc-123')

    expect(getMock).toHaveBeenCalledWith('abc-123')
    expect(text(root.querySelector('h1')!).trim()).toBe('Vasa skola')
    expect(text(root)).toContain('SU-100')
    // Metadata section shows the id in tabular figures.
    expect(text(root)).toContain('abc-123')
  })

  it('renders the Redigera button as the one primary action, routing to the edit page (UC-ORG-03)', async () => {
    getMock.mockResolvedValue({
      id: 'abc-123',
      displayName: 'Vasa skola',
      schoolUnitCode: 'SU-100',
    })

    const { root } = await mountAt('abc-123')

    // Exactly one primary button on the screen (REQ-UX-18).
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')

    await click(primaries[0])
    expect(router.url).toBe('/organisations/abc-123/edit')
  })

  it('renders the not-found fallback with a back link on fetch failure', async () => {
    getMock.mockRejectedValue(new Error('boom'))

    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Skolenheten kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()
  })

  it('navigates back to the list from the fallback back link', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    await click(back!)

    expect(router.url).toBe('/organisations')
  })
})

describe('OrganisationDetailView — delete (UC-ORG-04, typed confirmation)', () => {
  const DETAIL: Organisation = {
    id: 'abc-123',
    displayName: 'Vasa skola',
    schoolUnitCode: 'SU-100',
  }

  it('renders a quiet (non-primary) "Ta bort" button that opens the dialog with the dangling-references warning', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    const del = deleteTrigger(root)
    expect(del).toBeTruthy()
    // Not primary-styled — the destructive emphasis lives inside the dialog.
    expect(del.classList).not.toContain('app-button--primary')
    expect(del.classList).toContain('app-button--secondary')

    await click(del)

    expect(document.body.textContent).toContain('Ta bort skolenheten?')
    expect(document.body.textContent).toContain('hängande referenser')
  })

  /**
   * D23 / UC-INF-74 phase 3 — TypedDeleteDialog's ids, pinned on a REAL screen: the whole
   * delete driven by id, as a driven test would. The two label-identical "Ta bort" buttons
   * collapse to two unambiguous names.
   */
  it('drives the whole delete through data-testid, end to end (D23 phase 3)', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    // Closed: the dialog renders only while open, so no id exists yet.
    expect(body.querySelectorAll('[data-testid="delete-dialog"]')).toHaveLength(0)

    // The TRIGGER by id too (phase 4b-i).
    await click(testid(root, 'delete'))

    // `testid()` throws unless EXACTLY ONE element carries the id.
    expect(testid(body, 'delete-dialog').classList).toContain('app-dialog__content')

    const confirm = () => testid<HTMLButtonElement>(body, 'delete-dialog-confirm')
    expect(confirm().disabled).toBe(true)

    // The typed-confirmation input: the id is on the CONTROL, so it can be typed into.
    const input = testid(body, 'delete-confirmation')
    expect(input.tagName).toBe('INPUT')
    await setValue(input, 'Vasa skola')
    expect(confirm().disabled).toBe(false)

    // Pressing the id-addressed confirm really performs the delete.
    await click(confirm())
    expect(removeMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the confirm disabled until the exact displayName is typed', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    await click(deleteTrigger(root))

    // The dialog's danger confirm button (matches the danger style).
    const confirm = () => dangerConfirm()!
    const input = body.querySelector('input')!

    // Initially disabled (empty input).
    expect(confirm().disabled).toBe(true)

    // Wrong text keeps it disabled.
    await setValue(input, 'vasa skola')
    expect(confirm().disabled).toBe(true)

    // Exact (case-sensitive) match enables it.
    await setValue(input, 'Vasa skola')
    expect(confirm().disabled).toBe(false)
  })

  // A record with no name must NOT fall back to an empty match text (the confirm would arrive
  // ALREADY ENABLED): `confirmName` falls back to the schema-REQUIRED `schoolUnitCode`.
  it('keeps the confirm gated for a record with NO displayName, matching on schoolUnitCode', async () => {
    getMock.mockResolvedValue({ id: 'abc-123', schoolUnitCode: 'SU-100' } as Organisation)
    const { root } = await mountAt('abc-123')

    await click(deleteTrigger(root))

    const confirm = () => dangerConfirm()!
    const input = body.querySelector('input')!

    // THE REGRESSION THIS PINS: still disabled on an empty input.
    expect(confirm().disabled).toBe(true)
    // And the copy names something typeable, not a blank or "undefined".
    expect(document.body.textContent).toContain('SU-100')
    expect(document.body.textContent).not.toContain('undefined')

    await setValue(input, 'SU-100')
    expect(confirm().disabled).toBe(false)
  })

  it('confirms → remove([{id}]) with an ObjectReference only, then navigates to the list', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('abc-123')

    await click(deleteTrigger(root))

    await setValue(body.querySelector('input')!, 'Vasa skola')
    await click(dangerConfirm()!)

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'abc-123' }])
    // ObjectReference only — no other fields.
    expect(Object.keys(removeMock.mock.calls[0][0][0])).toEqual(['id'])
    expect(router.url).toBe('/organisations')
    // Success toast via performWrite.
    expect(
      useToast()
        .toasts()
        .some((tItem) => tItem.variant === 'success'),
    ).toBe(true)
  })

  it('surfaces a failure, keeps the dialog open with the typed text, and does not navigate', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('abc-123')

    await click(deleteTrigger(root))

    await setValue(body.querySelector('input')!, 'Vasa skola')
    await click(dangerConfirm()!)

    // Error surfaced via performWrite/presentError toast.
    expect(
      useToast()
        .toasts()
        .some((tItem) => tItem.variant === 'error'),
    ).toBe(true)
    // Dialog still open, typed text preserved so the user can retry.
    expect(document.body.textContent).toContain('Ta bort skolenheten?')
    expect(body.querySelector('input')!.value).toBe('Vasa skola')
    // No navigation on failure.
    expect(router.url).toBe('/organisations/abc-123')
  })

  it('cancel makes no API call; reopening starts with an empty input', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    await click(deleteTrigger(root))
    await setValue(body.querySelector('input')!, 'Vasa skola')
    await click(bodyButton('Avbryt')!)

    expect(removeMock).not.toHaveBeenCalled()

    // Reopen: input is empty again (nothing destructive persisted).
    await click(deleteTrigger(root))
    expect(body.querySelector('input')!.value).toBe('')
  })

  it('still has exactly one primary button (Redigera) with the delete affordance present', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
  })
})

// The mandatory Related-logs panel (UC-MON-04 / REQ-REL-03): the per-page contract
// (present, filtered to this record, primary count untouched, degrades quietly).
describe('OrganisationDetailView — Related logs panel (UC-MON-04 / REQ-REL-03)', () => {
  const DETAIL: Organisation = {
    id: 'abc-123',
    displayName: 'Vasa skola',
    schoolUnitCode: 'SU-100',
  }

  it('is present and shows only the entries matching this organisation', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'Kunde inte mappa skolenhetskod',
          severityLevel: 'Error',
          resourceType: 'Organisation',
          resourceId: 'abc-123',
        },
        // Another organisation's entry, and a Person entry sharing this id: neither may appear.
        {
          message: 'annan organisation',
          severityLevel: 'Info',
          resourceType: 'Organisation',
          resourceId: 'other-org',
        },
        {
          message: 'fel typ',
          severityLevel: 'Info',
          resourceType: 'Person',
          resourceId: 'abc-123',
        },
      ]),
    )
    const { root } = await mountAt('abc-123')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(text(root)).toContain('Relaterade loggposter')
    expect(text(root)).toContain('Kunde inte mappa skolenhetskod')
    // Severity as icon + WORD, never colour alone (REQ-UX-17).
    expect(text(root.querySelector('.related-logs .app-badge')!).trim()).toBe('Fel')
    expect(text(root)).not.toContain('annan organisation')
    expect(text(root)).not.toContain('fel typ')
  })

  it('shows the explicit empty state when this organisation has no entries', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    expect(text(root)).toContain('Inga relaterade loggposter')
  })

  it('keeps exactly one primary button with the panel present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'ett fel',
          severityLevel: 'Error',
          resourceType: 'Organisation',
          resourceId: 'abc-123',
        },
      ]),
    )
    const { root } = await mountAt('abc-123')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
  })

  it('leaves the record fully rendered with a quiet notice and NO toast when /log fails', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    logListMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('abc-123')

    // The record is the page: identity, metadata and the edit action all still work.
    expect(text(root.querySelector('h1')!).trim()).toBe('Vasa skola')
    expect(text(root)).toContain('SU-100')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    // A quiet inline notice, and it does NOT claim the record has no logs.
    expect(text(root)).toContain('Loggposterna kunde inte hämtas')
    expect(text(root)).not.toContain('Inga relaterade loggposter')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('offers the REQ-REL-03 "view all in Monitoring" link without adding a button', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    const link = root.querySelector('.related-logs__link')
    expect(link).not.toBeNull()
    // No ?tab= — the log tab is MonitoringView's default and carries no param.
    expect(link!.getAttribute('href')).toBe('/monitoring')
    // An <a>, not a button: the primary count is still exactly one, and the panel holds no button.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelector('.related-logs button')).toBeNull()
  })
})

// UC-ORG-05 / REQ-REL-01 — this screen's contribution to the relation panels: the WIRES,
// their independence, and the duties panel's name resolution.
describe('OrganisationDetailView — relation panels (UC-ORG-05 / REQ-REL-01)', () => {
  const DETAIL: Organisation = {
    id: 'abc-123',
    displayName: 'Vasa skola',
    schoolUnitCode: 'SU-100',
  }

  /** The four panels, in render order: groups, duties, activities, enrolled persons. */
  function panels(root: Element) {
    return root.querySelectorAll('.related-entities')
  }
  const links = (root: Element) => [...root.querySelectorAll('.related-entities__link')]

  it('issues ONE call per panel, each carrying organisation={id} and nothing but the bound', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', 'Klass')] },
      duties: { data: [duty('d1', 'p1', 'Lärare')] },
      activities: { data: [activity('a1', 'Matematik 7A')] },
      persons: { data: [person('p1', 'Anna', 'Andersson')] },
    })
    await mountAt('abc-123')

    // Each panel's WHOLE param set — not named absences.
    expect(paramsFor('/groups')).toEqual({ organisation: 'abc-123', limit: '25' })
    expect(paramsFor('/duties')).toEqual({ organisation: 'abc-123', limit: '25' })
    expect(paramsFor('/activities')).toEqual({ organisation: 'abc-123', limit: '25' })
    // The fourth panel is the standard's relationship pair, which always travels together.
    expect(paramsFor('/persons')).toEqual({
      'relationship.entity.type': 'enrolment',
      'relationship.organisation': 'abc-123',
      limit: '25',
    })
    // Four filtered calls plus the ONE batch lookup that names the duty rows.
    expect(fetchUrls()).toHaveLength(5)
    expect(fetchUrls().filter((url) => url.includes('/persons/lookup'))).toHaveLength(1)
  })

  it('names the enrolled persons by name only, qualified by THIS unit’s enrolment', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      enrolled: {
        data: [
          person('p2', 'Elsa', 'Berg', [
            // Enrolled at two units: the qualifier must be the one that put her on THIS page.
            { enroledAt: { id: 'other-unit' }, schoolType: 'GY' },
            { enroledAt: { id: 'abc-123' }, schoolType: 'GR', schoolYear: 7 },
          ]),
          person('p3', 'Omar', 'Said', [{ enroledAt: { id: 'abc-123' }, schoolType: 'FKLASS' }]),
        ],
      },
    })
    const { root } = await mountAt('abc-123')

    const panel = testid(root, 'person-panel')
    const panelLinks = links(panel)
    expect(panelLinks.map((link) => text(link).trim())).toEqual(['Elsa Berg', 'Omar Said'])
    expect(panelLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/persons/p2',
      '/persons/p3',
    ])
    expect(text(panel)).toContain('GR, Årskurs 7')
    expect(text(panel)).toContain('FKLASS')
    expect(text(panel)).not.toContain('GY')
    // REQ-UX-09: the civic number is nowhere — not in a row, an attribute or an id.
    expect(root.innerHTML).not.toContain('20120101')
  })

  it('sends no undeclared param anywhere in the run', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    // Every panel is offered a next page; all three decline it.
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', 'Klass')], pageToken: 'CURSOR-2' },
      duties: { data: [duty('d1', 'p1', 'Lärare')], pageToken: 'CURSOR-2' },
      activities: { data: [activity('a1', 'Matematik 7A')], pageToken: 'CURSOR-2' },
      persons: { data: [person('p1', 'Anna', 'Andersson')] },
    })
    await mountAt('abc-123')

    for (const url of fetchUrls()) {
      // `member` is UC-PER-09's phantom filter (C4) and `sortkey` is inert server-side (C2).
      expect(url).not.toContain('member')
      expect(url).not.toContain('sortkey')
      // C1: the panel never asks for a second page, so no URL carries a token at all.
      expect(url).not.toContain('pageToken')
      // REQ-BE-02: the lookup is the real name path, not `expandReferenceNames`.
      expect(url).not.toContain('expandReferenceNames')
      // The duties panel resolves PERSONS only (dutyAt IS this organisation).
      expect(url).not.toContain('/organisations')
    }
  })

  it('renders each panel with rows deep-linking to the right detail route', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', 'Klass')] },
      duties: { data: [duty('d1', 'p1', 'Lärare')] },
      activities: { data: [activity('a1', 'Matematik 7A')] },
      persons: { data: [person('p1', 'Anna', 'Andersson')] },
    })
    const { root } = await mountAt('abc-123')

    expect(panels(root)).toHaveLength(4)
    expect(text(root)).toContain('Grupper')
    expect(text(root)).toContain('Tjänstgöringar')
    expect(text(root)).toContain('Aktiviteter')

    expect(links(root).map((link) => link.getAttribute('href'))).toEqual([
      '/groups/g1',
      '/duties/d1',
      '/activities/a1',
    ])
    // Each row's quiet qualifier: the localised groupType / dutyRole.
    expect(links(root).map((link) => text(link).trim())).toEqual([
      'Klass 7A',
      'Anna Andersson',
      'Matematik 7A',
    ])
    expect(text(root)).toContain('Klass')
    expect(text(root)).toContain('Lärare')
  })

  it('labels a duty row from its RESOLVED person, never from the duty id', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      duties: { data: [duty('d1', 'p1', 'Lärare'), duty('d2', undefined, 'Rektor')] },
      persons: { data: [person('p1', 'Anna', 'Andersson')] },
    })
    const { root } = await mountAt('abc-123')

    // The row's label is the person, resolved by the ONE batch lookup; a duty with no
    // holder says so rather than showing an id.
    expect(links(root).map((link) => text(link).trim())).toEqual(['Anna Andersson', 'Ingen person'])
    // The id is the LINK, never the label.
    expect(links(root).map((link) => link.getAttribute('href'))).toEqual([
      '/duties/d1',
      '/duties/d2',
    ])
    expect(text(root.querySelector('.related-entities__list')!)).not.toContain('p1')
    // ONE lookup for the whole panel, asking only about the duty that has a person.
    const lookups = fetchMock.mock.calls.filter(([url]) =>
      (url as string).includes('/persons/lookup'),
    )
    expect(lookups).toHaveLength(1)
    expect(JSON.parse((lookups[0][1] as RequestInit).body as string)).toEqual({ ids: ['p1'] })
  })

  it('marks a dangling person reference on a duty row instead of passing it off as a name', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    // The lookup was asked about p-gone and silently omitted it: the person record is gone.
    serveRelations({ duties: { data: [duty('d1', 'p-gone', 'Lärare')] }, persons: { data: [] } })
    const { root } = await mountAt('abc-123')

    expect(text(root.querySelector('.related-entities__link')!)).toContain('hittades inte')
    expect(root.querySelector('.related-entities__link')!.getAttribute('href')).toBe('/duties/d1')
  })

  it('keeps duty rows and a quiet notice, with NO toast, when the person lookup fails', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({ duties: { data: [duty('d1', 'p1', 'Lärare')] }, persons: 'fail' })
    const { root } = await mountAt('abc-123')

    // The rows are already on screen; only the NAMES are degraded.
    expect(root.querySelector('.related-entities__link')!.getAttribute('href')).toBe('/duties/d1')
    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('hittades inte')
  })

  it('loads the three panels INDEPENDENTLY — one failing leaves the other two rendered', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', 'Klass')] },
      duties: 'fail',
      activities: { data: [activity('a1', 'Matematik 7A')] },
    })
    const { root } = await mountAt('abc-123')

    // All panels are still present, and the two healthy ones still show rows.
    expect(panels(root)).toHaveLength(4)
    expect(text(root)).toContain('Klass 7A')
    expect(text(root)).toContain('Matematik 7A')
    // Exactly ONE panel reports the degraded read — the failure did not spread.
    expect(root.querySelectorAll('.related-entities__notice')).toHaveLength(1)
    expect(text(root)).toContain('Posterna kunde inte hämtas')
    // The failed panel does NOT claim the organisation has no duties…
    expect(text(root)).not.toContain('Inga tjänstgöringar i den här skolenheten')
    // …while the other two panels' own empty states are equally untouched.
    expect(text(root)).not.toContain('Inga grupper i den här skolenheten')
    expect(text(root)).not.toContain('Inga aktiviteter i den här skolenheten')
    // The record itself is untouched, and no toast.
    expect(text(root.querySelector('h1')!).trim()).toBe('Vasa skola')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('shows each panel its OWN explicit empty state', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations()
    const { root } = await mountAt('abc-123')

    // The filters run SERVER-side, so no rows really does mean none.
    expect(text(root)).toContain('Inga grupper i den här skolenheten')
    expect(text(root)).toContain('Inga tjänstgöringar i den här skolenheten')
    expect(text(root)).toContain('Inga aktiviteter i den här skolenheten')
    expect(text(root)).toContain('Inga inskrivna elever i den här skolenheten')
    expect(text(root)).not.toContain('Visar de')
    // An empty duties panel costs NO lookup: four filtered calls and nothing else.
    expect(fetchUrls()).toHaveLength(4)
  })

  it('states the bound per panel when the organisation has more than one page of them', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      groups: {
        data: [group('g1', 'Klass 7A', 'Klass'), group('g2', 'Klass 7B', 'Klass')],
        pageToken: 'CURSOR-2',
      },
      activities: { data: [activity('a1', 'Matematik 7A')] },
    })
    const { root } = await mountAt('abc-123')

    // Do not silently truncate: the partial panel says so, and names how many rows it holds.
    const notices = [...root.querySelectorAll('.related-entities__notice')].map((n) => text(n))
    expect(notices).toHaveLength(1)
    expect(notices[0]).toContain('Visar de 2 första posterna')
    expect(notices[0]).toContain('panelen hämtar bara en sida')
    // The panel whose response carried no token makes no such claim.
    expect(text(root)).toContain('Matematik 7A')
  })

  it('keeps exactly ONE primary button with all four panels present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', 'Klass')] },
      duties: { data: [duty('d1', 'p1', 'Lärare')] },
      activities: { data: [activity('a1', 'Matematik 7A')] },
      persons: { data: [person('p1', 'Anna', 'Andersson')] },
    })
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'ett fel',
          severityLevel: 'Error',
          resourceType: 'Organisation',
          resourceId: 'abc-123',
        },
      ]),
    )
    const { root } = await mountAt('abc-123')

    expect(panels(root)).toHaveLength(4)
    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
    // None of the relation panels holds a button of any kind, not even secondary.
    expect(root.querySelector('.related-entities button')).toBeNull()
  })

  it('leaves the record fully rendered and usable when ALL THREE panels fail', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    serveRelations({ groups: 'fail', duties: 'fail', activities: 'fail' })
    const { root } = await mountAt('abc-123')

    // The record IS the page: identity, metadata and the edit action all still work.
    expect(text(root.querySelector('h1')!).trim()).toBe('Vasa skola')
    expect(text(root)).toContain('SU-100')
    expect(useToast().toasts()).toHaveLength(0)
    // Three quiet notices — and not one of them claims the record has none.
    expect(root.querySelectorAll('.related-entities__notice')).toHaveLength(3)
    expect(text(root)).not.toContain('Inga grupper i den här skolenheten')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    // Pressed LAST: in Angular the click really navigates away (Vue only spied `push`).
    await click(primaries[0])
    expect(router.url).toBe('/organisations/abc-123/edit')
  })
})

// UC-INF-06 / REQ-UX-05 — the stale-response guard on the ENTITY fetch. The race needs a
// SAME-COMPONENT detail → detail navigation (the component is reused and its `id` input
// changes); the first response is gated until after the second has rendered.
describe('OrganisationDetailView — stale response guard (UC-INF-06 / REQ-UX-05)', () => {
  const A: Organisation = { id: 'a-1', displayName: 'Alfaskolan', schoolUnitCode: 'SU-A' }
  const B: Organisation = { id: 'b-2', displayName: 'Betaskolan', schoolUnitCode: 'SU-B' }

  /**
   * A DEFERRED answer per record id: each `get` waits for its own `release(id)`, so the test
   * decides the order responses ARRIVE in independently of the order they were requested.
   */
  function deferGet(answers: Record<string, Organisation | Error>) {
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

  async function goTo(url: string) {
    await router.navigateByUrl(url)
    await settle(harness.fixture)
  }

  /**
   * Two settles: the record renders on the first, and only THEN do the panels it mounts
   * start (and answer) their own fetches. Vue's `flushPromises` covered both because a
   * Vue render is a microtask; an Angular render happens inside `whenStable`.
   */
  async function release(fn: (id: string) => void, id: string) {
    fn(id)
    await settle(harness.fixture)
    await settle(harness.fixture)
  }

  it('applies record B and B’s breadcrumb when A’s response resolves LAST', async () => {
    const answer = deferGet({ 'a-1': A, 'b-2': B })
    const { root } = await mountAt('a-1')

    // Navigate away with A still in flight, then let B answer first.
    await goTo('/organisations/b-2')
    await release(answer, 'b-2')
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaskolan')

    // Now the superseded response lands. It must be dropped silently.
    await release(answer, 'a-1')

    expect(text(root.querySelector('h1')!).trim()).toBe('Betaskolan')
    expect(text(root)).toContain('SU-B')
    expect(text(root)).not.toContain('Alfaskolan')
    // The breadcrumb is exactly as much a hazard as the record (REQ-UX-10).
    expect(dynamicBreadcrumbLabel()()).toBe('Betaskolan')
    // The guard changes WHICH response is applied, never how many requests are issued.
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(getMock).toHaveBeenNthCalledWith(1, 'a-1')
    expect(getMock).toHaveBeenNthCalledWith(2, 'b-2')
  })

  it('a superseded REJECTION sets no failure and raises no toast', async () => {
    const answer = deferGet({
      'a-1': new ApiError(500, { code: 'X', message: 'Serverfel.' }),
      'b-2': B,
    })
    const { root } = await mountAt('a-1')

    await goTo('/organisations/b-2')
    await release(answer, 'b-2')

    await release(answer, 'a-1')

    // B loaded fine, so nothing may claim otherwise…
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaskolan')
    expect(text(root)).not.toContain('Skolenheten kunde inte hämtas')
    // …and the error toast is suppressed DELIBERATELY.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('a superseded response does not clear the spinner while B is still in flight', async () => {
    const answer = deferGet({ 'a-1': A, 'b-2': B })
    const { root } = await mountAt('a-1')

    await goTo('/organisations/b-2')

    // A answers while B is STILL pending — the stale `finally`.
    await release(answer, 'a-1')

    // The skeleton stands (REQ-UX-20).
    expect(root.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(text(root)).not.toContain('Skolenheten kunde inte hämtas')

    await release(answer, 'b-2')
    expect(root.querySelectorAll('.app-skeleton')).toHaveLength(0)
    expect(text(root.querySelector('h1')!).trim()).toBe('Betaskolan')
  })
})

// D23 / UC-INF-74 phase 4b-i — this screen's OWN id surface: the CONTROL TRIAD
// (`back` / `delete` / `edit`) and the panel words this view chose, kept distinct.
describe('OrganisationDetailView — data-testid (D23 / UC-INF-74 phase 4b-i)', () => {
  const DETAIL: Organisation = {
    id: 'abc-123',
    displayName: 'Vasa skola',
    schoolUnitCode: 'SU-100',
  }

  // UUIDs, because that is what a relation row's id really is on this screen. The two group
  // ids differ only in their LAST character (digit vs hex letter): the anti-positional rule
  // has to be `/-row-\d+$/`, not `/-\d+$/`.
  const GROUP_A = '44444444-4444-4444-8444-000000000001'
  const GROUP_B = '4444444f-4444-4444-8444-00000000000f'
  const DUTY_ID = '55555555-5555-4555-8555-555555555555'
  const ACTIVITY_ID = '66666666-6666-4666-8666-666666666666'
  const PERSON_ID = '77777777-7777-4777-8777-777777777777'

  /** All four panels populated, so every derived id is really in the DOM. */
  function servePopulated() {
    serveRelations({
      groups: {
        data: [
          group(GROUP_A, 'Matematik NA21', 'Undervisning'),
          group(GROUP_B, 'Klass 7A', 'Klass'),
        ],
      },
      duties: { data: [duty(DUTY_ID, 'p1', 'Lärare')] },
      activities: { data: [activity(ACTIVITY_ID, 'Matematik NA21 HT26')] },
      persons: { data: [person('p1', 'Greta', 'Andersson')] },
      enrolled: {
        data: [
          person(PERSON_ID, 'Elsa', 'Berg', [{ enroledAt: { id: 'abc-123' }, schoolType: 'GR' }]),
        ],
      },
    })
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'ett fel',
          severityLevel: 'Error',
          resourceType: 'Organisation',
          resourceId: 'abc-123',
        },
      ]),
    )
  }

  it('names the whole loaded screen, in document order', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    servePopulated()
    const { root } = await mountAt('abc-123')

    // The ordered inventory is the tripwire: an id that moves, vanishes or appears shows here.
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      'group-panel',
      `group-row-${GROUP_A}`,
      'open-group',
      `group-row-${GROUP_B}`,
      'open-group',
      'duty-panel',
      `duty-row-${DUTY_ID}`,
      'open-duty',
      'activity-panel',
      `activity-row-${ACTIVITY_ID}`,
      'open-activity',
      'person-panel',
      `person-row-${PERSON_ID}`,
      'open-person',
      'related-logs',
      'log-row',
      'related-logs-view-all',
    ])
    // Nothing is addressed by its SLOT.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
  })

  it('tells the three panels apart, each scoping its own rows', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    servePopulated()
    const { root } = await mountAt('abc-123')

    // A row is reached THROUGH its panel; `testid()` throws unless exactly one answers.
    const groups = testid(root, 'group-panel')
    const duties = testid(root, 'duty-panel')
    const activities = testid(root, 'activity-panel')

    // A scoped container lists what is INSIDE it (querySelectorAll never matches itself).
    expect(testids(groups)).toEqual([
      `group-row-${GROUP_A}`,
      'open-group',
      `group-row-${GROUP_B}`,
      'open-group',
    ])
    expect(testids(duties)).toEqual([`duty-row-${DUTY_ID}`, 'open-duty'])
    expect(testids(activities)).toEqual([`activity-row-${ACTIVITY_ID}`, 'open-activity'])

    // And the rows really are the deep links REQ-REL-01 asks for.
    expect(testid(duties, 'open-duty').getAttribute('href')).toBe(`/duties/${DUTY_ID}`)
    expect(testid(activities, 'open-activity').getAttribute('href')).toBe(
      `/activities/${ACTIVITY_ID}`,
    )
  })

  it('drives the edit action through its id', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    // The id names the screen's ONE primary.
    expect(testid(root, 'edit').classList).toContain('app-button--primary')
    await click(testid(root, 'edit'))
    expect(router.url).toBe('/organisations/abc-123/edit')
  })

  it('names the back action, and only it, in the not-found state', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    // `back` lives in a branch the loaded header can never share.
    expect(testids(root)).toEqual(['back'])
    await click(testid(root, 'back'))
    expect(router.url).toBe('/organisations')
  })

  it('keeps the trigger unambiguous with the dialog it opened on screen', async () => {
    getMock.mockResolvedValue({ ...DETAIL })
    const { root } = await mountAt('abc-123')

    await click(testid(root, 'delete'))

    // The trigger is `delete` and the dialog's own buttons `delete-dialog-confirm` /
    // `delete-dialog-cancel`, so both are addressable at once.
    expect(testid(root, 'delete').classList).toContain('app-button--secondary')

    // Reached through <body>, then scoped to the dialog's own content element.
    const dialog = testid(body, 'delete-dialog')
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    // Closing restores the closed-state surface: the dialog's ids exist only while it does.
    await click(testid(dialog, 'delete-dialog-cancel'))
    expect(body.querySelectorAll('[data-testid="delete-dialog"]')).toHaveLength(0)
    expect(removeMock).not.toHaveBeenCalled()
  })
})

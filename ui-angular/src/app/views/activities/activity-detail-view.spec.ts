import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import {
  activities,
  ApiError,
  duties,
  groups,
  log,
  organisations,
  persons,
  skolverketOpenData,
} from '@/api'
import type { Activity, Duty, Group, ListResponse, LogEntry, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit'
import { dynamicBreadcrumbLabel } from '@/composables'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { ActivityDetailView } from './activity-detail-view'
import { text, userActions } from '../../../testing/helpers'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHODS are spied.
// `activities.get` is the record fetch; the `*.lookup` spies are the batch lookups this
// screen makes — organisations / groups / duties in parallel, then persons CHAINED off the
// duties. `activities.lookup` is spied but never expected to be called (parentActivity is a
// Skolverket id). Every `get` is spied so the tests can prove no per-reference GET is
// issued. `log.list` is the Related-logs panel's single bounded `/log` scan.
let getMock: MockInstance<typeof activities.get>
let activityLookupMock: MockInstance<typeof activities.lookup>
let removeMock: MockInstance<typeof activities.remove>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let groupLookupMock: MockInstance<typeof groups.lookup>
let dutyLookupMock: MockInstance<typeof duties.lookup>
let personLookupMock: MockInstance<typeof persons.lookup>
let orgGetMock: MockInstance<typeof organisations.get>
let groupGetMock: MockInstance<typeof groups.get>
let dutyGetMock: MockInstance<typeof duties.get>
let personGetMock: MockInstance<typeof persons.get>
let logListMock: MockInstance<typeof log.list>

// Native <dialog> renders IN PLACE (05 §3); document.body is what Vue's teleport reached.
const body = document.body

/** The ingest shape: references carrying NOTHING but the id (REQ-BE-02). */
function activity(overrides: Partial<Activity> & { id: string }): Activity {
  return {
    displayName: 'Matematik 7A',
    activityType: 'Undervisning',
    groups: [{ id: 'g1' }],
    teachers: [{ duty: { id: 'd1' } }],
    organisation: { id: 'org-1' },
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    ...overrides,
  }
}

function organisation(id: string, displayName: string): Organisation {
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

function page<T>(data: T[]): ListResponse<T> {
  return { data, pageToken: null }
}

/** A promise whose settlement this test controls, to hold a fetch in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'activities', component: Stub },
  { path: 'activities/:id', component: ActivityDetailView },
  { path: 'organisations/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  // A teacher IS a duty, so the teacher chips deep-link here (UC-DUT-01).
  { path: 'duties/:id', component: Stub },
  // UC-ACT-04 — the target of the Redigera action.
  { path: 'activities/:id/edit', component: Stub },
  // The Related-logs panel's "view all in Monitoring" link target.
  { path: 'monitoring', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id: string, { flush = true } = {}) {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/activities/${id}`)
  if (flush) await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

const h1 = (root: Element) => text(root.querySelector('h1')!).trim()

function hrefs(root: Element): (string | null)[] {
  return [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))
}

const { click, setValue } = userActions(() => harness.fixture)

/** VTU `router.push(url)` + `flushPromises()`: the component is REUSED, its `id` changes. */
async function goTo(url: string) {
  await router.navigateByUrl(url)
  await settle(harness.fixture)
}

const unexpected = () => Promise.reject(new Error('unexpected call'))

// Skolverket open data (the browser-side call) is DOWN by default, so every view behaves
// exactly as it did before the integration; a test that wants the list resolves it.
let skolverketMock: MockInstance<typeof skolverketOpenData.activities>

beforeEach(() => {
  skolverketMock = vi
    .spyOn(skolverketOpenData, 'activities')
    .mockRejectedValue(new Error('open data offline'))
  getMock = vi.spyOn(activities, 'get')
  activityLookupMock = vi.spyOn(activities, 'lookup').mockResolvedValue(page([]))
  removeMock = vi.spyOn(activities, 'remove')
  orgLookupMock = vi.spyOn(organisations, 'lookup').mockResolvedValue(page([]))
  groupLookupMock = vi.spyOn(groups, 'lookup').mockResolvedValue(page([]))
  dutyLookupMock = vi.spyOn(duties, 'lookup').mockResolvedValue(page([]))
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page([]))
  orgGetMock = vi.spyOn(organisations, 'get').mockImplementation(unexpected)
  groupGetMock = vi.spyOn(groups, 'get').mockImplementation(unexpected)
  dutyGetMock = vi.spyOn(duties, 'get').mockImplementation(unexpected)
  personGetMock = vi.spyOn(persons, 'get').mockImplementation(unexpected)
  // Default: the Related-logs panel finds an empty log and says so.
  logListMock = vi.spyOn(log, 'list').mockResolvedValue(page<LogEntry>([]))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ActivityDetailView (UC-ACT-01 detail)', () => {
  // THE ACCEPTANCE CRITERION: "Given an activity, When I open it, Then its groups,
  // teachers and organisation are shown."
  it('shows the resolved groups, teachers and organisation, with ONE duties.lookup followed by ONE persons.lookup', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        displayName: 'Matematik 7A',
        groups: [{ id: 'g1' }, { id: 'g2' }],
        teachers: [{ duty: { id: 'd1' } }, { duty: { id: 'd2' } }],
        organisation: { id: 'org-1' },
      }),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A'), group('g2', 'Matte-grupp')]))
    dutyLookupMock.mockResolvedValue(page([duty('d1', 'p1'), duty('d2', 'p2')]))
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p2', 'Bertil', 'Berg')]),
    )
    const { root } = await mountAt('a1')

    // The activity's OWN identity — no lookup needed, unlike a Duty.
    expect(h1(root)).toBe('Matematik 7A')
    expect(text(root)).toContain('Undervisning')

    // All three parts of the criterion, by NAME.
    expect(text(root)).toContain('Vasa skola')
    expect(text(root)).toContain('Klass 7A')
    expect(text(root)).toContain('Matte-grupp')
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Bertil Berg')
    // Counts in the section headings.
    expect(text(root)).toContain('Grupper (2)')
    expect(text(root)).toContain('Lärare (2)')

    // FIXED call count for the whole page: one record GET + one batch per referenced type.
    expect(getMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(activityLookupMock).not.toHaveBeenCalled()
    expect(groupLookupMock).toHaveBeenCalledWith({ ids: ['g1', 'g2'] })
    expect(dutyLookupMock).toHaveBeenCalledWith({ ids: ['d1', 'd2'] })
    // The persons batch is derived from the DUTIES, and issued AFTER them.
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1', 'p2'] })
    expect(dutyLookupMock.mock.invocationCallOrder[0]).toBeLessThan(
      personLookupMock.mock.invocationCallOrder[0],
    )

    // Never a per-reference GET (REQ-API-01/03).
    expect(orgGetMock).not.toHaveBeenCalled()
    expect(groupGetMock).not.toHaveBeenCalled()
    expect(dutyGetMock).not.toHaveBeenCalled()
    expect(personGetMock).not.toHaveBeenCalled()
  })

  it('deep-links each group to its group detail and each teacher to its DUTY detail', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        groups: [{ id: 'g1' }],
        teachers: [{ duty: { id: 'd1' } }],
        organisation: { id: 'org-1' },
      }),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
    dutyLookupMock.mockResolvedValue(page([duty('d1', 'p1')]))
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const { root } = await mountAt('a1')

    const links = hrefs(root)
    expect(links).toContain('/organisations/org-1')
    expect(links).toContain('/groups/g1')
    // A teacher is a DutyAssignment — the link target is the duty, not a person.
    expect(links).toContain('/duties/d1')
    expect(links.some((href) => href?.startsWith('/persons/'))).toBe(false)
  })

  // The two-hop chain can break at either hop, and the two breaks are NOT the same claim.
  it('marks a teacher whose duty resolved but whose person did not, and a duty that did not resolve at all', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        teachers: [
          { duty: { id: 'd-ok' } }, // both hops succeed
          { duty: { id: 'd-personless' } }, // duty resolves, its person id is gone
          { duty: { id: 'd-noperson' } }, // duty resolves, it has NO person at all
          { duty: { id: 'd-gone' } }, // the duty itself was omitted
        ],
        organisation: { id: 'org-1' },
      }),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
    // `d-gone` is silently omitted — the endpoint is not 1:1 with the request.
    dutyLookupMock.mockResolvedValue(
      page([duty('d-ok', 'p1'), duty('d-personless', 'p-gone'), duty('d-noperson')]),
    )
    // `p-gone` is silently omitted too.
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const { root } = await mountAt('a1')

    const chips = [...root.querySelectorAll('.activity-detail__chip')]
    // 1 group chip + 4 teacher chips.
    expect(chips).toHaveLength(5)
    const teachers = chips.slice(1)

    // Hop 2 succeeded: the real name, no marker.
    expect(text(teachers[0]).trim()).toBe('Anna Andersson')

    // The duty resolved but its PERSON is gone: the role label plus the marker.
    expect(text(teachers[1])).toContain('Lärare')
    expect(text(teachers[1])).toContain('Personen hittades inte')

    // A duty with no incumbent is a LEGAL record (§5), not a failure.
    expect(text(teachers[2])).toContain('Lärare')
    expect(text(teachers[2])).toContain('Ingen innehavare')

    // Hop 1 omitted the duty: the chip says so in words, NOT the raw id.
    expect(text(teachers[3])).toContain('Okänd lärare')
    expect(text(teachers[3])).toContain('Tjänstgöringen hittades inte')
    expect(text(root)).not.toContain('d-gone')
    // …but the id is still reachable: it is the chip's link target.
    expect(hrefs(root)).toContain('/duties/d-gone')
  })

  it('marks a group and an organisation the lookup was asked about but did not return', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        groups: [{ id: 'g1' }, { id: 'g-gone' }],
        teachers: undefined,
        organisation: { id: 'org-gone' },
      }),
    )
    orgLookupMock.mockResolvedValue(page([]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
    const { root } = await mountAt('a1')

    expect(text(root)).toContain('Klass 7A')
    expect(text(root)).toContain('Gruppen hittades inte')
    expect(text(root)).toContain('Skolenheten hittades inte')
    // No teachers → neither hop of the chain is issued.
    expect(dutyLookupMock).not.toHaveBeenCalled()
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(text(root)).toContain('Inga lärare')
  })

  // `parentActivity` IS A SKOLVERKET IDENTIFIER, not a pointer into this database: no lookup,
  // no name, no link — only the id, and a caption saying where it comes from.
  describe('parentActivity — an id owned by Skolverket', () => {
    /** A Skolverket-shaped id: distinctive enough to assert on by text. */
    const EXTERNAL_ID = '9b2f6d40-1c3e-4a55-9f0a-77c1b0d9e412'

    async function mountWithParent() {
      getMock.mockResolvedValue(
        activity({ id: 'a1', teachers: undefined, parentActivity: { id: EXTERNAL_ID } }),
      )
      orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
      groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
      return mountAt('a1')
    }

    it('shows the raw id and issues NO activities lookup for it', async () => {
      const { root } = await mountWithParent()

      expect(activityLookupMock).not.toHaveBeenCalled()
      expect(text(root)).toContain('Aktivitets-id hos Skolverket')
      expect(text(root.querySelector('.activity-detail__external-id')!).trim()).toBe(EXTERNAL_ID)
      // Open data is down by default: the bare id, exactly as before the integration.
      expect(root.querySelector('.activity-detail__external-name')).toBeNull()
    })

    it("shows Skolverket's code beside the id when their open-data list has it", async () => {
      skolverketMock.mockResolvedValue([
        {
          id: EXTERNAL_ID,
          displayName: 'GRGRMAT01_9',
          activityType: 'Provaktivitet',
          schoolType: 'GR',
        },
      ])
      const { root } = await mountWithParent()

      expect(text(root.querySelector('.activity-detail__external-name')!).trim()).toBe(
        'GRGRMAT01_9',
      )
      expect(text(root.querySelector('.activity-detail__external-id')!).trim()).toBe(EXTERNAL_ID)
    })

    it('offers NO link — a route into our own data would be a guaranteed 404', async () => {
      const { root } = await mountWithParent()

      expect(hrefs(root)).not.toContain(`/activities/${EXTERNAL_ID}`)
      expect(hrefs(root).some((href) => href?.includes(EXTERNAL_ID))).toBe(false)
    })

    it('says where the id comes from, ALWAYS — never a lookup verdict', async () => {
      const { root } = await mountWithParent()

      const note = root.querySelector('.activity-detail__external-note')
      expect(note).not.toBeNull()
      expect(text(note!)).toContain('utfärdat av Skolverket')
      expect(text(note!)).toContain('Skolverkets öppna data')

      // The three retired verdicts.
      expect(text(root)).not.toContain('Aktiviteten hittades inte')
      expect(text(root)).not.toContain('systemet kan inte avgöra vilket')
      expect(root.querySelector('.activity-detail__missing')).toBeNull()
    })

    it('omits the section entirely when the record carries no parentActivity', async () => {
      getMock.mockResolvedValue(activity({ id: 'a2', teachers: undefined }))
      const { root } = await mountAt('a2')

      expect(text(root)).not.toContain('Aktivitets-id hos Skolverket')
      expect(activityLookupMock).not.toHaveBeenCalled()
    })
  })

  it('keeps the chips usable when a lookup fails: a quiet notice, no toast, no false "missing" marks', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        groups: [{ id: 'g1', displayName: 'Klass 7A' }],
        teachers: [{ duty: { id: 'd1' } }],
        organisation: { id: 'org-1' },
      }),
    )
    const failure = new ApiError(500, { code: 'X', message: 'Serverfel.' })
    orgLookupMock.mockRejectedValue(failure)
    groupLookupMock.mockRejectedValue(failure)
    dutyLookupMock.mockRejectedValue(failure)
    const { root } = await mountAt('a1')

    // The page still renders: own fields plus the group's embedded displayName.
    expect(h1(root)).toBe('Matematik 7A')
    expect(text(root)).toContain('Klass 7A')
    // A quiet inline notice, NOT a blocking error and NOT a toast.
    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('hittades inte')
    // Hop 1 failed, so hop 2 has no ids and is never issued.
    expect(personLookupMock).not.toHaveBeenCalled()
  })

  it('shows a content-shaped skeleton while the record is loading', async () => {
    const gate = deferred<Activity>()
    getMock.mockReturnValue(gate.promise)
    const { root } = await mountAt('a1', { flush: false })

    expect(root.querySelector('.activity-detail__skeleton')).not.toBeNull()
    expect(root.querySelector('h1')).toBeNull()

    gate.resolve(activity({ id: 'a1' }))
    await settle(harness.fixture)

    expect(root.querySelector('.activity-detail__skeleton')).toBeNull()
    expect(h1(root)).toBe('Matematik 7A')
  })

  it('offers a way back when the activity cannot be loaded', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Aktiviteten kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find(
      (b) => text(b).trim() === 'Tillbaka till aktiviteter',
    )
    expect(back).toBeTruthy()

    // A record that failed to load resolves to zero ids → ZERO lookups. (Asserted before the
    // click: clicking really navigates away from this page.)
    expect(orgLookupMock).not.toHaveBeenCalled()
    expect(groupLookupMock).not.toHaveBeenCalled()
    expect(dutyLookupMock).not.toHaveBeenCalled()
    expect(personLookupMock).not.toHaveBeenCalled()

    await click(back!)
    expect(router.url).toBe('/activities')
  })

  // REQ-UX-18: exactly ONE filled button per screen — "Redigera" (UC-ACT-04).
  it('renders exactly ONE primary button, the edit action, and navigates to activity-edit', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    const { root } = await mountAt('a1')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')

    await click(primaries[0])
    expect(router.url).toBe('/activities/a1/edit')
  })

  it('shows NO primary button when the activity could not be loaded', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('renders the read-only id and the meta timestamps', async () => {
    getMock.mockResolvedValue(activity({ id: 'a-42' }))
    const { root } = await mountAt('a-42')

    expect(text(root)).toContain('a-42')
    expect(text(root)).toContain('Metadata')
    // Both timestamps render as dates, not as the raw ISO strings.
    expect(text(root)).not.toContain('2024-06-01T09:30:00Z')
  })

  it('re-fetches when navigating between two activity details without unmounting', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1', displayName: 'Matematik 7A' }))
    const { root } = await mountAt('a1')
    expect(h1(root)).toBe('Matematik 7A')
    const instance = harness.routeDebugElement?.componentInstance

    getMock.mockResolvedValue(activity({ id: 'a2', displayName: 'Svenska 8B' }))
    await goTo('/activities/a2')

    expect(getMock).toHaveBeenCalledTimes(2)
    expect(h1(root)).toBe('Svenska 8B')
    // Re-expressed "without unmounting": the SAME component instance took the new id.
    expect(harness.routeDebugElement?.componentInstance).toBe(instance)
  })
})

describe('ActivityDetailView — delete (UC-ACT-05, typed confirmation)', () => {
  // An Activity HAS a `displayName`, so the gate is "type the name"; it arms even when every
  // reference lookup failed.
  const NAME = 'Matematik 7A'
  const DETAIL = () => activity({ id: 'a1', displayName: NAME })

  /** The header's quiet delete button (exact label; the dialog's confirm also says "Ta bort"). */
  function headerDelete(root: Element) {
    return [...root.querySelectorAll('.activity-detail__actions button')].find(
      (b) => text(b).trim() === 'Ta bort',
    )
  }
  /** The dialog's danger confirm. */
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Ta bort'),
    )
  }
  /** Text of the dialog ONLY — scoped so page copy can never satisfy an assertion. */
  function dialogText() {
    return text(body.querySelector('.app-dialog__content')!)
  }
  const dialogInput = () => body.querySelector<HTMLInputElement>('.app-dialog__content input')!

  async function openDialog(root: Element) {
    await click(headerDelete(root)!)
  }

  it('opens from a quiet (non-primary) "Ta bort", identifying the activity and warning that the delete propagates', async () => {
    getMock.mockResolvedValue(DETAIL())
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
    const { root } = await mountAt('a1')

    const del = headerDelete(root)
    expect(del).toBeTruthy()
    // Not primary-styled — the destructive emphasis lives inside the dialog.
    expect(del!.classList).not.toContain('app-button--primary')
    expect(del!.classList).toContain('app-button--secondary')

    await openDialog(root)

    expect(dialogText()).toContain('Ta bort aktiviteten?')
    // The BODY identifies the record: name plus the organisation as this page resolved it.
    expect(dialogText()).toContain(NAME)
    expect(dialogText()).toContain('Vasa skola')
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    // Warns that the delete propagates, without naming a reference that cannot dangle.
    expect(dialogText()).toContain('DeletedEntities')
    expect(dialogText()).toContain('prenumeranter')
    expect(dialogText()).not.toContain('överordnad aktivitet')
    expect(dialogText()).not.toContain('hängande referenser')
  })

  it('keeps the confirm disabled until the exact displayName is typed', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')
    await openDialog(root)

    const confirm = () => dangerConfirm()!

    // Initially disabled (empty input).
    expect(confirm().disabled).toBe(true)
    // Another activity's name never arms it.
    await setValue(dialogInput(), 'Svenska 8B')
    expect(confirm().disabled).toBe(true)
    // Neither does the id.
    await setValue(dialogInput(), 'a1')
    expect(confirm().disabled).toBe(true)
    // A prefix is not a match either.
    await setValue(dialogInput(), 'Matematik')
    expect(confirm().disabled).toBe(true)
    // Nor is trailing whitespace.
    await setValue(dialogInput(), `${NAME} `)
    expect(confirm().disabled).toBe(true)
    // The exact name arms it.
    await setValue(dialogInput(), NAME)
    expect(confirm().disabled).toBe(false)
  })

  it('matches case-sensitively, like every other typed-delete gate', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')
    await openDialog(root)

    const confirm = () => dangerConfirm()!

    await setValue(dialogInput(), 'matematik 7a')
    expect(confirm().disabled).toBe(true)
    await setValue(dialogInput(), 'MATEMATIK 7A')
    expect(confirm().disabled).toBe(true)
    await setValue(dialogInput(), NAME)
    expect(confirm().disabled).toBe(false)
  })

  it('confirms → ONE remove([{id}]) carrying an ObjectReference only', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await openDialog(root)
    await setValue(dialogInput(), NAME)
    await click(dangerConfirm()!)

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'a1' }])
    // ObjectReference only — no displayName, no groups, no teachers, no meta.
    expect(Object.keys(removeMock.mock.calls[0][0][0])).toEqual(['id'])
  })

  it('navigates to the activities list on 202, with a success toast', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await openDialog(root)
    await setValue(dialogInput(), NAME)
    await click(dangerConfirm()!)

    expect(router.url).toBe('/activities')
    const toasts = useToast().toasts()
    expect(toasts.some((toast) => toast.variant === 'success')).toBe(true)
    expect(toasts.some((toast) => toast.message === 'Aktiviteten togs bort')).toBe(true)
  })

  it('surfaces a failure, keeps the dialog open with the typed text, and does not navigate', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('a1')

    await openDialog(root)
    await setValue(dialogInput(), NAME)
    await click(dangerConfirm()!)

    // Error surfaced via performWrite/presentError toast.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    // Dialog still open, typed text preserved so the user can retry immediately.
    expect(dialogText()).toContain('Ta bort aktiviteten?')
    expect(dialogInput().value).toBe(NAME)
    expect(dangerConfirm()!.getAttribute('disabled')).toBeNull()
    // No navigation on failure (and no optimistic removal).
    expect(router.url).toBe('/activities/a1')
  })

  it('cancel makes no API call; reopening starts with an empty input', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')

    await openDialog(root)
    await setValue(dialogInput(), NAME)
    await click([...body.querySelectorAll('button')].find((b) => text(b).trim() === 'Avbryt')!)

    expect(removeMock).not.toHaveBeenCalled()

    // Reopen: input is empty again (nothing destructive persisted).
    await openDialog(root)
    expect(dialogInput().value).toBe('')
  })

  it('is armable when the reference lookups FAILED — the gate never depends on a resolved name', async () => {
    getMock.mockResolvedValue(DETAIL())
    const failure = new ApiError(500, { code: 'X', message: 'Serverfel.' })
    orgLookupMock.mockRejectedValue(failure)
    groupLookupMock.mockRejectedValue(failure)
    dutyLookupMock.mockRejectedValue(failure)
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('a1')

    await openDialog(root)
    // Degraded identification: the body falls back to the organisation id the chip shows.
    expect(dialogText()).toContain('org-1')

    // The name is still typeable, because it comes from the activity itself.
    await setValue(dialogInput(), NAME)
    expect(dangerConfirm()!.disabled).toBe(false)
    await click(dangerConfirm()!)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'a1' }])
  })

  it('still renders exactly ONE primary button (Redigera) with the delete affordance present', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
    expect(headerDelete(root)).toBeTruthy()

    // …and with the dialog open the count is STILL one: the gate adds NO filled button.
    await openDialog(root)
    expect(body.querySelectorAll('.app-dialog__content .app-button--primary')).toHaveLength(0)
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })
})

// The mandatory Related-logs panel (UC-MON-04 / REQ-REL-03): per-page contract assertions.
describe('ActivityDetailView — Related logs panel (UC-MON-04 / REQ-REL-03)', () => {
  it('is present and shows only the entries matching this activity', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    logListMock.mockResolvedValue(
      page<LogEntry>([
        {
          message: 'Okänd kurskod SV01',
          severityLevel: 'Warning',
          resourceType: 'Activity',
          resourceId: 'a1',
        },
        {
          message: 'annan aktivitet',
          severityLevel: 'Info',
          resourceType: 'Activity',
          resourceId: 'a2',
        },
        // A Group entry sharing this id: right id, wrong type.
        { message: 'fel typ', severityLevel: 'Info', resourceType: 'Group', resourceId: 'a1' },
      ]),
    )
    const { root } = await mountAt('a1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(text(root)).toContain('Okänd kurskod SV01')
    // Severity as icon + WORD, never colour alone (REQ-UX-17).
    expect(text(root.querySelector('.related-logs .app-badge')!).trim()).toBe('Varning')
    expect(text(root)).not.toContain('annan aktivitet')
    expect(text(root)).not.toContain('fel typ')
  })

  it('shows the explicit empty state when this activity has no entries', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    const { root } = await mountAt('a1')

    expect(text(root)).toContain('Inga relaterade loggposter')
  })

  it('keeps exactly one primary button with the panel present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    logListMock.mockResolvedValue(
      page<LogEntry>([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Activity', resourceId: 'a1' },
      ]),
    )
    const { root } = await mountAt('a1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0]).trim()).toBe('Redigera')
  })

  it('leaves the record fully rendered with a quiet notice and NO toast when /log fails', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    logListMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('a1')

    // The record is the page: identity, the reference sections and the edit action.
    expect(h1(root)).toBe('Matematik 7A')
    expect(text(root)).toContain('Grupper (1)')
    expect(text(root)).toContain('Lärare (1)')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(text(root)).toContain('Loggposterna kunde inte hämtas')
    expect(text(root)).not.toContain('Inga relaterade loggposter')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('offers the REQ-REL-03 "view all in Monitoring" link without adding a button', async () => {
    getMock.mockResolvedValue(activity({ id: 'a1' }))
    const { root } = await mountAt('a1')

    const link = root.querySelector('.related-logs__link')
    expect(link).not.toBeNull()
    // No ?tab= — the log tab is MonitoringView's default and carries no param.
    expect(link!.getAttribute('href')).toBe('/monitoring')
    // An <a>, not a button: the count is still exactly one, and the panel holds no button.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelector('.related-logs button')).toBeNull()
  })
})

// UC-INF-06 / REQ-UX-05 — the stale-response guard on the ACTIVITY fetch. The race comes from
// the reused component whose `id` input changes; a superseded fetch must not spend any of the
// four batch lookups either.
describe('ActivityDetailView — stale response guard (UC-INF-06 / REQ-UX-05)', () => {
  const A = () =>
    activity({
      id: 'a-1',
      displayName: 'Alfakursen',
      groups: [{ id: 'g-a' }],
      teachers: [{ duty: { id: 'd-a' } }],
      organisation: { id: 'org-a' },
    })
  const B = () =>
    activity({
      id: 'b-2',
      displayName: 'Betakursen',
      groups: [{ id: 'g-b' }],
      teachers: [{ duty: { id: 'd-b' } }],
      organisation: { id: 'org-b' },
    })

  /** Deferred answer per id: the test decides the order responses ARRIVE in. */
  function deferGet(answers: Record<string, Activity | Error>) {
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

  /**
   * Two settles: the record renders on the first, and only THEN do the panels it mounts
   * start (and answer) their own fetches (06 trap 3).
   */
  async function release(fn: (id: string) => void, id: string) {
    fn(id)
    await settle(harness.fixture)
    await settle(harness.fixture)
  }

  it('applies activity B and B’s breadcrumb when A’s response resolves LAST, and looks up only B’s references', async () => {
    const answer = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/activities/b-2')
    await release(answer, 'b-2')
    expect(h1(root)).toBe('Betakursen')

    await release(answer, 'a-1')

    expect(h1(root)).toBe('Betakursen')
    expect(text(root)).not.toContain('Alfakursen')
    // An Activity HAS a displayName, so the crumb is the record's own name — B's.
    expect(dynamicBreadcrumbLabel()()).toBe('Betakursen')
    // Only B's references were ever asked about: a superseded record starts no lookup.
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-b'] })
    expect(groupLookupMock).toHaveBeenCalledTimes(1)
    expect(groupLookupMock).toHaveBeenCalledWith({ ids: ['g-b'] })
    expect(dutyLookupMock).toHaveBeenCalledTimes(1)
    expect(dutyLookupMock).toHaveBeenCalledWith({ ids: ['d-b'] })
    // The guard changes WHICH response is applied, never how many requests are issued.
    expect(getMock).toHaveBeenCalledTimes(2)
  })

  it('a superseded REJECTION sets no failure and raises no toast', async () => {
    const answer = deferGet({
      'a-1': new ApiError(500, { code: 'X', message: 'Serverfel.' }),
      'b-2': B(),
    })
    const { root } = await mountAt('a-1')

    await goTo('/activities/b-2')
    await release(answer, 'b-2')

    await release(answer, 'a-1')

    expect(h1(root)).toBe('Betakursen')
    expect(text(root)).not.toContain('Aktiviteten kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('a superseded response does not clear the spinner while B is still in flight', async () => {
    const answer = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/activities/b-2')

    await release(answer, 'a-1')

    expect(root.querySelector('.activity-detail__skeleton')).not.toBeNull()
    expect(text(root)).not.toContain('Aktiviteten kunde inte hämtas')

    await release(answer, 'b-2')
    expect(root.querySelector('.activity-detail__skeleton')).toBeNull()
    expect(h1(root)).toBe('Betakursen')
  })
})

// D23 / UC-INF-74 phase 4b-i — this screen's OWN id surface: the control triad and the chips
// this view names by hand (it mounts NO RelatedEntitiesPanel). `parentActivity` is
// deliberately unnamed.
describe('ActivityDetailView — data-testid (D23 / UC-INF-74 phase 4b-i, UC-INF-80 item 1)', () => {
  const DETAIL = () => activity({ id: 'a1', displayName: 'Matematik NA21 HT26' })

  it('names the whole loaded screen, in document order', async () => {
    getMock.mockResolvedValue(DETAIL())
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Bergaskolan')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Matematik NA21')]))
    dutyLookupMock.mockResolvedValue(page([duty('d1', 'p1')]))
    personLookupMock.mockResolvedValue(page([person('p1', 'Greta', 'Andersson')]))
    logListMock.mockResolvedValue(
      page<LogEntry>([
        {
          message: 'ett fel',
          severityLevel: 'Error',
          resourceType: 'Activity',
          resourceId: 'a1',
        },
      ]),
    )
    const { root } = await mountAt('a1')

    // The ordered inventory is the tripwire.
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      'school-unit-row-org-1',
      'open-school-unit',
      'group-row-g1',
      'open-group',
      'teacher-row-d1',
      'open-teacher',
      'related-logs',
      'log-row',
      'related-logs-view-all',
    ])
    expect(text(root)).toContain('Matematik NA21')
    expect(text(root)).toContain('Greta Andersson')
    // The panel-shaped ids are the chips' own; a `<entity>-panel` here would mean a panel had
    // been added without its word being chosen.
    expect(testids(root).filter((id) => /-panel$|^open-|-row-/.test(id))).toEqual([
      'school-unit-row-org-1',
      'open-school-unit',
      'group-row-g1',
      'open-group',
      'teacher-row-d1',
      'open-teacher',
    ])
    // Nothing is addressed by its SLOT.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
  })

  it('drives the edit action through its id', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')

    expect(testid(root, 'edit').classList).toContain('app-button--primary')
    await click(testid(root, 'edit'))
    expect(router.url).toBe('/activities/a1/edit')
  })

  it('names the back action, and only it, in the not-found state', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    // `back` lives in a branch the loaded header can never share.
    expect(testids(root)).toEqual(['back'])
    await click(testid(root, 'back'))
    expect(router.url).toBe('/activities')
  })

  it('keeps the trigger unambiguous with the dialog it opened on screen', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('a1')

    await click(testid(root, 'delete'))

    // The trigger is `delete` and the gate's own buttons `delete-dialog-confirm/-cancel`.
    expect(testid(root, 'delete').classList).toContain('app-button--secondary')

    // Reached through <body>, then scoped to the dialog's own content element.
    const dialog = testid(body, 'delete-dialog')
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    // The typed gate is armed by id — for an Activity that is the record's own name.
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(true)
    await setValue(testid(dialog, 'delete-confirmation'), 'Matematik NA21 HT26')
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(false)
    expect(removeMock).not.toHaveBeenCalled()
  })

  // UC-INF-80 item 1 — the chips.
  it('names every chip after the RECORD it references, and reaches its link through it', async () => {
    getMock.mockResolvedValue(
      activity({
        id: 'a1',
        groups: [{ id: 'g1' }, { id: 'g2' }],
        teachers: [{ duty: { id: 'd1' } }, { duty: { id: 'd2' } }],
        organisation: { id: 'org-1' },
      }),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Bergaskolan')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A'), group('g2', 'Matte-grupp')]))
    dutyLookupMock.mockResolvedValue(page([duty('d1', 'p1'), duty('d2', 'p2')]))
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Greta', 'Andersson'), person('p2', 'Bertil', 'Berg')]),
    )
    const { root } = await mountAt('a1')

    // Each row carries the uuid; `testid()` throwing on a second element is the uniqueness
    // assertion.
    expect(text(testid(root, 'group-row-g2'))).toContain('Matte-grupp')
    expect(text(testid(root, 'teacher-row-d2'))).toContain('Bertil Berg')
    expect(text(testid(root, 'school-unit-row-org-1'))).toContain('Bergaskolan')

    // The controls inside stay BARE and are reached THROUGH the row.
    expect(testid(testid(root, 'group-row-g1'), 'open-group').getAttribute('href')).toBe(
      '/groups/g1',
    )
    // A teacher IS a duty, so the row's uuid and its link target are the DUTY's.
    expect(testid(testid(root, 'teacher-row-d1'), 'open-teacher').getAttribute('href')).toBe(
      '/duties/d1',
    )
    expect(testid(root, 'open-school-unit').getAttribute('href')).toBe('/organisations/org-1')
  })

  it('keeps the row id while the name lookup is still in flight, and adds the link when it lands', async () => {
    const gate = deferred<ListResponse<Group>>()
    getMock.mockResolvedValue(activity({ id: 'a1', groups: [{ id: 'g1' }], teachers: undefined }))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Bergaskolan')]))
    groupLookupMock.mockReturnValue(gate.promise)
    const { root } = await mountAt('a1')

    // The chip is on screen and identified, but the link is not rendered yet — the name
    // skeleton stands in its place, so `open-group` is legitimately absent.
    expect(testids(testid(root, 'group-row-g1'))).toEqual([])

    gate.resolve(page([group('g1', 'Klass 7A')]))
    await settle(harness.fixture)

    expect(testids(testid(root, 'group-row-g1'))).toEqual(['open-group'])
  })

  it('leaves the Skolverket parentActivity id UNNAMED — it is text, not a navigable row', async () => {
    const EXTERNAL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    getMock.mockResolvedValue(
      activity({ id: 'a1', teachers: undefined, parentActivity: { id: EXTERNAL_ID } }),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Bergaskolan')]))
    groupLookupMock.mockResolvedValue(page([group('g1', 'Klass 7A')]))
    const { root } = await mountAt('a1')

    // The value IS on screen…
    expect(text(root.querySelector('.activity-detail__external-id')!).trim()).toBe(EXTERNAL_ID)
    // …and nothing addresses it by id.
    expect(testids(root).some((id) => id.includes(EXTERNAL_ID))).toBe(false)
    expect(testids(root).some((id) => id.startsWith('parent-activity'))).toBe(false)
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      'school-unit-row-org-1',
      'open-school-unit',
      'group-row-g1',
      'open-group',
      'related-logs',
      'related-logs-view-all',
    ])
  })
})

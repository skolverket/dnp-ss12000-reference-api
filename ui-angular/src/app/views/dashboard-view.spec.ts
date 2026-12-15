import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, type Routes } from '@angular/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activities, duties, groups, organisations, persons } from '@/api'
import type { Activity, Duty, Group, ListResponse, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit/useToast'
import {
  clearReadinessSnapshot,
  READINESS_ISSUE_PREVIEW,
  READINESS_LOOKUP_BOUND,
  READINESS_MAX_PAGES,
  READINESS_PAGE_SIZE,
  READINESS_SCAN_BOUND,
} from '@/composables'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { DashboardView } from './dashboard-view'

// UC-X-02 — the readiness dashboard, the app's LANDING route (REQ-UX-10). Port of
// tests/DashboardView.spec.ts.
//
// The clients are SPIED here (`vi.mock('@/api')` is ignored by the Angular builder, 05 §5),
// unlike in useReadinessScan.spec, which stubs `fetch` and owns every wire assertion. What
// this file is about is the one thing the composable cannot enforce: that the screen never
// says something the scan did not establish.

function spyAll() {
  return {
    organisations: vi.spyOn(organisations, 'list'),
    persons: vi.spyOn(persons, 'list'),
    groups: vi.spyOn(groups, 'list'),
    duties: vi.spyOn(duties, 'list'),
    activities: vi.spyOn(activities, 'list'),
  }
}

let listMocks: ReturnType<typeof spyAll>
let lookupMock: ReturnType<typeof spyOnLookup>

function spyOnLookup() {
  return vi.spyOn(persons, 'lookup')
}

type Collection = keyof ReturnType<typeof spyAll>

const COLLECTIONS: Collection[] = ['organisations', 'persons', 'groups', 'duties', 'activities']

/**
 * The five spies are five DIFFERENT function types, so a helper taking one of them cannot be
 * written without either a generic per collection or a cast. It takes the collection's NAME
 * instead: the cast lives once, here, and every call site reads as prose.
 */
type Implementable = {
  mockImplementation: (fn: () => Promise<ListResponse<unknown>>) => unknown
  mockReset: () => unknown
}

const mockOf = (name: Collection) => listMocks[name] as unknown as Implementable

/** Serve these pages in cursor order; a non-final page carries a token. */
function feed(name: Collection, pages: unknown[][]) {
  let call = 0
  mockOf(name).mockImplementation(() => {
    const index = call
    call += 1
    return Promise.resolve({
      data: pages[index] ?? [],
      pageToken: index + 1 < pages.length ? `page-${index + 1}` : null,
    })
  })
}

/** A collection read to the end in one page. */
function single(name: Collection, items: unknown[]) {
  feed(name, [items])
}

/** Every call answers with this one response (Vue: `mockResolvedValue`). */
function always(name: Collection, response: ListResponse<unknown>) {
  mockOf(name).mockImplementation(() => Promise.resolve(response))
}

/** A collection with more pages than the bound — the scan stops short and says so. */
function truncated(name: Collection, item: () => unknown) {
  feed(
    name,
    Array.from({ length: READINESS_MAX_PAGES + 1 }, () => [item()]),
  )
}

/** A read that never settles — the screen must show a skeleton, not an empty state. */
function pending(name: Collection) {
  mockOf(name).mockImplementation(() => new Promise(() => {}))
}

/** A read that throws. */
function dead(name: Collection) {
  mockOf(name).mockImplementation(() => Promise.reject(new Error(`${name} down`)))
}

// --- fixtures ---------------------------------------------------------------

function organisation(id: string): Organisation {
  return { id, displayName: `Skola ${id}`, schoolUnitCode: `SU-${id}` }
}

function person(id: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    givenName: 'Anna',
    middleName: 'Maria',
    familyName: 'Andersson',
    eduPersonPrincipalNames: [`${id}@skola.se`],
    civicNo: { value: '197508121234' },
    ...overrides,
  }
}

function group(id: string, memberIds: string[] = []): Group {
  return {
    id,
    displayName: `Grupp ${id}`,
    groupType: 'Undervisning',
    organisation: { id: 'org-1' },
    groupMemberships: memberIds.length
      ? memberIds.map((personId) => ({ person: { id: personId } }))
      : undefined,
  }
}

function duty(id: string, personId?: string): Duty {
  return {
    id,
    person: personId ? { id: personId } : undefined,
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
  }
}

function activity(id: string, groupIds: string[] = ['g1']): Activity {
  return {
    id,
    displayName: `Aktivitet ${id}`,
    groups: groupIds.map((groupId) => ({ id: groupId })),
    organisation: { id: 'org-1' },
  }
}

// --- mounting ---------------------------------------------------------------

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: '', pathMatch: 'full', component: DashboardView },
  { path: 'quick-jump', component: Stub },
  { path: 'persons/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  { path: 'duties/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
]

/** Every fixture a test created, destroyed afterwards (Vue: `wrapper.unmount()`). */
const mounted: ComponentFixture<DashboardView>[] = []

/**
 * Mounted on its own (not through a router outlet), as the Vue spec mounted it; the router
 * is provided so `routerLink` renders real hrefs. Call it again after `unmount` for a REVISIT:
 * the readiness snapshot is module state and outlives the component, which is the point.
 */
async function mountDashboard() {
  const fixture = TestBed.createComponent(DashboardView)
  mounted.push(fixture)
  await settle(fixture)
  const root = fixture.nativeElement as HTMLElement
  return {
    root,
    fixture,
    unmount: () => fixture.destroy(),
    /** VTU `trigger('click')` + `flushPromises()`. */
    click: async (el: Element) => {
      ;(el as HTMLElement).click()
      await settle(fixture)
    },
  }
}

type Dashboard = Awaited<ReturnType<typeof mountDashboard>>

/** Everything the screen renders, as one string — what the honesty rules are read against. */
function text(wrapper: Dashboard): string {
  return wrapper.root.textContent ?? ''
}

const trimmed = (el: Element) => (el.textContent ?? '').trim()

function rowHrefs(wrapper: Dashboard): (string | null)[] {
  return [...wrapper.root.querySelectorAll('.dashboard__link')].map((link) =>
    link.getAttribute('href'),
  )
}

function sectionAt(wrapper: Dashboard, index: number): Element {
  return wrapper.root.querySelectorAll('.dashboard__flag')[index]
}

beforeEach(() => {
  TestBed.configureTestingModule({ providers: [provideRouter(routes)] })
  clearReadinessSnapshot()
  listMocks = spyAll()
  lookupMock = spyOnLookup()
  // Default: every collection is read to the end and is empty.
  for (const name of COLLECTIONS) single(name, [])
  lookupMock.mockResolvedValue({ data: [], pageToken: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.destroy()
  clearReadinessSnapshot()
})

describe('DashboardView (UC-X-02) — the landing screen', () => {
  it('renders the sv-SE heading and states its bound and its missing org scope up front', async () => {
    const wrapper = await mountDashboard()

    expect(trimmed(wrapper.root.querySelector('h1')!)).toBe('Provisioneringsöversikt')
    // The bound is a PREMISE of every number on the page, so it is shown always — not only
    // when a collection happened to be truncated.
    expect(text(wrapper)).toContain(`högst ${READINESS_SCAN_BOUND} poster per samling`)
    expect(text(wrapper)).toContain(`${READINESS_MAX_PAGES} sidor à ${READINESS_PAGE_SIZE}`)
    // UC-X-02 asks for "the selected organisation"; UC-AUTH-01 is not built and /persons has
    // no organisation filter, so the gap is stated rather than faked.
    expect(text(wrapper)).toContain('Kontrollen omfattar hela installationen')
  })

  it('shows a skeleton — never an empty state — while the first scan runs', async () => {
    // A never-resolving read: the screen must not claim there is nothing to fix before it
    // has looked (REQ-UX-20).
    for (const name of COLLECTIONS) pending(name)
    const wrapper = await mountDashboard()

    expect(wrapper.root.querySelector('.dashboard__skeleton')).not.toBeNull()
    expect(text(wrapper)).not.toContain('Ingen av de fyra kontrollerna')
    expect(wrapper.root.querySelectorAll('.dashboard__flag')).toHaveLength(0)
  })

  it('has EXACTLY ONE primary action, and mounts no dialog that could add a second', async () => {
    const wrapper = await mountDashboard()

    // REQ-UX-18. Asserted as the only BUTTON too, not just the only primary: every issue row
    // is a router link, so the deep links cost no action budget.
    expect(wrapper.root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(wrapper.root.querySelectorAll('button')).toHaveLength(1)
    expect(trimmed(wrapper.root.querySelector('.app-button--primary')!)).toBe('Sök igenom på nytt')
    // UC-INF-20 recorded that every one-primary test on this project asserts with dialogs
    // CLOSED. This screen has no dialog at all — asserted, here and in <body>.
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(0)
    expect(document.body.querySelectorAll('dialog')).toHaveLength(0)
    expect(wrapper.root.querySelectorAll('.app-dialog')).toHaveLength(0)
  })
})

describe('DashboardView (UC-X-02) — the honesty rules', () => {
  it('qualifies an all-clear: what was found, and what that does not mean', async () => {
    single('organisations', [organisation('o1')])
    single('persons', [
      person('p1', { enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }] }),
    ])

    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain('Ingen av de fyra kontrollerna hittade något bland de 2 poster')
    // The sentence that makes it not an all-clear. Its absence would be the whole bug.
    expect(text(wrapper)).toContain('Det är inget besked om att skolenheten är klar')
  })

  it('never claims "no issues" while a check was withheld by truncation', async () => {
    // /activities truncated → flag (a) is suppressed, because an unseen activity could be
    // the very one that covers a group.
    single('groups', [group('g1')])
    truncated('activities', () => activity('a1', ['gx']))

    const wrapper = await mountDashboard()

    expect(text(wrapper)).not.toContain('Ingen av de fyra kontrollerna')
    expect(text(wrapper)).toContain('Kontrollen visas inte')
    expect(text(wrapper)).toContain('lästes inte färdigt, och en ofullständig läsning')
    expect(text(wrapper)).toContain('aktiviteterna')
    // The suppressed section lists nothing, so no group is accused.
    expect(sectionAt(wrapper, 0).querySelectorAll('.dashboard__link')).toHaveLength(0)
  })

  it('never claims "no issues" when a collection could not be read at all', async () => {
    dead('activities')
    single('persons', [
      person('p1', { enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }] }),
    ])

    const wrapper = await mountDashboard()

    expect(text(wrapper)).not.toContain('Ingen av de fyra kontrollerna')
    expect(text(wrapper)).toContain('kunde inte hämtas, så svaret är okänt')
    // A dead endpoint must not blank the page: the tile says so in words, never as "0".
    expect(text(wrapper)).toContain('kunde inte hämtas')
    // …and no toast: this read runs unprompted on the landing route.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('says nothing at all when every collection failed', async () => {
    for (const name of COLLECTIONS) dead(name)

    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain('Ingen av samlingarna kunde läsas')
    expect(text(wrapper)).not.toContain('Ingen av de fyra kontrollerna')
    expect(wrapper.root.querySelectorAll('.dashboard__flag')).toHaveLength(0)
  })

  it('marks an under-reporting check partial and still shows what it found', async () => {
    // Only /groups truncated: the check can miss a group but cannot accuse an innocent one,
    // so it is shown with a caveat rather than suppressed.
    truncated('groups', () => group('g1'))

    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain('Ofullständig: grupperna lästes inte färdigt')
    expect(sectionAt(wrapper, 0).querySelectorAll('.dashboard__link')).toHaveLength(
      READINESS_MAX_PAGES,
    )
  })

  it('blames the reference cap on the cap, not on a collection it read to the end', async () => {
    // More references than flag (d) may resolve, with every collection read to the end. The
    // caveat has to name the CAP: the collections wording would be a false statement.
    single(
      'duties',
      Array.from({ length: READINESS_LOOKUP_BOUND + 1 }, (_, i) => duty(`d${i}`, `ghost-${i}`)),
    )

    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain(`kontrollen slår upp högst ${READINESS_LOOKUP_BOUND} person-id`)
    expect(text(wrapper)).not.toContain('lästes inte färdigt')
  })

  it("states each check's population rule, including the parentActivity caveat (C6/C7)", async () => {
    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain('Endast grupper av typen Undervisning kontrolleras')
    // The one thing flag (a) must never imply: that the link was verified.
    expect(text(wrapper)).toContain('Om id:t verkligen är ett prov hos Skolverket kan varken')
    expect(text(wrapper)).toContain('den som har en tjänstgöring är personal')
    expect(text(wrapper)).toContain('slås upp med POST /persons/lookup')
  })
})

describe('DashboardView (UC-X-02) — the issues list and its deep links', () => {
  it('deep-links every flagged record to the page where it is fixed', async () => {
    single('groups', [group('g1', ['ghost'])])
    single('activities', [activity('a1', ['g1'])])
    single('persons', [person('p1')])
    single('duties', [duty('d1', 'ghost')])
    // `ghost` resolves to nothing, so both its holders are flagged.
    lookupMock.mockResolvedValue({ data: [], pageToken: null })

    const wrapper = await mountDashboard()

    // (a) group, (b) activity, (c) person, (d) the duty and the group HOLDING the bad ref —
    // the missing person has no page to visit, so the row goes to the record to fix.
    expect(rowHrefs(wrapper)).toEqual([
      '/groups/g1',
      '/activities/a1',
      '/persons/p1',
      '/duties/d1',
      '/groups/g1',
    ])
    expect(text(wrapper)).toContain('saknad person ghost')
    expect(text(wrapper)).toContain('Tjänstgöring: Lärare')
    // A person row is named, with the EPPN as its qualifier — never a personnummer.
    expect(text(wrapper)).toContain('Anna Maria Andersson')
    expect(text(wrapper)).not.toContain('197508121234')
  })

  it('cuts the list at the preview limit and still states the real total', async () => {
    const many = Array.from({ length: READINESS_ISSUE_PREVIEW + 2 }, (_, i) => group(`g${i}`))
    single('groups', many)

    const wrapper = await mountDashboard()

    expect(sectionAt(wrapper, 0).querySelectorAll('.dashboard__link')).toHaveLength(
      READINESS_ISSUE_PREVIEW,
    )
    expect(text(wrapper)).toContain(`Visar de ${READINESS_ISSUE_PREVIEW} första av ${many.length}`)
    // The badge carries the full count, so the cut never hides the size of the problem.
    expect(trimmed(sectionAt(wrapper, 0).querySelector('.app-badge')!)).toBe(String(many.length))
  })

  it("names the scope in a check's empty state instead of clearing the record", async () => {
    // Both activities have teachers, so flag (b) finds nothing — but the sentence it shows
    // is about the two records that were read, not about the collection.
    single('activities', [
      { ...activity('a1'), teachers: [{ duty: { id: 'd1' } }] },
      { ...activity('a2'), teachers: [{ duty: { id: 'd2' } }] },
    ])

    const wrapper = await mountDashboard()

    expect(text(wrapper)).toContain('Alla de 2 lästa aktiviteterna har minst en lärare')
  })
})

describe('DashboardView (UC-X-02) — the quiet count tiles (§6.5)', () => {
  it('renders one tile per collection, with the number below the issues list', async () => {
    single('organisations', [organisation('o1'), organisation('o2')])

    const wrapper = await mountDashboard()

    expect(wrapper.root.querySelectorAll('.dashboard__tile')).toHaveLength(5)
    expect(wrapper.root.querySelector('.dashboard__tile')!.textContent).toContain('Skolenheter')
    expect(trimmed(wrapper.root.querySelector('.dashboard__tile-value')!)).toBe('2')
    // §6.5: the issues list LEADS. The tiles come after it in document order.
    const html = wrapper.root.innerHTML
    expect(html.indexOf('dashboard__issues')).toBeLessThan(html.indexOf('dashboard__counts'))
  })

  it('says "minst N" for a truncated read and "kunde inte hämtas" for a failed one', async () => {
    truncated('groups', () => group('g1'))
    dead('duties')

    const wrapper = await mountDashboard()

    const values = [...wrapper.root.querySelectorAll('.dashboard__tile-value')].map(trimmed)
    // groups is the third tile, duties the fourth (dependency order).
    expect(values[2]).toBe(`minst ${READINESS_MAX_PAGES}`)
    expect(values[3]).toBe('kunde inte hämtas')
    // And the tiles say what they are: records read, not records that exist.
    expect(text(wrapper)).toContain('inte hur många som finns')
  })
})

describe('DashboardView (UC-X-02) — the cached snapshot and the staleness probe', () => {
  it('shows the snapshot time and, on a revisit, that the snapshot is out of date', async () => {
    single('groups', [group('g1')])
    const first = await mountDashboard()
    expect(text(first)).toContain('Ögonblicksbild från')
    expect(text(first)).not.toContain('Något har ändrats')
    first.unmount()

    // The probe: one `limit=1` question per collection. One answer with a record in it is
    // enough to say "re-read" — it never recomputes a count.
    for (const name of COLLECTIONS) {
      mockOf(name).mockReset()
      always(name, { data: [], pageToken: null })
    }
    always('persons', { data: [person('new')], pageToken: null })

    const second = await mountDashboard()

    // UC-INF-33 narrowed this sentence: it no longer says "eller tagits bort", because the
    // probe no longer asks about deletions and must not imply a watch it does not keep.
    expect(text(second)).toContain('Något har ändrats sedan ögonblicksbilden togs')
    expect(text(second)).not.toContain('eller tagits bort')
    // The cached scan is still what is rendered — the probe re-scanned nothing.
    expect(rowHrefs(second)).toContain('/groups/g1')
  })

  // UC-INF-33 — the cost of dropping the probe's /deletedEntities question, made visible.
  it('says what the probe asked — and what it cannot see — when it finds no change', async () => {
    single('groups', [group('g1')])
    const first = await mountDashboard()
    // Straight after a scan the snapshot IS the current state, so there is nothing to
    // qualify and the line stays silent.
    expect(text(first)).not.toContain('Ingen post har skapats eller ändrats')
    first.unmount()

    const second = await mountDashboard()

    expect(text(second)).toContain('Ingen post har skapats eller ändrats sedan ögonblicksbilden')
    expect(text(second)).toContain('frågar inte om borttagningar')
    // And it is not dressed up as staleness: nothing is asking the user to re-scan.
    expect(text(second)).not.toContain('Något har ändrats')
  })

  it('does not claim the snapshot still holds when the probe itself failed', async () => {
    const first = await mountDashboard()
    first.unmount()
    for (const name of COLLECTIONS) dead(name)

    const second = await mountDashboard()

    expect(text(second)).toContain('Kunde inte kontrollera om ögonblicksbilden fortfarande stämmer')
    expect(text(second)).not.toContain('Något har ändrats')
  })

  it('re-scans on the one primary action', async () => {
    single('groups', [group('g1')])
    const wrapper = await mountDashboard()
    for (const name of COLLECTIONS) mockOf(name).mockReset()
    single('groups', [group('g1'), group('g2')])
    for (const name of ['organisations', 'persons', 'duties', 'activities'] as const) {
      single(name, [])
    }

    await wrapper.click(wrapper.root.querySelector('.app-button--primary')!)

    expect(rowHrefs(wrapper)).toEqual(['/groups/g1', '/groups/g2'])
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 4c).
//
// This screen opts into nothing: it renders no DataTable and no RelatedEntitiesPanel, so
// every id below is declared in the dashboard view itself. All four checks come out of ONE
// `@for`, so what is pinned here is that the one scheme really does serve all four.
// ---------------------------------------------------------------------------
describe('DashboardView data-testid (D23 / UC-INF-74 phase 4c)', () => {
  it('names every element a test drives, and nothing else', async () => {
    // One group that is both flagged by check (a) and holds a dangling member, so two of
    // the four sections have rows and the other two show their empty state.
    single('groups', [group('g1', ['ghost'])])

    const wrapper = await mountDashboard()

    // Exhaustive AND ordered, so it moves in both directions.
    expect(testids(wrapper.root)).toEqual([
      // UC-X-03's entry link, rendered unconditionally and therefore first.
      'open-quick-jump',
      'refresh',
      'flag-groups-without-test-activity',
      'issue-row',
      'open-issue',
      'flag-activities-without-teacher',
      'flag-empty',
      'flag-persons-without-enrolment-or-duty',
      'flag-empty',
      'flag-dangling-person-references',
      'issue-row',
      'open-issue',
      'count-school-units',
      'count-persons',
      'count-groups',
      'count-duties',
      'count-activities',
    ])
  })

  it('keys every issue row bare, in every check, and never by position', async () => {
    single('groups', [group('g1', ['ghost'])])
    single('activities', [activity('a1', ['g1'])])
    single('persons', [person('p1')])

    const wrapper = await mountDashboard()

    // The generated-index shape D23 forbids, in the NARROW form.
    expect(testids(wrapper.root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    // Bare and repeated, so it is ambiguous document-wide on purpose: the helper refuses
    // to hand back row 0 silently, which is what tells an author to scope first.
    expect(() => testid(wrapper.root, 'issue-row')).toThrow(/found 4/)
  })

  it('reaches one check’s rows through that check, and reads which record each is', async () => {
    single('groups', [group('g1', ['ghost'])])
    single('activities', [activity('a1', ['g1'])])

    const wrapper = await mountDashboard()

    // What a test author writes for "the activities check flags exactly a1".
    const activityFlag = testid(wrapper.root, 'flag-activities-without-teacher')
    const rows = [...activityFlag.querySelectorAll('[data-testid="issue-row"]')]
    expect(rows).toHaveLength(1)
    // The deep link is the row's identity, since the row id deliberately is not.
    expect(testid(rows[0], 'open-issue').getAttribute('href')).toBe('/activities/a1')

    // And the scope really scopes: the groups check's own row is not in there.
    expect(
      testid(testid(wrapper.root, 'flag-groups-without-test-activity'), 'open-issue').getAttribute(
        'href',
      ),
    ).toBe('/groups/g1')
  })

  it('cuts at the preview limit under one id, and says so under another', async () => {
    const many = Array.from({ length: READINESS_ISSUE_PREVIEW + 2 }, (_, i) => group(`g${i}`))
    single('groups', many)

    const wrapper = await mountDashboard()

    const flag = testid(wrapper.root, 'flag-groups-without-test-activity')
    expect(flag.querySelectorAll('[data-testid="issue-row"]')).toHaveLength(READINESS_ISSUE_PREVIEW)
    // The cut is stated, and the statement has a name of its own.
    expect(testid(flag, 'issue-preview').textContent).toContain(String(many.length))
    expect(flag.querySelectorAll('[data-testid="flag-empty"]')).toHaveLength(0)
  })

  it('names the withheld notice, which replaces the rows AND the empty state', async () => {
    // /activities truncated suppresses flag (a): the check is WITHHELD rather than partial.
    single('groups', [group('g1')])
    truncated('activities', () => activity('a1', ['gx']))

    const wrapper = await mountDashboard()

    const flag = testid(wrapper.root, 'flag-groups-without-test-activity')
    // Withheld means we did not look, so neither a row nor an "all clear" may render.
    expect(trimmed(testid(flag, 'withheld')).length).toBeGreaterThan(0)
    expect(flag.querySelectorAll('[data-testid="issue-row"]')).toHaveLength(0)
    expect(flag.querySelectorAll('[data-testid="flag-empty"]')).toHaveLength(0)
    // And the screen-level all-clear is withheld with it.
    expect(testids(wrapper.root)).not.toContain('no-issues')
  })

  it('separates the two under-reporting causes by name, not by position', async () => {
    single(
      'duties',
      Array.from({ length: READINESS_LOOKUP_BOUND + 1 }, (_, i) => duty(`d${i}`, `ghost-${i}`)),
    )

    const wrapper = await mountDashboard()

    const flag = testid(wrapper.root, 'flag-dangling-person-references')
    // The cap, and NOT the "a collection was not read to the end" wording.
    expect(testid(flag, 'partial-capped').textContent).toContain(String(READINESS_LOOKUP_BOUND))
    expect(flag.querySelectorAll('[data-testid="partial"]')).toHaveLength(0)
  })

  it('names the all-clear and the nothing-could-be-read state, and never both', async () => {
    // Default beforeEach: every collection read to the end and empty.
    const clear = await mountDashboard()
    expect(trimmed(testid(clear.root, 'no-issues')).length).toBeGreaterThan(0)
    expect(testids(clear.root)).not.toContain('all-failed')
    expect(testids(clear.root).filter((id) => id === 'flag-empty')).toHaveLength(4)
    clear.unmount()

    clearReadinessSnapshot()
    for (const name of COLLECTIONS) dead(name)
    const failed = await mountDashboard()

    expect(trimmed(testid(failed.root, 'all-failed')).length).toBeGreaterThan(0)
    // Nothing could be read, so there are no sections and no counts to name either.
    // UC-X-03's entry link survives that state deliberately.
    expect(testids(failed.root)).toEqual(['open-quick-jump', 'refresh', 'all-failed'])
  })

  it('names the staleness line only when the probe has something to say', async () => {
    single('groups', [group('g1')])
    const first = await mountDashboard()
    // Straight after a scan the snapshot IS current: `fresh` renders no span at all.
    expect(testids(first.root)).not.toContain('staleness')
    first.unmount()

    for (const name of COLLECTIONS) {
      mockOf(name).mockReset()
      always(name, { data: [], pageToken: null })
    }
    always('persons', { data: [person('new')], pageToken: null })
    const second = await mountDashboard()

    // One id for all three branches — they are an @if chain, so at most one renders and
    // WHICH one it is, is the text.
    expect(testid(second.root, 'staleness').textContent).toContain('Något har ändrats')
  })

  it('names each count tile by its collection, in the app’s dependency order', async () => {
    single('organisations', [organisation('o1'), organisation('o2')])
    truncated('groups', () => group('g1'))
    dead('duties')

    const wrapper = await mountDashboard()

    expect(trimmed(testid(wrapper.root, 'count-school-units'))).toBe('2')
    expect(trimmed(testid(wrapper.root, 'count-persons'))).toBe('0')
    // The honest words, not a number, for a read that stopped short or failed.
    expect(trimmed(testid(wrapper.root, 'count-groups'))).toBe(`minst ${READINESS_MAX_PAGES}`)
    expect(trimmed(testid(wrapper.root, 'count-duties'))).toBe('kunde inte hämtas')
  })

  it('re-scans from the refresh id alone — what a test author actually writes', async () => {
    single('groups', [group('g1')])
    const wrapper = await mountDashboard()
    for (const name of COLLECTIONS) mockOf(name).mockReset()
    single('groups', [group('g1'), group('g2')])
    for (const name of ['organisations', 'persons', 'duties', 'activities'] as const) {
      single(name, [])
    }

    await wrapper.click(testid(wrapper.root, 'refresh'))

    const hrefs = [
      ...testid(wrapper.root, 'flag-groups-without-test-activity').querySelectorAll(
        '[data-testid="open-issue"]',
      ),
    ].map((link) => link.getAttribute('href'))
    expect(hrefs).toEqual(['/groups/g1', '/groups/g2'])
  })
})

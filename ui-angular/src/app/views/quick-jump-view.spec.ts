import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, type Routes } from '@angular/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activities, duties, groups, persons } from '@/api'
import type { Activity, Duty, Group, ListResponse, Person } from '@/api'
import { matchesQuery, QUICK_JUMP_LIMIT } from '@/composables'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { QuickJumpView } from './quick-jump-view'

// UC-X-03 — the bounded cross-entity quick-jump. Port of tests/QuickJumpView.spec.ts.
//
// ⚠ WHAT THIS FILE IS REALLY GUARDING, and why the wire assertions come first.
//
// Only /persons declares text filters (`nameContains`, `civicNo`,
// `eduPersonPrincipalName`). /groups, /duties and /activities declare none. An UNDECLARED
// param is NOT rejected by this gateway: it is silently ignored, so the response is the
// UNFILTERED collection and nothing looks wrong. A quick-jump that sent `nameContains` to
// /groups would therefore present EVERY group in the database as a match.
//
// That failure is invisible to any test that only checks "did rows render". So the first
// describe asserts the exact params that reach the wire, and the matching tests below
// deliberately have the spies return the whole collection — exactly what the gateway does
// when a filter is ignored — and then assert that the SCREEN still shows no matches.
// (`vi.mock('@/api')` is ignored by the Angular builder, 05 §5: the client methods are spied.)

function spyAll() {
  return {
    persons: vi.spyOn(persons, 'list'),
    groups: vi.spyOn(groups, 'list'),
    duties: vi.spyOn(duties, 'list'),
    activities: vi.spyOn(activities, 'list'),
  }
}

let listMocks: ReturnType<typeof spyAll>

type Collection = keyof ReturnType<typeof spyAll>
const COLLECTIONS: Collection[] = ['persons', 'groups', 'duties', 'activities']

/** The four spies are four different function types; the cast lives once, here. */
type Implementable = { mockImplementation: (fn: () => Promise<ListResponse<unknown>>) => unknown }

const mockOf = (name: Collection) => listMocks[name] as unknown as Implementable

function answers(name: Collection, items: unknown[], pageToken: string | null = null) {
  mockOf(name).mockImplementation(() => Promise.resolve({ data: items, pageToken }))
}

function dead(name: Collection) {
  mockOf(name).mockImplementation(() => Promise.reject(new Error(`${name} down`)))
}

// --- fixtures ---------------------------------------------------------------

function person(id: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    givenName: 'Greta',
    familyName: 'Andersson',
    eduPersonPrincipalNames: [`${id}@skola.se`],
    civicNo: { value: '197508121234' },
    ...overrides,
  }
}

function group(id: string, displayName: string): Group {
  return { id, displayName, groupType: 'Klass', organisation: { id: 'org-1' } }
}

function duty(id: string): Duty {
  return { id, person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Lärare' }
}

function activity(id: string, displayName: string): Activity {
  return { id, displayName, groups: [{ id: 'g1' }], organisation: { id: 'org-1' } }
}

// --- mounting ---------------------------------------------------------------

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'quick-jump', component: QuickJumpView },
  { path: 'persons/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  { path: 'duties/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
]

let fixture: ComponentFixture<QuickJumpView>

/** Mounted on its own, as the Vue spec mounted it; the router gives `routerLink` its hrefs. */
async function mountQuickJump(): Promise<HTMLElement> {
  fixture = TestBed.createComponent(QuickJumpView)
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

/** VTU `setValue`: write the value, fire `input`, let Angular render. */
async function setValue(el: Element, value: string) {
  ;(el as HTMLInputElement).value = value
  el.dispatchEvent(new Event('input'))
  await settle(fixture)
}

/** VTU `form.trigger('submit')`, without the flush. */
function submit(wrapper: HTMLElement) {
  wrapper.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
}

/**
 * Type a query and submit.
 *
 * Submits the FORM rather than clicking `run-search`, as the Vue spec did. That the button
 * really is that form's submit control is asserted once, on its own, in the D23 block below.
 */
async function search(wrapper: HTMLElement, query: string) {
  await setValue(testid(wrapper, 'search-records'), query)
  submit(wrapper)
  await settle(fixture)
}

function text(el: Element): string {
  return el.textContent ?? ''
}

beforeEach(() => {
  TestBed.configureTestingModule({ providers: [provideRouter(routes)] })
  listMocks = spyAll()
  for (const name of COLLECTIONS) answers(name, [])
})

afterEach(() => {
  fixture?.destroy()
})

// ---------------------------------------------------------------------------
// The wire. Every param sent, asserted exactly — this is the test that stands
// between the feature and a silently unfiltered collection.
// ---------------------------------------------------------------------------
describe('QuickJumpView (UC-X-03) — what reaches the wire', () => {
  it('sends NO text filter to the three collections that declare none', async () => {
    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    // `{ limit }` and nothing else.
    for (const name of ['groups', 'duties', 'activities'] as const) {
      expect(listMocks[name]).toHaveBeenCalledTimes(1)
      expect(listMocks[name]).toHaveBeenCalledWith({ limit: QUICK_JUMP_LIMIT })
    }
  })

  it('searches persons SERVER-side, through the one §7.1 param the query maps to', async () => {
    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    expect(listMocks.persons).toHaveBeenCalledWith({
      limit: QUICK_JUMP_LIMIT,
      nameContains: 'Matematik',
    })
  })

  it('maps a civicNo-shaped and an EPPN-shaped query to their own declared params', async () => {
    const wrapper = await mountQuickJump()

    await search(wrapper, '197508121234')
    expect(listMocks.persons).toHaveBeenLastCalledWith({
      limit: QUICK_JUMP_LIMIT,
      civicNo: '197508121234',
    })

    await search(wrapper, 'greta@skola.se')
    expect(listMocks.persons).toHaveBeenLastCalledWith({
      limit: QUICK_JUMP_LIMIT,
      eduPersonPrincipalName: 'greta@skola.se',
    })
  })

  it('sends nothing at all for a blank query, and claims nothing', async () => {
    const wrapper = await mountQuickJump()
    await search(wrapper, '   ')

    for (const name of COLLECTIONS) expect(listMocks[name]).not.toHaveBeenCalled()
    // A blank box is "no search", never "a search that found nothing".
    expect(testids(wrapper)).not.toContain('results-for')
    expect(testids(wrapper)).not.toContain('no-matches-anywhere')
  })
})

// ---------------------------------------------------------------------------
// The honesty rules. The screen may never say more than it established.
// ---------------------------------------------------------------------------
describe('QuickJumpView (UC-X-03) — the honesty rules', () => {
  it('shows NO matches for a query the loaded records do not contain', async () => {
    // ⚠ THE CENTRAL CASE. The spies return the WHOLE collection for every call — which is
    // exactly what the gateway does when a filter it does not declare is ignored.
    answers('groups', [group('g1', 'Matematik NA21'), group('g2', 'Klass 7A')])
    answers('duties', [duty('d1')])
    answers('activities', [activity('a1', 'Matematik NA21 HT26')])
    answers('persons', [])

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Zzzzzzzz')

    for (const entity of COLLECTIONS) {
      const section = testid(wrapper, `matches-${entity}`)
      expect(section.querySelectorAll('[data-testid="open-record"]')).toHaveLength(0)
      expect(text(testid(section, 'no-matches')).trim().length).toBeGreaterThan(0)
    }
    // And the screen says what zero means, rather than leaving it to read as "missing".
    expect(text(testid(wrapper, 'no-matches-anywhere'))).toContain('Zzzzzzzz')
  })

  it('names the two scopes separately and never blends them', async () => {
    answers('persons', [person('p1')])
    answers('groups', [group('g1', 'Matematik NA21')])

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    // Persons are the SERVER's answer; the other three are a bounded client-side match.
    const server = testid(wrapper, 'server-scope')
    const loaded = testid(wrapper, 'loaded-scope')
    expect(server.querySelectorAll('[data-testid^="matches-"]')).toHaveLength(1)
    expect(testid(server, 'matches-persons')).toBeTruthy()
    expect(loaded.querySelectorAll('[data-testid^="matches-"]')).toHaveLength(3)
    for (const entity of ['groups', 'duties', 'activities'] as const) {
      expect(testid(loaded, `matches-${entity}`)).toBeTruthy()
    }

    // The bounded half carries the spec's own wording; the server half must not.
    expect(text(loaded)).toContain('bland de')
    expect(text(server)).toContain('Sökt på servern')
  })

  it('names WHICH person param the query became, since a digit query changes meaning', async () => {
    answers('persons', [person('p1')])
    const wrapper = await mountQuickJump()

    await search(wrapper, 'Andersson')
    expect(text(testid(wrapper, 'matches-persons'))).toContain('namn')

    await search(wrapper, '197508121234')
    expect(text(testid(wrapper, 'matches-persons'))).toContain('personnummer')
  })

  it('states the bound only when a pageToken proved more records exist', async () => {
    answers('groups', [group('g1', 'Matematik NA21')], 'more')
    answers('activities', [activity('a1', 'Matematik NA21 HT26')], null)

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    // /groups had another page, so a match may be missing; /activities did not.
    expect(
      text(testid(testid(wrapper, 'matches-groups'), 'bound-notice')).trim().length,
    ).toBeGreaterThan(0)
    expect(
      testid(wrapper, 'matches-activities').querySelectorAll('[data-testid="bound-notice"]'),
    ).toHaveLength(0)
  })

  it('replaces a failed section’s empty state, and withholds the screen-level all-clear', async () => {
    dead('groups')

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Zzzzzzzz')

    const failedSection = testid(wrapper, 'matches-groups')
    // We did not see the collection, so "no matches" is a claim we cannot make.
    expect(text(testid(failedSection, 'load-failed')).trim().length).toBeGreaterThan(0)
    expect(failedSection.querySelectorAll('[data-testid="no-matches"]')).toHaveLength(0)
    expect(failedSection.querySelectorAll('[data-testid="bound-notice"]')).toHaveLength(0)
    // …and "none of the four matched" would inherit that same false claim.
    expect(testids(wrapper)).not.toContain('no-matches-anywhere')
    // The three that answered still report their own empty windows.
    expect(testid(testid(wrapper, 'matches-duties'), 'no-matches')).toBeTruthy()
  })

  it('titles the results with the query that RAN, not with what the box holds now', async () => {
    answers('groups', [group('g1', 'Matematik NA21')])
    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    expect(text(testid(wrapper, 'results-for'))).toContain('Matematik')

    // Typing on without pressing must not re-title a result set it does not describe.
    await setValue(testid(wrapper, 'search-records'), 'Biologi')
    expect(text(testid(wrapper, 'results-for'))).toContain('Matematik')
    expect(text(testid(wrapper, 'results-for'))).not.toContain('Biologi')
  })

  it('matches a duty on its TRANSLATED role, the only text a duty carries', async () => {
    // A Duty has no displayName and its two references arrive as bare ids, so the role
    // label is the only thing there is to match on.
    answers('duties', [duty('d1')])

    const wrapper = await mountQuickJump()
    await search(wrapper, 'lärare')

    const section = testid(wrapper, 'matches-duties')
    expect(text(testid(section, 'open-record')).trim()).toBe('Lärare')
    // …and the screen says so, or an absent match reads as a defect.
    expect(text(section)).toContain('inget eget namn')
  })

  it('never renders a civicNo in a hit, however the person was found (REQ-UX-09)', async () => {
    answers('persons', [person('p1')])
    const wrapper = await mountQuickJump()
    await search(wrapper, '197508121234')

    const section = testid(wrapper, 'matches-persons')
    expect(text(section)).not.toContain('197508121234')
    expect(text(section)).toContain('p1@skola.se')
  })
})

// ---------------------------------------------------------------------------
// Deep links — UC-X-03's acceptance criterion.
// ---------------------------------------------------------------------------
describe('QuickJumpView (UC-X-03) — deep links', () => {
  it('links every hit straight to its detail page', async () => {
    answers('persons', [person('p1')])
    answers('groups', [group('g1', 'Matematik NA21')])
    answers('duties', [duty('d1')])
    answers('activities', [activity('a1', 'Matematik NA21 HT26')])

    const wrapper = await mountQuickJump()
    // Matches all four: the person by the server's answer, the duty by its role label,
    // the group and the activity by their display names.
    await search(wrapper, 'a')

    const href = (entity: string) =>
      testid(testid(wrapper, `matches-${entity}`), 'open-record').getAttribute('href')

    expect(href('persons')).toBe('/persons/p1')
    expect(href('groups')).toBe('/groups/g1')
    expect(href('duties')).toBe('/duties/d1')
    expect(href('activities')).toBe('/activities/a1')
  })
})

// ---------------------------------------------------------------------------
// REQ-UX-05 — a superseded answer must not land on a newer one.
// ---------------------------------------------------------------------------
describe('QuickJumpView (UC-X-03) — stale responses', () => {
  it('discards a slow answer that a later search has already replaced', async () => {
    let resolveFirst: ((value: ListResponse<unknown>) => void) | undefined
    let call = 0
    mockOf('groups').mockImplementation(() => {
      call += 1
      if (call === 1) return new Promise<ListResponse<unknown>>((r) => (resolveFirst = r))
      return Promise.resolve({ data: [group('g2', 'Biologi 1')], pageToken: null })
    })

    const wrapper = await mountQuickJump()

    await setValue(testid(wrapper, 'search-records'), 'Matematik')
    submit(wrapper)
    await setValue(testid(wrapper, 'search-records'), 'Biologi')
    submit(wrapper)
    await settle(fixture)

    // The second search has already painted. Now let the first one answer.
    resolveFirst?.({ data: [group('g1', 'Matematik NA21')], pageToken: null })
    await settle(fixture)

    expect(text(testid(wrapper, 'results-for'))).toContain('Biologi')
    expect(text(testid(testid(wrapper, 'matches-groups'), 'open-record')).trim()).toBe('Biologi 1')
  })
})

// ---------------------------------------------------------------------------
// `matchesQuery` — the one pure helper, unit-tested without a mount.
// ---------------------------------------------------------------------------
describe('matchesQuery', () => {
  it('matches case-insensitively on a substring', () => {
    expect(matchesQuery('Matematik NA21', 'matematik')).toBe(true)
    expect(matchesQuery('Matematik NA21', 'NA21')).toBe(true)
    expect(matchesQuery('Matematik NA21', 'na')).toBe(true)
  })

  it('does not match a query the text does not contain', () => {
    expect(matchesQuery('Matematik NA21', 'Zzzz')).toBe(false)
  })

  it('never matches on a blank needle — an empty query is not "everything"', () => {
    expect(matchesQuery('Matematik NA21', '')).toBe(false)
    expect(matchesQuery('Matematik NA21', '   ')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23). Exhaustive and ordered: the whole surface in one place.
// ---------------------------------------------------------------------------
describe('QuickJumpView data-testid (D23)', () => {
  it('names every element a test drives, and nothing else', async () => {
    answers('groups', [group('g1', 'Matematik NA21')])
    answers('duties', [duty('d1')])

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    expect(testids(wrapper)).toEqual([
      'search-records',
      'run-search',
      'results-for',
      // The server half: one section, empty because the mocked gateway matched nobody.
      'server-scope',
      'matches-persons',
      'no-matches',
      // The bounded half: three sections, one of which matched.
      'loaded-scope',
      'matches-groups',
      'group-row-g1',
      'open-record',
      'matches-duties',
      'no-matches',
      'matches-activities',
      'no-matches',
    ])
  })

  it('keys every hit by its RECORD id, never by position', async () => {
    answers('groups', [group('g1', 'Matematik NA21'), group('g2', 'Matematik 1a')])

    const wrapper = await mountQuickJump()
    await search(wrapper, 'Matematik')

    // The generated-index shape D23 forbids.
    expect(testids(wrapper).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    expect(testid(wrapper, 'group-row-g1')).toBeTruthy()
    expect(testid(wrapper, 'group-row-g2')).toBeTruthy()
  })

  it('leaves the result region unnamed until a search has actually run', async () => {
    const wrapper = await mountQuickJump()
    expect(testids(wrapper)).toEqual(['search-records', 'run-search'])
  })

  /**
   * The half `search()` above cannot assert, because it submits the form directly: that
   * `run-search` really is this form's submit control, and therefore that Enter in the box
   * — the whole gesture of a quick-jump — runs the search.
   */
  it('wires the one primary to the form as its submit control', async () => {
    const wrapper = await mountQuickJump()
    const button = testid(wrapper, 'run-search')

    expect(button.getAttribute('type')).toBe('submit')
    expect(button.classList).toContain('app-button--primary')
    expect(wrapper.querySelector('form')!.contains(button)).toBe(true)
    // REQ-UX-18: one primary on the screen, and it is this one.
    expect(wrapper.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })
})

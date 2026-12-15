import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, duties, organisations, persons } from '@/api'
import type { Duty, DutyListParams, DutyRole, ListResponse, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit'
import { i18n, t } from '@/i18n'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { DutyListView } from './duty-list-view'
import { userActions } from '../../../testing/helpers'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHODS are spied.
// `duties.list` backs the list; `persons.lookup` / `organisations.lookup` are the UC-DUT-01
// batch lookups (one call per entity type per PAGE). `get` is spied on both reference
// clients PURELY so the tests can prove it is never reached (the N+1 this screen must not
// have). `presentError` is left real — it just pushes a toast — so the tests can assert that
// a failed ENRICHMENT call does not toast.
let listMock: MockInstance<typeof duties.list>
let personLookupMock: MockInstance<typeof persons.lookup>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let personGetMock: MockInstance<typeof persons.get>
let orgGetMock: MockInstance<typeof organisations.get>

/** The 19 DutyRole literals, in contract order (the wire values, REQ-UX-13). */
const DUTY_ROLES: DutyRole[] = [
  'Rektor',
  'Lärare',
  'Förskollärare',
  'Barnskötare',
  'Bibliotekarie',
  'Lärarassistent',
  'Fritidspedagog',
  'Annan personal',
  'Studie- och yrkesvägledare',
  'Förstelärare',
  'Kurator',
  'Skolsköterska',
  'Skolläkare',
  'Skolpsykolog',
  'Speciallärare/specialpedagog',
  'Skoladministratör',
  'Övrig arbetsledning',
  'Övrig pedagogisk personal',
  'Förskolechef',
]

/** The ingest shape: references carrying NOTHING but the id (REQ-BE-02). */
function duty(overrides: Partial<Duty> & { id: string }): Duty {
  return {
    person: { id: 'p1' },
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    ...overrides,
  }
}

function person(id: string, givenName: string, familyName: string, civicNo?: string): Person {
  return {
    id,
    givenName,
    familyName,
    civicNo: { value: civicNo ?? '20120101-2380', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}

function organisation(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}

function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

/** Lookup mock that resolves every id it is asked about. */
function resolveAllPersons() {
  personLookupMock.mockImplementation(async (body) =>
    page((body.ids ?? []).map((id) => person(id, 'Given', id))),
  )
}
function resolveAllOrganisations() {
  orgLookupMock.mockImplementation(async (body) =>
    page((body.ids ?? []).map((id) => organisation(id, `Org ${id}`))),
  )
}

/** A promise whose settlement this test controls, to hold a lookup in flight. */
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
  { path: 'duties', component: DutyListView },
  { path: 'duties/new', component: Stub },
  { path: 'duties/:id', component: Stub },
]

let harness: RouterTestingHarness

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/duties')
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, router: TestBed.inject(Router) }
}

/** The params object of the Nth `duties.list` call. */
function callParams(n = 0): DutyListParams {
  return listMock.mock.calls[n][0] as DutyListParams
}

/** VTU's `text()` trims. */
const text = (el: Element) => (el.textContent ?? '').trim()
const rows = (root: Element) => [...root.querySelectorAll('tbody tr')]
const cells = (root: Element, row: number) => [...rows(root)[row].querySelectorAll('td')]
const buttons = (root: Element) => [...root.querySelectorAll('button')]
const loadMoreButton = (root: Element) => buttons(root).find((b) => text(b).includes('Hämta fler'))

const { click, setValue } = userActions(() => harness.fixture)

/**
 * Pick a dutyRole in the filter select, through its UI (Vue emitted SelectField's
 * `update:modelValue` directly): open the trigger, click the option with that label.
 */
async function chooseDutyRole(root: Element, label: string) {
  // A mouse PRESS opens the list (as in reka); a bare click only focuses the trigger.
  testid(root, 'filter-duty-role').dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
  )
  await settle(harness.fixture)
  const option = [...root.querySelectorAll('[role="option"]')].find((o) => text(o) === label)
  await click(option!)
}

beforeEach(() => {
  listMock = vi.spyOn(duties, 'list')
  // Default lookups resolve NOTHING, so tests that do not care about the reference
  // names exercise the degraded path (embedded name / id fallback).
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page([]))
  orgLookupMock = vi.spyOn(organisations, 'lookup').mockResolvedValue(page([]))
  personGetMock = vi.spyOn(persons, 'get')
  orgGetMock = vi.spyOn(organisations, 'get')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('DutyListView (UC-DUT-01 list)', () => {
  // THE ACCEPTANCE CRITERION: person, dutyAt and dutyRole per duty — none of which a
  // Duty carries as text, so all three come from the lookups + the label catalog.
  it('renders the person name, the organisation name and the dutyRole label per row', async () => {
    listMock.mockResolvedValue(
      page([duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Rektor' })]),
    )
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    const row = cells(root, 0)
    expect(text(row[0])).toBe('Anna Andersson')
    expect(text(row[1])).toBe('Vasa skola')
    // The localised role label, not the raw enum literal path.
    expect(text(row[2])).toBe('Rektor')
    // The modified date renders (locale date derived from meta.modified).
    expect(text(row[3]).length).toBeGreaterThan(0)
  })

  // UC-INF-45 — the same cell, for a role the catalogs do not list (dutyRole has no enum
  // in duty.schema.json; the cast records that `Duty['dutyRole']` claims more than the
  // contract does).
  it('renders an UNKNOWN dutyRole as the raw wire value, never the key path', async () => {
    listMock.mockResolvedValue(
      page([
        duty({
          id: 'd1',
          person: { id: 'p1' },
          dutyAt: { id: 'org-1' },
          dutyRole: 'Teacher' as Duty['dutyRole'],
        }),
      ]),
    )
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    expect(text(cells(root, 0)[2])).toBe('Teacher')
    expect(root.innerHTML).not.toContain('duties.dutyRole')
  })

  // The lookup result is NOT 1:1 with the request: the endpoint silently omits ids
  // it cannot resolve (a person/organisation that was deleted).
  it('marks a reference the lookup was asked about but did not return', async () => {
    listMock.mockResolvedValue(
      page([
        duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
        duty({ id: 'd2', person: { id: 'gone' }, dutyAt: { id: 'org-gone' } }),
      ]),
    )
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    const resolved = cells(root, 0)
    expect(text(resolved[0])).toBe('Anna Andersson')
    expect(text(resolved[1])).toBe('Vasa skola')

    // The omitted ids are marked — never blank, never passing for an ordinary
    // reference — and the row is otherwise intact.
    const dangling = cells(root, 1)
    expect(text(dangling[0])).toBe('gone (hittades inte)')
    expect(text(dangling[1])).toBe('org-gone (hittades inte)')
    expect(text(dangling[2])).toBe('Lärare')
  })

  // The reference lookups run AFTER the rows are applied, so real rows are on screen while
  // the names are still in flight. Those cells must not show the raw UUID.
  it('shows a quiet placeholder instead of the raw id while a lookup is in flight', async () => {
    listMock.mockResolvedValue(
      page([
        duty({ id: 'd1', person: { id: 'p-uuid-1' }, dutyAt: { id: 'org-uuid-1' } }),
        // This one already carries an embedded name (the expose read path expanded
        // it), so it must render the name at once and NEVER flicker into a placeholder.
        duty({
          id: 'd2',
          person: { id: 'p-uuid-2', displayName: 'Bertil Berg' },
          dutyAt: { id: 'org-uuid-1' },
        }),
      ]),
    )
    const personGate = deferred<ListResponse<Person>>()
    const orgGate = deferred<ListResponse<Organisation>>()
    personLookupMock.mockReturnValue(personGate.promise)
    orgLookupMock.mockReturnValue(orgGate.promise)

    // Rows are applied and rendered; both lookups are still outstanding.
    const { root } = await mountView()

    const pendingCells = cells(root, 0)
    expect(text(pendingCells[0])).toBe('Hämtar…')
    expect(text(pendingCells[1])).toBe('Hämtar…')
    // THE POINT of the fix: no UUID ever reaches the reader.
    expect(text(root)).not.toContain('p-uuid-1')
    expect(text(root)).not.toContain('org-uuid-1')
    // The already-named reference is unaffected — no placeholder over a known name.
    expect(text(cells(root, 1)[0])).toBe('Bertil Berg')

    personGate.resolve(page([person('p-uuid-1', 'Anna', 'Andersson')]))
    orgGate.resolve(page([organisation('org-uuid-1', 'Vasa skola')]))
    await settle(harness.fixture)

    // Resolved: the placeholder is gone and the names are in place.
    const resolvedCells = cells(root, 0)
    expect(text(resolvedCells[0])).toBe('Anna Andersson')
    expect(text(resolvedCells[1])).toBe('Vasa skola')
    expect(text(root)).not.toContain('Hämtar…')
  })

  // A FAILED lookup is not a pending one: once nothing is in flight the id fallback
  // is the honest thing to show, and the page-level notice explains why.
  it('falls back to the id (not the placeholder) once a lookup has failed', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1', person: { id: 'p-uuid-1' } })]))
    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountView()

    expect(text(cells(root, 0)[0])).toBe('p-uuid-1')
    expect(text(root)).not.toContain('Hämtar…')
    expect(text(root)).toContain('Namnen kunde inte hämtas')
  })

  it('renders an em dash for a duty with no person (person is optional on a Duty)', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1', person: undefined })]))
    resolveAllOrganisations()
    const { root } = await mountView()

    expect(text(cells(root, 0)[0])).toBe('—')
    // No person id on the page → NO persons.lookup at all.
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
  })

  // -------------------------------------------------------------------------
  // THE CORE of UC-DUT-01: exactly TWO lookups for a whole page, whatever N is.
  // -------------------------------------------------------------------------
  it('issues exactly ONE persons.lookup and ONE organisations.lookup for a page of 20 duties, and NO per-row GET', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) =>
      duty({
        id: `d${i + 1}`,
        person: { id: `p${i + 1}` },
        // Two organisations across twenty rows: the ids are de-duplicated.
        dutyAt: { id: i < 10 ? 'org-1' : 'org-2' },
      }),
    )
    listMock.mockResolvedValue(page(twenty))
    resolveAllPersons()
    resolveAllOrganisations()
    const { root } = await mountView()

    // THREE calls for the whole page — GET /duties + the two batch lookups — constant in N.
    expect(listMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({
      ids: Array.from({ length: 20 }, (_, i) => `p${i + 1}`),
    })
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1', 'org-2'] })

    // The N+1 this screen must not have: not a single per-row reference GET.
    expect(personGetMock).not.toHaveBeenCalled()
    expect(orgGetMock).not.toHaveBeenCalled()
    expect(rows(root)).toHaveLength(20)
  })

  it('load-more looks up ONLY the new page ids, and the speculative prefetch looks up nothing', async () => {
    const page1 = [
      duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
      duty({ id: 'd2', person: { id: 'p2' }, dutyAt: { id: 'org-1' } }),
    ]
    const page2 = [
      duty({ id: 'd3', person: { id: 'p3' }, dutyAt: { id: 'org-2' } }),
      // Already-resolved references, deliberately repeated on page 2.
      duty({ id: 'd4', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
    ]
    listMock
      .mockResolvedValueOnce(page(page1, 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page(page2, null)) // prefetch of page 2
    resolveAllPersons()
    resolveAllOrganisations()
    const { root } = await mountView()

    // Page 2 was already FETCHED (prefetch) but is not on screen, so it bought no lookups.
    expect(listMock).toHaveBeenCalledTimes(2)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1', 'p2'] })
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1'] })

    await click(loadMoreButton(root)!)

    // ONE more call per entity type, carrying ONLY what page 2 adds.
    expect(personLookupMock).toHaveBeenCalledTimes(2)
    expect(orgLookupMock).toHaveBeenCalledTimes(2)
    expect(personLookupMock.mock.calls[1][0]).toEqual({ ids: ['p3'] })
    expect(orgLookupMock.mock.calls[1][0]).toEqual({ ids: ['org-2'] })
    expect(rows(root)).toHaveLength(4)
  })

  it('sends dutyRole as a SINGLE value (not an array) and resets paging when the filter changes', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
    const { root } = await mountView()
    listMock.mockClear()

    // The one filter select, driven through its own UI.
    await chooseDutyRole(root, 'Lärare')

    expect(listMock).toHaveBeenCalledTimes(1)
    // §7.1: a scalar for /duties — NOT the repeated array /groups uses for groupType.
    expect(callParams(0).dutyRole).toBe('Lärare')
    expect(Array.isArray(callParams(0).dutyRole)).toBe(false)
    // Changing the filter resets paging: no pageToken carried into the query.
    expect(callParams(0).pageToken).toBeUndefined()
  })

  it('clearing the dutyRole filter restores the unfiltered list', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
    const { root } = await mountView()

    await chooseDutyRole(root, 'Lärare')

    listMock.mockClear()
    const clear = buttons(root).find((b) => text(b) === 'Rensa filter')
    expect(clear).toBeTruthy()
    await click(clear!)

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(callParams(0).dutyRole).toBeUndefined()
  })

  it('sends ONLY { pageToken } on token-bearing fetches (shared core regression)', async () => {
    listMock
      .mockResolvedValueOnce(page([duty({ id: 'd1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([duty({ id: 'd2' })], 'CURSOR-3')) // prefetch of page 2
      .mockResolvedValueOnce(page([duty({ id: 'd3' })], null)) // prefetch after load-more
    const { root } = await mountView()

    // The first-page fetch sends the full param set…
    expect(callParams(0).limit).toBe(50)
    // …and the prefetch of page 2 sends ONLY { pageToken }.
    expect(Object.keys(callParams(1))).toEqual(['pageToken'])
    expect(callParams(1).pageToken).toBe('CURSOR-2')

    await click(loadMoreButton(root)!)

    expect(Object.keys(callParams(2))).toEqual(['pageToken'])
    expect(callParams(2).pageToken).toBe('CURSOR-3')
  })

  // A token-bearing fetch must stay token-ONLY even when a dutyRole filter is on the query
  // (the gateway 400s `pageToken` combined with a filter). A sort is not part of the query
  // at all (UC-INF-09), so the click here proves it never leaks into one.
  it('keeps token-bearing fetches token-only with a dutyRole filter AND a sort active', async () => {
    listMock.mockImplementation(async (params) => {
      const p = (params ?? {}) as DutyListParams
      if (p.pageToken === 'CURSOR-2') return page([duty({ id: 'd2' })], 'CURSOR-3')
      if (p.pageToken === 'CURSOR-3') return page([duty({ id: 'd3' })], null)
      return page([duty({ id: 'd1' })], 'CURSOR-2')
    })
    const { root } = await mountView()

    // Put a server-side filter and a (client-side) sort on the live query.
    await chooseDutyRole(root, 'Lärare')
    await click(root.querySelectorAll('thead button')[0])

    // The filter re-query IS a first-page fetch, so it legitimately carries the
    // filter and the limit — and never a `sortkey`, which the gateway ignores.
    const fresh = callParams(listMock.mock.calls.length - 2)
    expect(fresh.dutyRole).toBe('Lärare')
    expect(fresh.sortkey).toBeUndefined()
    expect(fresh.limit).toBe(50)

    listMock.mockClear()
    await click(loadMoreButton(root)!)

    // Every subsequent token-bearing call carries the token and NOTHING else.
    expect(listMock.mock.calls.length).toBeGreaterThan(0)
    for (const [params] of listMock.mock.calls) {
      expect(Object.keys((params ?? {}) as DutyListParams)).toEqual(['pageToken'])
    }
  })

  it('keeps the rows usable when a lookup fails: id fallback, a quiet notice, no toast', async () => {
    listMock.mockResolvedValue(
      page([
        duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Rektor' }),
        // A reference the EXPOSE read path did expand: step 2 of the precedence
        // still carries this row even with the lookup down.
        duty({ id: 'd2', person: { id: 'p2', displayName: 'Bertil Berg' } }),
      ]),
    )
    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountView()

    // The row still renders, degraded to the ids, and the role label is unaffected.
    const row = cells(root, 0)
    expect(text(row[0])).toBe('p1')
    expect(text(row[1])).toBe('org-1')
    expect(text(row[2])).toBe('Rektor')
    expect(text(cells(root, 1)[0])).toBe('Bertil Berg')

    // A quiet inline notice, NOT a blocking error and NOT a toast.
    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('hittades inte')
  })

  // REQ-UX-09: the lookup returns FULL Person records (civicNo included). Whatever
  // this list chooses to show, the raw personnummer must never reach the DOM.
  it('never renders a raw civicNo, even though the lookup returns full Person records', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1', person: { id: 'p1' } })]))
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson', '19750812-9876')]))
    const { root } = await mountView()

    // Angular's style-scope attributes (`_ngcontent-a-c3332987606`) are hashes, not data: one
    // of them happens to contain "9876", so they are stripped before the digit check.
    const html = root.innerHTML.replace(/ _ng(content|host)-[\w-]+=""/g, '')
    expect(html).toContain('Anna Andersson')
    expect(html).not.toContain('19750812-9876')
    expect(html).not.toContain('9876')
  })

  it('navigates to /duties/:id on row click', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd42' })]))
    const { root, router } = await mountView()

    // The click lands on the <tr> itself: the row-click path. Route names do not exist in
    // Angular, so the outcome (the URL) is asserted.
    await click(root.querySelector('tbody tr')!)

    expect(router.url).toBe('/duties/d42')
  })

  it('filters loaded rows client-side over the resolved names, without any extra API call', async () => {
    listMock.mockResolvedValue(
      page([
        duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
        duty({ id: 'd2', person: { id: 'p2' }, dutyAt: { id: 'org-1' } }),
      ]),
    )
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p2', 'Bertil', 'Berg')]),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    await setValue(root.querySelector('input[type="text"]')!, 'bertil')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('Bertil Berg')
    expect(text(root)).not.toContain('Anna Andersson')
    // No network call for the client-side filter — of any kind.
    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
  })

  it('shows the empty state when there are no duties and no filter', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga tjänstgöringar ännu')
    // An empty page has no ids → no lookups at all.
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).not.toHaveBeenCalled()
  })

  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state. BOTH
  // directions, or the pair proves nothing.
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(text(root)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(root)).not.toContain('Inga tjänstgöringar ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(buttons(root).some((b) => text(b) === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga tjänstgöringar ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()
    expect(root.querySelector('.duty-list')).not.toBeNull()
  })

  // UC-INF-09 — sorting is CLIENT-SIDE (decision D1): the two REFERENCE columns sort by
  // the resolved LABEL the row shows, never by the reference id.
  describe('client-side sorting (UC-INF-09 / D1)', () => {
    function column(root: Element, index: number) {
      return rows(root).map((row) => text(row.querySelectorAll('td')[index]))
    }

    it('offers person, dutyAt and meta.modified as sortable (dutyRole has its own filter)', async () => {
      listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
      const { root } = await mountView()
      expect(root.querySelectorAll('thead button')).toHaveLength(3)
    })

    it('sorts the person column by the RESOLVED NAME, not the id, without a re-query', async () => {
      // The ids sort in the OPPOSITE order to the names they resolve to.
      listMock.mockResolvedValue(
        page([
          duty({ id: 'd1', person: { id: 'p-aaa' }, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd2', person: { id: 'p-zzz' }, dutyAt: { id: 'org-1' } }),
        ]),
      )
      personLookupMock.mockResolvedValue(
        page([person('p-aaa', 'Örjan', 'Öberg'), person('p-zzz', 'Anna', 'Andersson')]),
      )
      orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length
      const lookupsAfterLoad = personLookupMock.mock.calls.length

      const header = () => root.querySelectorAll('thead button')[0]
      await click(header())
      expect(column(root, 0)).toEqual(['Anna Andersson', 'Örjan Öberg'])

      await click(header())
      expect(column(root, 0)).toEqual(['Örjan Öberg', 'Anna Andersson'])

      // Neither the list nor the batch lookups were re-issued.
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
      expect(personLookupMock.mock.calls.length).toBe(lookupsAfterLoad)
      for (const [params] of listMock.mock.calls) {
        expect((params as DutyListParams | undefined)?.sortkey).toBeUndefined()
      }
    })

    it('sorts the dutyAt column by the resolved organisation name, å/ä/ö after z', async () => {
      listMock.mockResolvedValue(
        page([
          duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd2', person: { id: 'p1' }, dutyAt: { id: 'org-2' } }),
          duty({ id: 'd3', person: { id: 'p1' }, dutyAt: { id: 'org-3' } }),
        ]),
      )
      personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
      orgLookupMock.mockResolvedValue(
        page([
          organisation('org-1', 'Ängströmskolan'),
          organisation('org-2', 'Zetterbergsskolan'),
          organisation('org-3', 'Åkessonskolan'),
        ]),
      )
      const { root } = await mountView()

      await click(root.querySelectorAll('thead button')[1])

      expect(column(root, 1)).toEqual(['Zetterbergsskolan', 'Åkessonskolan', 'Ängströmskolan'])
    })

    it('sorts a duty with NO person last, in both directions, never as "undefined"', async () => {
      listMock.mockResolvedValue(
        page([
          duty({ id: 'd1', person: undefined, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd2', person: { id: 'p-z' }, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd3', person: { id: 'p-a' }, dutyAt: { id: 'org-1' } }),
        ]),
      )
      personLookupMock.mockResolvedValue(
        page([person('p-z', 'Örjan', 'Öberg'), person('p-a', 'Anna', 'Andersson')]),
      )
      orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
      const { root } = await mountView()

      const header = () => root.querySelectorAll('thead button')[0]
      await click(header())
      expect(column(root, 0)).toEqual(['Anna Andersson', 'Örjan Öberg', '—'])

      await click(header())
      expect(column(root, 0)).toEqual(['Örjan Öberg', 'Anna Andersson', '—'])

      expect(text(root)).not.toContain('undefined')
    })

    it('applies the text filter first and the sort second (both, composed)', async () => {
      listMock.mockResolvedValue(
        page([
          duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd2', person: { id: 'p2' }, dutyAt: { id: 'org-1' } }),
          duty({ id: 'd3', person: { id: 'p3' }, dutyAt: { id: 'org-1' } }),
        ]),
      )
      personLookupMock.mockResolvedValue(
        page([
          person('p1', 'Bertil', 'Berg'),
          person('p2', 'Anna', 'Andersson'),
          person('p3', 'Cecilia', 'Berg'),
        ]),
      )
      orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      await setValue(root.querySelector('input[type="text"]')!, 'berg')
      await click(root.querySelectorAll('thead button')[0])

      expect(column(root, 0)).toEqual(['Bertil Berg', 'Cecilia Berg'])
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    })

    it('states the sort scope while pages remain, and drops it once everything is loaded', async () => {
      listMock
        .mockResolvedValueOnce(page([duty({ id: 'd1' })], 'CURSOR-2')) // initial load
        .mockResolvedValueOnce(page([duty({ id: 'd2' })], null)) // prefetch of page 2
      const { root } = await mountView()

      expect(text(root)).toContain('Sorterar hämtade rader')

      await click(loadMoreButton(root)!)

      expect(text(root)).not.toContain('Sorterar hämtade rader')
    })
  })

  // REQ-UX-18: exactly one filled button per screen — in the header when rows exist, in
  // the empty state when they do not, never both.
  describe('create action (UC-DUT-02 integration)', () => {
    it('shows exactly one primary button (the header create action) when rows exist', async () => {
      listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
      const { root } = await mountView()

      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0])).toBe('Ny tjänstgöring')
    })

    it('the header create button navigates to the create route', async () => {
      listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
      const { root, router } = await mountView()

      const create = buttons(root).find((b) => text(b) === 'Ny tjänstgöring')
      await click(create!)

      expect(router.url).toBe('/duties/new')
    })

    it('offers the create action in the empty state (and still exactly one primary)', async () => {
      listMock.mockResolvedValue(page([], null))
      const { root, router } = await mountView()

      expect(text(root)).toContain('Inga tjänstgöringar ännu')
      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0])).toBe('Ny tjänstgöring')

      await click(primaries[0])
      expect(router.url).toBe('/duties/new')
    })
  })

  // The DutyRole literals are the WIRE values and 5 of the 19 contain a space or a slash.
  // They are used verbatim as i18n keys, so this pins that every one of them actually
  // RESOLVES in both catalogs rather than falling back to the key itself.
  it('has a dutyRole label for all 19 literals in both catalogs', () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const role of DUTY_ROLES) {
        const key = `duties.dutyRole.${role}`
        const label = t(key)
        expect(label).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
    i18n.locale.set('sv-SE')
  })
})

// ---------------------------------------------------------------------------
// D23 / UC-INF-74 phase 1 — THIS VIEW'S OWN data-testid surface. Four of the five are
// CONDITIONAL, so each is asserted in a state where its element really renders, and
// `create-duty` in BOTH of its mutually exclusive sites. `testid()` throws unless
// exactly one element carries the id.
// ---------------------------------------------------------------------------
describe('DutyListView data-testid (D23 / UC-INF-74 phase 1)', () => {
  it('carries create-duty on the HEADER button while rows exist', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
    const { root } = await mountView()

    // PRECONDITION: this is the non-empty state, so it is the HEADER site of the two.
    expect(root.querySelector('.empty-state')).toBeNull()

    const create = testid(root, 'create-duty')
    expect(create.tagName).toBe('BUTTON')
    expect(create.classList).toContain('app-button--primary')
    expect(
      root.querySelector('.duty-list__header')!.querySelector('[data-testid="create-duty"]'),
    ).not.toBeNull()
  })

  it('carries create-duty on the EMPTY-STATE action when no duties exist', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    // PRECONDITION: the other of the two mutually exclusive sites is the live one.
    expect(root.querySelector('.empty-state')).not.toBeNull()
    expect(root.querySelector('.duty-list__header button')).toBeNull()

    const create = testid(root, 'create-duty')
    expect(create.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.empty-state__action')!.querySelector('[data-testid="create-duty"]'),
    ).not.toBeNull()
  })

  it('carries filter-text on the text INPUT and filter-duty-role on the select TRIGGER', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
    const { root } = await mountView()

    const textInput = testid(root, 'filter-text')
    expect(textInput.tagName).toBe('INPUT')
    expect(textInput.getAttribute('type')).toBe('text')

    // The id must be on the combobox button a test would click — not on the FormField
    // wrapper around it.
    const dutyRole = testid(root, 'filter-duty-role')
    expect(dutyRole.tagName).toBe('BUTTON')
    expect(dutyRole.getAttribute('role')).toBe('combobox')
  })

  it('carries clear-filters on the button that only exists once a filter is active', async () => {
    listMock.mockResolvedValue(page([duty({ id: 'd1' })], null))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    // The state that makes the assertion below mean anything: no filter, no button.
    expect(root.querySelector('[data-testid="clear-filters"]')).toBeNull()

    await setValue(testid(root, 'filter-text'), 'vasa')

    const clear = testid(root, 'clear-filters')
    expect(clear.tagName).toBe('BUTTON')
    expect(clear.classList).toContain('app-button--secondary')
    expect(
      root.querySelector('.filter-row__actions')!.querySelector('[data-testid="clear-filters"]'),
    ).not.toBeNull()
  })

  it('carries load-more on the footer button that only exists while a cursor remains', async () => {
    listMock
      .mockResolvedValueOnce(page([duty({ id: 'd1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([duty({ id: 'd2' })], null)) // prefetch of page 2
    const { root } = await mountView()

    const loadMore = testid(root, 'load-more')
    expect(loadMore.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.duty-list__footer')!.querySelector('[data-testid="load-more"]'),
    ).not.toBeNull()

    // …and it goes with the cursor, which proves the state above was the one that renders it.
    await click(loadMore)
    expect(root.querySelector('[data-testid="load-more"]')).toBeNull()
  })
})

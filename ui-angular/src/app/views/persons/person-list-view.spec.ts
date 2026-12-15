import { Component } from '@angular/core'
import type { ComponentFixture } from '@angular/core/testing'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, type Routes } from '@angular/router'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, groups, persons } from '@/api'
import type { Group, GroupMembership, ListResponse, Person, PersonListParams } from '@/api'
import { useToast } from '@/components/kit'
import { DEFAULT_CHUNK_SIZE } from '@/utils/personImport'
import { mountWithI18n, settle } from '../../../testing/mountWithI18n'
import { sortHeader } from '../../../testing/sortHeader'
import { testid } from '../../../testing/testid'
import { PersonListView } from './person-list-view'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHODS are
// spied. `presentError`/`performWrite` stay real (they just push toasts) so the write paths
// are exercised for real. `remove` backs UC-BULK-04a's bulk DELETE; `create` is spied so
// UC-BULK-04b can assert that adding a selection to a group writes NO person endpoint.
//
// `groups` backs UC-BULK-04b, whose three calls are ALL on the group resource: `list` feeds
// the group ReferencePicker, `get` is the read immediately before the write, and `update` is
// the one `PUT /groups` that extends the chosen group's roster.
let listMock: MockInstance<typeof persons.list>
/** UC-BULK-04a: the bulk delete. */
let removeMock: MockInstance<typeof persons.remove>
/** Only ever asserted NOT to have been called — see UC-BULK-04b below. */
let createMock: MockInstance<typeof persons.create>
/** UC-BULK-04b: the picker's page, the pre-write read, and the roster PUT. */
let groupListMock: MockInstance<typeof groups.list>
let groupGetMock: MockInstance<typeof groups.get>
let groupUpdateMock: MockInstance<typeof groups.update>

function person(overrides: Partial<Person> & { id: string }): Person {
  return {
    givenName: 'Anna',
    familyName: 'Andersson',
    eduPersonPrincipalNames: ['anna@skola.se'],
    civicNo: { value: '197508121234' },
    ...overrides,
  }
}

function page(data: Person[], pageToken: string | null = null): ListResponse<Person> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

// Route names do not exist in Angular: navigation outcomes are asserted on the URL.
// `groups/new` is where the group picker's dependency-order empty state links.
const routes: Routes = [
  { path: 'persons', component: Stub },
  { path: 'persons/new', component: Stub },
  { path: 'persons/import', component: Stub },
  { path: 'persons/:id', component: Stub },
  { path: 'groups/new', component: Stub },
]

let fixture: ComponentFixture<PersonListView>

/** Mount and let the onInit load (and its render) land. Works under fake timers too. */
async function mountView() {
  fixture = await mountWithI18n(PersonListView, { providers: [provideRouter(routes)] })
  await settle(fixture)
  const root = fixture.nativeElement as HTMLElement
  return { root, router: TestBed.inject(Router) }
}

/** `flushPromises()` + render. */
const flush = () => settle(fixture)

/** The params object of the Nth `persons.list` call. */
function callParams(n = 0): PersonListParams {
  return listMock.mock.calls[n][0] as PersonListParams
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').trim()
const buttons = (root: ParentNode) => [...root.querySelectorAll('button')]

async function click(el: Element) {
  ;(el as HTMLElement).click()
  await flush()
}

/** VTU `setValue`: write the value, fire `input`, let Angular render. */
async function setValue(el: Element, value: string) {
  ;(el as HTMLInputElement).value = value
  el.dispatchEvent(new Event('input'))
  await flush()
}

const searchInput = (root: Element) => root.querySelector('input[type="text"]')!

beforeEach(() => {
  listMock = vi.spyOn(persons, 'list')
  removeMock = vi.spyOn(persons, 'remove')
  createMock = vi.spyOn(persons, 'create')
  groupListMock = vi.spyOn(groups, 'list')
  groupGetMock = vi.spyOn(groups, 'get')
  groupUpdateMock = vi.spyOn(groups, 'update')
})

describe('PersonListView (UC-PER-01 list)', () => {
  it('renders names, MASKED civicNo (full value absent) and the primary email', async () => {
    listMock.mockResolvedValue(
      page([
        person({
          id: '1',
          givenName: 'Anna',
          familyName: 'Andersson',
          civicNo: { value: '197508121234' },
          eduPersonPrincipalNames: ['anna.a@skola.se'],
          emails: [
            { value: 'anna@skola.se', type: 'Skola elev' },
            { value: 'anna@privat.se', type: 'Privat' },
          ],
        }),
      ]),
    )
    const { root } = await mountView()

    const content = text(root)
    expect(content).toContain('Anna')
    expect(content).toContain('Andersson')
    // Masked civicNo present, full personnummer NOT rendered anywhere in the DOM.
    expect(content).toContain('19750812-••••')
    expect(root.innerHTML).not.toContain('197508121234')
    expect(root.innerHTML).not.toContain('1234•')
    // The primary identifier is the EPPN, under an "EPPN" header — never an email.
    expect(content).toContain('EPPN')
    expect(content).toContain('anna.a@skola.se')
    expect(content).not.toContain('E-post')
    expect(content).not.toContain('anna@skola.se')
    expect(content).not.toContain('anna@privat.se')
  })

  it('fully masks a protected identity and shows the "Skyddad identitet" badge', async () => {
    listMock.mockResolvedValue(
      page([
        person({
          id: '1',
          civicNo: { value: '197508121234' },
          securityMarking: 'Sekretessmarkering',
        }),
      ]),
    )
    const { root } = await mountView()

    expect(text(root)).toContain('••••••••-••••')
    expect(root.innerHTML).not.toContain('19750812')
    expect(text(root)).toContain('Skyddad identitet')
  })

  it('shows the "Elev" badge for an enrolled person', async () => {
    listMock.mockResolvedValue(
      page([
        person({
          id: '1',
          securityMarking: 'Ingen',
          enrolments: [{ enroledAt: { id: 'org1' }, schoolType: 'GR' }],
        }),
      ]),
    )
    const { root } = await mountView()

    expect(text(root)).toContain('Elev')
    expect(text(root)).not.toContain('Skyddad identitet')
  })

  it('navigates to /persons/:id on row click', async () => {
    listMock.mockResolvedValue(page([person({ id: '42' })]))
    const { root, router } = await mountView()

    await click(root.querySelector('tbody tr')!)

    expect(router.url).toBe('/persons/42')
  })

  it('shows the empty state when there are no persons and no search', async () => {
    listMock.mockResolvedValue(page([]))
    const { root } = await mountView()
    expect(text(root)).toContain('Inga personer ännu')
  })

  // -------------------------------------------------------------------------
  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state.
  // BOTH directions, or the pair proves nothing.
  // -------------------------------------------------------------------------
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(text(root)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(root)).not.toContain('Inga personer ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(buttons(root).some((b) => text(b) === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    listMock.mockResolvedValue(page([]))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga personer ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()
    expect(root.querySelector('.person-list')).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// UC-INF-09 — sorting is CLIENT-SIDE (decision D1): the gateway never implemented
// `sortkey`, so those requests bought nothing.
// ---------------------------------------------------------------------------
describe('PersonListView client-side sorting (UC-INF-09 / D1)', () => {
  /**
   * The Nth column of every rendered row, in render order. Skips the leading selection
   * cell, so `index` keeps meaning "the Nth entry of `columns`".
   */
  function column(root: Element, index: number) {
    return [...root.querySelectorAll('tbody tr')].map((row) =>
      text(row.querySelectorAll('td:not(.data-table__cell--select)')[index]),
    )
  }

  it('reorders on the familyName header, both directions, with NO re-query', async () => {
    listMock.mockResolvedValue(
      page([
        person({ id: '1', familyName: 'Nilsson' }),
        person({ id: '2', familyName: 'Bergström' }),
      ]),
    )
    const { root } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    const header = () => sortHeader(root, 'Efternamn')
    await click(header())
    expect(column(root, 1)).toEqual(['Bergström', 'Nilsson'])

    await click(header())
    expect(column(root, 1)).toEqual(['Nilsson', 'Bergström'])

    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    for (const [params] of listMock.mock.calls) {
      expect((params as PersonListParams | undefined)?.sortkey).toBeUndefined()
    }
  })

  it('reorders on the givenName header too, without a request', async () => {
    listMock.mockResolvedValue(
      page([person({ id: '1', givenName: 'Örjan' }), person({ id: '2', givenName: 'Anna' })]),
    )
    const { root } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    const header = () => sortHeader(root, 'Förnamn')
    await click(header())
    expect(column(root, 0)).toEqual(['Anna', 'Örjan'])

    await click(header())
    expect(column(root, 0)).toEqual(['Örjan', 'Anna'])
    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
  })

  it('collates å/ä/ö after z (sv-SE), which a naive string compare gets wrong', async () => {
    listMock.mockResolvedValue(
      page([
        person({ id: '1', familyName: 'Öberg' }),
        person({ id: '2', familyName: 'Ängström' }),
        person({ id: '3', familyName: 'Zetterberg' }),
        person({ id: '4', familyName: 'Åkesson' }),
      ]),
    )
    const { root } = await mountView()

    await click(sortHeader(root, 'Efternamn'))

    expect(column(root, 1)).toEqual(['Zetterberg', 'Åkesson', 'Ängström', 'Öberg'])
  })

  it('sorts civicNo by the MASKED value, with fully-masked rows last and stable', async () => {
    // A protected identity is fully masked, which carries no orderable value at all → it
    // sorts with the blanks, LAST, and the two protected rows keep their loaded order.
    listMock.mockResolvedValue(
      page([
        person({ id: 'p1', familyName: 'Skyddad ett', securityMarking: 'Sekretessmarkering' }),
        person({ id: 'p2', familyName: 'Nyare', civicNo: { value: '200501011111' } }),
        person({ id: 'p3', familyName: 'Skyddad två', securityMarking: 'Skyddad folkbokföring' }),
        person({ id: 'p4', familyName: 'Äldre', civicNo: { value: '196001011111' } }),
      ]),
    )
    const { root } = await mountView()

    const header = () => sortHeader(root, 'Personnummer')
    await click(header())
    expect(column(root, 1)).toEqual(['Äldre', 'Nyare', 'Skyddad ett', 'Skyddad två'])

    // Descending flips the real values but never floats the masked rows up, and
    // the tied pair keeps its loaded order.
    await click(header())
    expect(column(root, 1)).toEqual(['Nyare', 'Äldre', 'Skyddad ett', 'Skyddad två'])

    // Still no raw personnummer anywhere, and no stringified placeholder.
    expect(root.innerHTML).not.toContain('196001011111')
    expect(text(root)).not.toContain('undefined')
  })

  it('states the sort scope while pages remain, and drops it once everything is loaded', async () => {
    listMock
      .mockResolvedValueOnce(page([person({ id: '1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([person({ id: '2' })], null)) // prefetch of page 2
    const { root } = await mountView()

    expect(text(root)).toContain('Sorterar hämtade rader')

    const loadMore = buttons(root).find((b) => text(b).includes('Hämta fler'))
    await click(loadMore!)

    expect(text(root)).not.toContain('Sorterar hämtade rader')
  })
})

describe('PersonListView search (REQ-UX-05, debounced + server-side)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  it('does not query before the debounce elapses, then queries once after', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })]))
    const { root } = await mountView()
    listMock.mockClear()

    await setValue(searchInput(root), 'Anna')
    // Before the debounce: no call.
    expect(listMock).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(250)
    await flush()

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(callParams(0).nameContains).toBe('Anna')
  })

  // Not in the Vue suite (found in review): the Vue view left this timer running too.
  it('does not query for a view that was left before the debounce elapsed', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })]))
    const { root } = await mountView()
    listMock.mockClear()

    await setValue(searchInput(root), 'Anna')
    fixture.destroy()
    await vi.advanceTimersByTimeAsync(250)

    expect(listMock).not.toHaveBeenCalled()
  })

  it('maps a digit query to civicNo and an @ query to eduPersonPrincipalName', async () => {
    // Seed a non-empty initial list so the search box renders (the true-empty
    // state hides filters, matching the organisation pattern).
    listMock.mockResolvedValue(page([person({ id: '1' })]))
    const { root } = await mountView()

    listMock.mockClear()
    await setValue(searchInput(root), '197508121234')
    await vi.advanceTimersByTimeAsync(250)
    await flush()
    expect(callParams(0).civicNo).toBe('197508121234')
    expect(callParams(0).nameContains).toBeUndefined()

    listMock.mockClear()
    await setValue(searchInput(root), 'anna@skola.se')
    await vi.advanceTimersByTimeAsync(250)
    await flush()
    expect(callParams(0).eduPersonPrincipalName).toBe('anna@skola.se')
  })

  it('resets paging on a new search (no pageToken in the query)', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })], 'CURSOR-2'))
    const { root } = await mountView()

    listMock.mockClear()
    listMock.mockResolvedValue(page([person({ id: '2' })], null))
    await setValue(searchInput(root), 'Anna')
    await vi.advanceTimersByTimeAsync(250)
    await flush()

    expect(callParams(0).pageToken).toBeUndefined()
    expect(callParams(0).nameContains).toBe('Anna')
  })

  it('clearing the search restores the unfiltered list', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })]))
    const { root } = await mountView()

    // Search…
    await setValue(searchInput(root), 'Anna')
    await vi.advanceTimersByTimeAsync(250)
    await flush()

    // …then clear it.
    listMock.mockClear()
    await setValue(searchInput(root), '')
    await vi.advanceTimersByTimeAsync(250)
    await flush()

    // The reload carries no search param (unfiltered).
    const params = callParams(0)
    expect(params.nameContains).toBeUndefined()
    expect(params.civicNo).toBeUndefined()
    expect(params.eduPersonPrincipalName).toBeUndefined()
  })

  it('discards a stale (earlier, slower) response so it cannot clobber a later one', async () => {
    // Initial load resolves immediately.
    listMock.mockResolvedValueOnce(page([person({ id: 'init' })]))
    const { root } = await mountView()

    // Prepare two out-of-order search responses. The FIRST search ("a") resolves
    // AFTER the SECOND search ("ab"); the stale guard must keep "ab"'s rows.
    let resolveFirst!: (v: ListResponse<Person>) => void
    let resolveSecond!: (v: ListResponse<Person>) => void
    listMock
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockImplementationOnce(() => new Promise((r) => (resolveSecond = r)))

    // First search fires…
    await setValue(searchInput(root), 'a')
    await vi.advanceTimersByTimeAsync(250)
    // …then a second search fires before the first response arrives.
    await setValue(searchInput(root), 'ab')
    await vi.advanceTimersByTimeAsync(250)

    // Resolve the SECOND (newer) request first, then the FIRST (stale) one.
    resolveSecond(page([person({ id: 'newer', familyName: 'Newer' })]))
    await flush()
    resolveFirst(page([person({ id: 'stale', familyName: 'Stale' })]))
    await flush()

    // The newer response wins; the stale one is discarded.
    expect(text(root)).toContain('Newer')
    expect(text(root)).not.toContain('Stale')
  })
})

describe('PersonListView create action (UC-PER-03 integration)', () => {
  it('shows the primary "Ny person" header button which navigates to create', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })]))
    const { root, router } = await mountView()

    const create = buttons(root).find((b) => text(b) === 'Ny person')
    expect(create).toBeTruthy()
    await click(create!)

    expect(router.url).toBe('/persons/new')
    // Exactly one primary button on the populated screen (REQ-UX-18).
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('offers the create action from the empty state and keeps exactly one primary', async () => {
    listMock.mockResolvedValue(page([]))
    const { root, router } = await mountView()

    // Header button is hidden when empty; the single primary lives in the empty state.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await click(root.querySelector('.empty-state .app-button--primary')!)
    expect(router.url).toBe('/persons/new')
  })
})

describe('PersonListView paging (shared core regression)', () => {
  it('token-bearing fetches send ONLY { pageToken }', async () => {
    // Initial load carries a cursor; prefetch of page 2 uses ONLY the token.
    listMock
      .mockResolvedValueOnce(page([person({ id: '1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([person({ id: '2' })], 'CURSOR-3')) // prefetch of page 2
      .mockResolvedValueOnce(page([person({ id: '3' })], null)) // prefetch after load-more
    const { root } = await mountView()

    // The prefetch of page 2 sent ONLY { pageToken }.
    expect(Object.keys(callParams(1))).toEqual(['pageToken'])
    expect(callParams(1).pageToken).toBe('CURSOR-2')

    const loadMore = buttons(root).find((b) => text(b).includes('Hämta fler'))
    await click(loadMore!)

    expect(Object.keys(callParams(2))).toEqual(['pageToken'])
    expect(callParams(2).pageToken).toBe('CURSOR-3')
  })
})

// ---------------------------------------------------------------------------
// UC-BULK-03 — the shared table's selection column, wired into this screen.
//
// THE RULE: the selection survives an EXTEND (loadMore) and a REORDER (a header
// click), and is DROPPED whenever the row set is REPLACED (load()). Each lifetime test
// below asserts the PRECONDITION as well as the outcome.
// ---------------------------------------------------------------------------

/** AppCheckbox renders a native <button role="checkbox"> (00 D4). */
const BOX = '[role="checkbox"]'

function rowBoxes(root: Element) {
  return [...root.querySelectorAll(`tbody ${BOX}`)]
}

/** Which rows are ticked, in render order — the selection as the DOM reports it. */
function ticked(root: Element) {
  return rowBoxes(root).map((box) => box.getAttribute('aria-checked') === 'true')
}

/** The rendered family-name column: this list's row set, in render order. */
function families(root: Element) {
  return [...root.querySelectorAll('tbody tr')].map((row) =>
    text(row.querySelectorAll('td:not(.data-table__cell--select)')[1]),
  )
}

/**
 * The selection bar's clear button, or `undefined` when the bar is not showing one. Does
 * NOT throw on absence: at rest there is no bar, a state the suite ASSERTS.
 */
function clearButton(root: Element) {
  return buttons(root).find((button) => text(button) === 'Rensa markering')
}

/** The clear button for the call sites that CLICK it, where its absence means a broken test. */
function shownClearButton(root: Element) {
  const button = clearButton(root)
  if (!button) {
    const labels = buttons(root).map((candidate) => text(candidate))
    throw new Error(`expected a "Rensa markering" button, found none among [${labels.join(' | ')}]`)
  }
  return button
}

describe('PersonListView selection column (UC-BULK-03)', () => {
  it('adds the column and names every row box after ITS person', async () => {
    listMock.mockResolvedValue(
      page([
        person({ id: '1', givenName: 'Anna', familyName: 'Andersson' }),
        person({ id: '2', givenName: 'Bo', familyName: 'Bergström' }),
      ]),
    )
    const { root } = await mountView()

    expect(root.querySelectorAll(`thead ${BOX}`)).toHaveLength(1)
    expect(rowBoxes(root)).toHaveLength(2)
    // Named per person via DataTable's `rowLabel`.
    expect(rowBoxes(root).map((box) => box.getAttribute('aria-label'))).toEqual([
      'Markera Anna Andersson',
      'Markera Bo Bergström',
    ])
    expect(root.innerHTML).not.toContain('Markera rad')
  })

  it('reports the count only once something is selected, and clears it', async () => {
    listMock.mockResolvedValue(
      page([person({ id: '1', familyName: 'Ett' }), person({ id: '2', familyName: 'Två' })]),
    )
    const { root } = await mountView()

    // No bar at rest: "Markerade rader: 0" beside a dead clear button is noise.
    expect(root.querySelector('.person-list__selection')).toBeNull()
    expect(clearButton(root)).toBeUndefined()

    await click(rowBoxes(root)[0])

    expect(text(root)).toContain('Markerade rader: 1')
    expect(ticked(root)).toEqual([true, false])

    await click(shownClearButton(root))

    expect(ticked(root)).toEqual([false, false])
    expect(root.querySelector('.person-list__selection')).toBeNull()
  })

  it('selects every loaded row from the header box, and keeps ONE primary (REQ-UX-18)', async () => {
    listMock.mockResolvedValue(
      page([person({ id: '1', familyName: 'Ett' }), person({ id: '2', familyName: 'Två' })]),
    )
    const { root } = await mountView()

    await click(root.querySelector(`thead ${BOX}`)!)

    expect(ticked(root)).toEqual([true, true])
    expect(text(root)).toContain('Markerade rader: 2')
    // The bar's clear is SECONDARY, so the screen's one primary is still "Ny person", and
    // the bulk-delete trigger is the screen's ONE `danger` (its dialog is closed, so absent).
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelectorAll('.app-button--danger')).toHaveLength(1)
  })

  it('states the selection bound while pages remain, and drops it once everything is loaded', async () => {
    listMock
      .mockResolvedValueOnce(page([person({ id: '1', familyName: 'Ett' })], 'CURSOR-2'))
      .mockResolvedValueOnce(page([person({ id: '2', familyName: 'Två' })], null))
    const { root } = await mountView()

    await click(rowBoxes(root)[0])
    expect(text(root)).toContain('Markerar hämtade rader')

    await click(buttons(root).find((button) => text(button).includes('Hämta fler'))!)

    expect(text(root)).toContain('Markerade rader: 1')
    expect(text(root)).not.toContain('Markerar hämtade rader')
  })
})

describe('PersonListView selection lifetime (UC-BULK-03)', () => {
  it('KEEPS the selection when loadMore EXTENDS the row set', async () => {
    listMock
      .mockResolvedValueOnce(page([person({ id: '1', familyName: 'Ett' })], 'CURSOR-2'))
      .mockResolvedValueOnce(page([person({ id: '2', familyName: 'Två' })], null))
    const { root } = await mountView()

    await click(rowBoxes(root)[0])
    expect(ticked(root)).toEqual([true])

    await click(buttons(root).find((button) => text(button).includes('Hämta fler'))!)

    // PRECONDITION: the transition really happened — the row set GREW.
    expect(families(root)).toEqual(['Ett', 'Två'])
    // And the selection came through it, still on the same person.
    expect(ticked(root)).toEqual([true, false])
    expect(text(root)).toContain('Markerade rader: 1')
  })

  it('KEEPS the selection when a header click REORDERS the rows', async () => {
    listMock.mockResolvedValue(
      page([
        person({ id: '1', familyName: 'Nilsson' }),
        person({ id: '2', familyName: 'Bergström' }),
      ]),
    )
    const { root } = await mountView()

    // Tick the FIRST rendered row, which is Nilsson before the sort.
    await click(rowBoxes(root)[0])
    expect(families(root)).toEqual(['Nilsson', 'Bergström'])
    expect(ticked(root)).toEqual([true, false])

    await click(sortHeader(root, 'Efternamn'))

    // PRECONDITION: the order really changed.
    expect(families(root)).toEqual(['Bergström', 'Nilsson'])
    // The tick FOLLOWED Nilsson to its new position: keyed on the person's id.
    expect(ticked(root)).toEqual([false, true])
    expect(text(root)).toContain('Markerade rader: 1')
  })

  // `failed` is only ever set BY a load, and that same load already cleared the selection
  // on its way in. So this pins that the failed screen offers nothing to select at all —
  // plus the replace itself coming back unselected.
  it('offers nothing to select while failed, and the retry REPLACES the rows unselected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValueOnce(new Error('network down'))
    const { root } = await mountView()

    // PRECONDITION: the error state, not the empty state and not a table (UC-INF-29).
    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(root.querySelectorAll(BOX)).toHaveLength(0)
    expect(root.querySelector('.person-list__selection')).toBeNull()

    listMock.mockResolvedValueOnce(page([person({ id: 'after', familyName: 'Efter' })]))
    await click(buttons(root).find((button) => text(button) === 'Försök igen')!)

    // PRECONDITION: the retry really produced a row set.
    expect(families(root)).toEqual(['Efter'])
    expect(ticked(root)).toEqual([false])
    expect(root.querySelector('.person-list__selection')).toBeNull()
  })
})

describe('PersonListView selection lifetime across a search (UC-BULK-03)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  // THE DANGEROUS TRANSITION: usePersonsList.onSearch calls `load()` from inside its 250 ms
  // debounce, so this replace is invisible to the view's own `load()` call sites.
  it('DROPS the selection when the debounced search REPLACES the row set', async () => {
    listMock.mockResolvedValue(page([person({ id: 'before', familyName: 'Före' })]))
    const { root } = await mountView()

    await click(rowBoxes(root)[0])
    expect(ticked(root)).toEqual([true])
    expect(text(root)).toContain('Markerade rader: 1')

    listMock.mockResolvedValue(page([person({ id: 'after', familyName: 'Efter' })]))
    await setValue(searchInput(root), 'Efter')
    await vi.advanceTimersByTimeAsync(250)
    await flush()

    // PRECONDITION: the row set really was replaced, by a load this view never issued.
    expect(families(root)).toEqual(['Efter'])
    // The selection did not survive it — nothing ticked, and no bar claiming a count.
    expect(ticked(root)).toEqual([false])
    expect(root.querySelector('.person-list__selection')).toBeNull()
  })
})

function toasts() {
  return useToast().toasts()
}
function successToast() {
  return toasts().find((item) => item.variant === 'success')
}

/** The dialog renders IN PLACE (native <dialog>, 05 §3); `null` when closed (absent). */
const dialog = () => document.body.querySelector('.app-dialog__content')

function dialogCancel() {
  return [...dialog()!.querySelectorAll('button')].find((button) => text(button) === 'Avbryt')
}

/** Mount with `rows` loaded and the boxes at `indexes` ticked. */
async function mountSelected(rows: Person[], indexes: number[]) {
  listMock.mockResolvedValue(page(rows))
  const mounted = await mountView()
  for (const index of indexes) await click(rowBoxes(mounted.root)[index])
  return mounted
}

// ---------------------------------------------------------------------------
// UC-BULK-04a — bulk DELETE of the selection: THE GATE (literal `delete`), ONE REQUEST,
// THE RELOAD (which is also what clears the selection) and THE SNAPSHOT (the success
// count comes from records captured BEFORE the write).
// ---------------------------------------------------------------------------
describe('PersonListView bulk delete (UC-BULK-04a)', () => {
  /** The dialog's own confirm. `danger` within the dialog is unique; its cancel is secondary. */
  function dialogConfirm() {
    return dialog()!.querySelector<HTMLButtonElement>('button.app-button--danger')!
  }

  /** The bar's trigger — a different `danger` button. */
  function bulkDelete(root: Element) {
    return root.querySelector('.person-list__selection .app-button--danger')
  }

  /** Deliberately carries `meta` AND rich optional fields: the DELETE must send id-only
   *  references, so a bare fixture would have nothing for the view to strip. */
  function deletable(id: string, familyName: string): Person {
    return person({
      id,
      familyName,
      givenName: 'Anna',
      securityMarking: 'Ingen',
      emails: [{ value: `${id}.anna@skola.se`, type: 'Skola elev' }],
      enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }],
      externalIdentifiers: [{ value: `x-${id}`, context: 'AD', globallyUnique: true }],
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    })
  }

  async function openConfirm(root: Element) {
    await click(bulkDelete(root)!)
  }

  async function type(keyword: string) {
    await setValue(dialog()!.querySelector('input')!, keyword)
  }

  /** Arm the gate with the real keyword and confirm. */
  async function confirmDelete() {
    await type('delete')
    await click(dialogConfirm())
  }

  it('offers the destructive action with the selected count, and keeps ONE primary (REQ-UX-18)', async () => {
    const { root } = await mountSelected([deletable('1', 'Ett'), deletable('2', 'Två')], [0, 1])

    // PRECONDITION: two rows really are selected, so the bar really is the bar under test.
    expect(ticked(root)).toEqual([true, true])
    expect(text(root)).toContain('Markerade rader: 2')

    // The count is in the LABEL, so colour is never the only signal (REQ-UX-17).
    expect(text(bulkDelete(root))).toBe('Ta bort markerade (2)')
    // `danger` is not a second primary: "Ny person" is still the screen's only one.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)

    // Nothing is destructive by default (REQ-UX-08): backing out sends nothing and keeps
    // the selection.
    await openConfirm(root)
    expect(dialog()).not.toBeNull()
    await click(dialogCancel()!)
    expect(dialog()).toBeNull()
    expect(removeMock).not.toHaveBeenCalled()
    expect(ticked(root)).toEqual([true, true])

    // Clearing the selection takes the trigger with it.
    await click(shownClearButton(root))
    expect(bulkDelete(root)).toBeNull()
  })

  // THE GATE. The keyword is a fixed token, NOT localised (product ruling D7), compared
  // case-sensitively by TypedDeleteDialog.
  it('arms the confirm ONLY on the exact keyword, and sends nothing while it is shut', async () => {
    const { root } = await mountSelected([deletable('1', 'Ett'), deletable('2', 'Två')], [0, 1])
    await openConfirm(root)

    // PRECONDITION: the gate really is shut on open.
    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()
    // The dialog names the keyword, untranslated, inside Swedish copy.
    expect(text(dialog())).toContain('Skriv delete för att bekräfta')
    // And it says what the delete does NOT undo, rather than promising a rollback.
    expect(text(dialog())).toContain('DeletedEntities')

    // Wrong case is not a match; nor is a prefix.
    await type('Delete')
    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()
    await type('delet')
    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()

    // Clicking through a shut gate sends nothing at all.
    await click(dialogConfirm())
    expect(removeMock).not.toHaveBeenCalled()

    await type('delete')
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()
  })

  // ONE REQUEST for the whole selection, NOT chunked.
  it('sends ONE DELETE for the whole selection, as id-only references', async () => {
    removeMock.mockResolvedValue(undefined)
    const rows = [deletable('1', 'Ett'), deletable('2', 'Två'), deletable('3', 'Tre')]
    const { root } = await mountSelected(rows, [0, 1, 2])

    // PRECONDITION: all three really are selected.
    expect(text(root)).toContain('Markerade rader: 3')

    await openConfirm(root)
    await confirmDelete()

    expect(removeMock).toHaveBeenCalledTimes(1)
    // ObjectReferences only (§5): `toEqual` fails on any extra property (REQ-UX-09).
    expect(removeMock.mock.calls[0][0]).toEqual([{ id: '1' }, { id: '2' }, { id: '3' }])
    expect(JSON.stringify(removeMock.mock.calls[0][0])).not.toContain('19750812')
  })

  // …and STILL one request past the size the import splits at.
  it('sends ONE DELETE even for a selection larger than the import chunk size', async () => {
    removeMock.mockResolvedValue(undefined)
    const rows = Array.from({ length: DEFAULT_CHUNK_SIZE + 1 }, (_, i) =>
      person({ id: `p${i}`, familyName: `Efter${i}` }),
    )
    listMock.mockResolvedValue(page(rows))
    const { root } = await mountView()

    // Select all of them from the header box, then confirm.
    await click(root.querySelector(`thead ${BOX}`)!)
    // PRECONDITION: the whole set really is selected.
    expect(text(root)).toContain(`Markerade rader: ${DEFAULT_CHUNK_SIZE + 1}`)

    await openConfirm(root)
    await confirmDelete()

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock.mock.calls[0][0]).toHaveLength(DEFAULT_CHUNK_SIZE + 1)
  })

  // THE RELOAD, and that the selection is cleared BY it rather than beside it.
  it('reloads the list after the delete, and that replace is what clears the selection', async () => {
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountSelected([deletable('1', 'Ett'), deletable('2', 'Två')], [0])

    // PRECONDITION: one row selected, and a known number of queries so far.
    expect(text(root)).toContain('Markerade rader: 1')
    expect(families(root)).toEqual(['Ett', 'Två'])
    const callsBefore = listMock.mock.calls.length

    // The reload answers with what is actually left.
    listMock.mockResolvedValue(page([deletable('2', 'Två')]))
    await openConfirm(root)
    await confirmDelete()

    // A NEW first-page query, not a local splice of the rows we happened to hold.
    expect(listMock.mock.calls.length).toBe(callsBefore + 1)
    expect(callParams(callsBefore).pageToken).toBeUndefined()
    expect(families(root)).toEqual(['Två'])
    // The selection went out with the replace.
    expect(ticked(root)).toEqual([false])
    expect(root.querySelector('.person-list__selection')).toBeNull()
  })

  // The toast must not out-claim the 202: `Accepted` is not `completed`.
  it('reports only that the deletion was ACCEPTED, and offers no way back', async () => {
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountSelected([deletable('1', 'Ett'), deletable('2', 'Två')], [0, 1])
    await openConfirm(root)
    await confirmDelete()

    // PRECONDITION: the write really happened, so there is a success toast to judge.
    expect(removeMock).toHaveBeenCalledTimes(1)
    const message = successToast()?.message ?? ''
    expect(message).toContain('2 personer togs emot')
    // NOT the single delete's completed claim ('Personen togs bort').
    expect(message).not.toContain('togs bort')
    // NO action on the toast: the "no undo for delete" ruling.
    expect(successToast()?.action).toBeUndefined()
  })

  it('leaves the selection, the rows and the open confirm alone when the DELETE fails', async () => {
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountSelected([deletable('1', 'Ett'), deletable('2', 'Två')], [0, 1])
    const callsBefore = listMock.mock.calls.length

    await openConfirm(root)
    await confirmDelete()

    // PRECONDITION: the write really was attempted and really failed.
    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(toasts().some((item) => item.variant === 'error' && item.message === 'Serverfel.')).toBe(
      true,
    )
    // No success copy for a delete that did not happen.
    expect(successToast()).toBeUndefined()
    // No reload, and the selection survives so the user can retry.
    expect(listMock.mock.calls.length).toBe(callsBefore)
    expect(families(root)).toEqual(['Ett', 'Två'])
    expect(ticked(root)).toEqual([true, true])
    // The confirm stays open with the typed keyword preserved, i.e. still armed to retry.
    expect(dialog()).not.toBeNull()
    expect(dialog()!.querySelector('input')!.value).toBe('delete')
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// UC-BULK-04b — add the selected persons to a group. ⚠ NOT A PERSON WRITE: ONE
// `PUT /groups`. Pinned: THE PRESERVATION SPREAD, THE `meta` RULE, DUPLICATE REFUSAL,
// THE FRESH READ, and NO RELOAD.
// ---------------------------------------------------------------------------
describe('PersonListView add to group (UC-BULK-04b)', () => {
  /** ISO-8601 UTC instant, as produced by `Date.prototype.toISOString()`. */
  const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/

  /**
   * The dialog's confirm. `primary` within the dialog is unique — its cancel is secondary
   * and the picker's only button (its fetch retry) is secondary too.
   */
  function dialogConfirm() {
    return dialog()!.querySelector<HTMLButtonElement>('button.app-button--primary')!
  }

  /** The bar's trigger. Found by label, since it is one of two secondary buttons there. */
  function addTrigger(root: Element) {
    return [...root.querySelectorAll('.person-list__selection button')].find((button) =>
      text(button).startsWith('Lägg till i grupp'),
    )
  }

  /**
   * A loaded group carrying every optional field the model has PLUS one it does not know
   * about at all: the preservation spread has to round-trip the lot.
   */
  function groupFixture(memberships: GroupMembership[], overrides: Partial<Group> = {}): Group {
    return {
      id: 'g1',
      displayName: 'Klass 7A',
      groupType: 'Klass',
      schoolType: 'GR',
      organisation: { id: 'org-1', displayName: 'Vasa skola' },
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
      groupMemberships: memberships,
      serverOnlyField: 'keep-me',
      ...overrides,
    } as Group
  }

  function groupPage(items: Group[]): ListResponse<Group> {
    return { data: items, pageToken: null }
  }

  /** The single Group of the Nth `groups.update` call — one PUT carries one record here. */
  function sentGroup(n = 0): Group {
    const items = groupUpdateMock.mock.calls[n][0]
    expect(items).toHaveLength(1)
    return items[0]
  }

  async function openDialog(root: Element) {
    await click(addTrigger(root)!)
  }

  /** Choose a group THROUGH THE REAL PICKER (REQ-VAL-02: never a free-typed id). */
  async function pickGroup(label: string) {
    await click(dialog()!.querySelector('.reference-picker__trigger')!)
    const option = [...dialog()!.querySelectorAll('.reference-picker__item')].find((item) =>
      text(item).includes(label),
    )
    if (!option) throw new Error(`Picker option not found: ${label}`)
    await click(option)
  }

  async function confirmAdd() {
    await click(dialogConfirm())
  }

  beforeEach(() => {
    // Default picker page: one group to choose, so a test that forgets to arrange one
    // fails on its own assertions rather than on an empty dropdown.
    groupListMock.mockResolvedValue(groupPage([groupFixture([])]))
  })

  it('offers the action with the selected count and adds neither a primary nor a second danger', async () => {
    const { root } = await mountSelected([person({ id: 'p1' }), person({ id: 'p2' })], [0, 1])

    // PRECONDITION: two rows really are selected, so this really is the bar under test.
    expect(ticked(root)).toEqual([true, true])
    expect(text(root)).toContain('Markerade rader: 2')

    // The count is in the LABEL (REQ-UX-17).
    expect(text(addTrigger(root))).toBe('Lägg till i grupp (2)')
    // REQ-UX-18 unchanged: "Ny person" is still the only primary, the bulk delete the only danger.
    expect(addTrigger(root)!.classList).toContain('app-button--secondary')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelectorAll('.app-button--danger')).toHaveLength(1)

    // The trigger only opens the dialog — nothing is read or written by opening it, and
    // backing out sends nothing at all.
    await openDialog(root)
    expect(dialog()).not.toBeNull()
    expect(groupGetMock).not.toHaveBeenCalled()
    expect(groupUpdateMock).not.toHaveBeenCalled()
    await click(dialogCancel()!)
    expect(dialog()).toBeNull()
    expect(groupUpdateMock).not.toHaveBeenCalled()
    expect(ticked(root)).toEqual([true, true])

    // Clearing the selection takes the trigger with it — and the dialog.
    await click(shownClearButton(root))
    expect(addTrigger(root)).toBeUndefined()
    expect(dialog()).toBeNull()
  })

  // THE GATE (REQ-VAL-02): the group must be CHOSEN FROM THE PICKER.
  it('keeps the confirm shut until a group is picked, and sends nothing while it is shut', async () => {
    groupListMock.mockResolvedValue(groupPage([groupFixture([], { displayName: 'Klass 7A' })]))
    const { root } = await mountSelected([person({ id: 'p1' })], [0])
    await openDialog(root)

    // PRECONDITION: the gate really is shut on open.
    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()
    // Clicking through a shut gate reads nothing and writes nothing.
    await confirmAdd()
    expect(groupGetMock).not.toHaveBeenCalled()
    expect(groupUpdateMock).not.toHaveBeenCalled()

    // Choosing an option is what arms it.
    await pickGroup('Klass 7A')
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()
  })

  // REQ-VAL-02 at the WRITE gate: the picker's text field is a FILTER, so no amount of
  // typing — a group id included — can produce a value for the PUT.
  it('cannot be armed by typing an id into the picker (REQ-VAL-02)', async () => {
    const { root } = await mountSelected([person({ id: 'p1' })], [0])
    await openDialog(root)

    // PRECONDITION: the field really is there to type into.
    expect(dialog()!.querySelector('.reference-picker__input')).not.toBeNull()
    await setValue(dialog()!.querySelector('input')!, 'g1')

    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()
    await confirmAdd()
    expect(groupGetMock).not.toHaveBeenCalled()
    expect(groupUpdateMock).not.toHaveBeenCalled()
  })

  // THE CORE: the PUT payload.
  it('PUTs the COMPLETE read group with only groupMemberships extended (+ the inert conformance meta)', async () => {
    const anna: GroupMembership = { person: { id: 'p9', displayName: 'Anna Andersson' } }
    const loaded = groupFixture([anna])
    groupListMock.mockResolvedValue(groupPage([loaded]))
    groupGetMock.mockResolvedValue(loaded)
    groupUpdateMock.mockResolvedValue(undefined)
    const { root } = await mountSelected(
      [person({ id: 'p1', familyName: 'Ett' }), person({ id: 'p2', familyName: 'Två' })],
      [0, 1],
    )
    await openDialog(root)
    await pickGroup('Klass 7A')

    // PRECONDITION: both rows selected and a group really chosen.
    expect(text(root)).toContain('Markerade rader: 2')
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()

    await confirmAdd()

    // ONE read of the chosen group, ONE PUT, and the read PRECEDES the write.
    expect(groupGetMock).toHaveBeenCalledTimes(1)
    expect(groupGetMock).toHaveBeenCalledWith('g1')
    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    expect(groupGetMock.mock.invocationCallOrder[0]).toBeLessThan(
      groupUpdateMock.mock.invocationCallOrder[0],
    )

    const sent = sentGroup()
    // (a) every field of the read record round-trips untouched — including one the TS
    // model does not know about at all.
    expect(sent.id).toBe('g1')
    expect(sent.displayName).toBe('Klass 7A')
    expect(sent.groupType).toBe('Klass')
    expect(sent.schoolType).toBe('GR')
    expect(sent.organisation).toEqual({ id: 'org-1', displayName: 'Vasa skola' })
    expect((sent as unknown as Record<string, unknown>)['serverOnlyField']).toBe('keep-me')

    // (b) the existing member is the ORIGINAL object; each addition is a BARE reference.
    expect(sent.groupMemberships).toHaveLength(3)
    expect(sent.groupMemberships![0]).toBe(anna)
    expect(sent.groupMemberships![0].person!.displayName).toBe('Anna Andersson')
    expect(sent.groupMemberships![1]).toEqual({ person: { id: 'p1' } })
    expect(sent.groupMemberships![2]).toEqual({ person: { id: 'p2' } })

    // (c) `meta` IS sent: loaded `created` preserved, `modified` stamped now.
    expect(sent.meta).toBeDefined()
    expect(sent.meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sent.meta!.modified).toMatch(ISO_8601)
    expect(sent.meta!.modified).not.toBe('2024-06-01T09:30:00Z')

    // (d) NOT ONE PERSON ENDPOINT was written.
    expect(removeMock).not.toHaveBeenCalled()
    expect(createMock).not.toHaveBeenCalled()
  })

  // THE FRESH READ — every add re-reads, so a roster another editor extended in between survives.
  it('re-reads the group for EVERY add, so a concurrent roster change is not clobbered', async () => {
    // A fake gateway that stores what it is sent and stamps `meta.modified` itself.
    let stored = groupFixture([])
    let saves = 0
    groupListMock.mockResolvedValue(groupPage([stored]))
    groupGetMock.mockImplementation(async () => stored)
    groupUpdateMock.mockImplementation(async (items: Group[]) => {
      saves += 1
      stored = {
        ...items[0],
        meta: { created: '2024-01-01T08:00:00Z', modified: `2024-06-0${1 + saves}T10:00:00Z` },
      }
    })
    const rows = [person({ id: 'p1', familyName: 'Ett' }), person({ id: 'p2', familyName: 'Två' })]
    const { root } = await mountSelected(rows, [0])

    // Add #1: just p1.
    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()
    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    expect(sentGroup(0).groupMemberships).toEqual([{ person: { id: 'p1' } }])

    // MEANWHILE, someone else adds p9 to the same group on another screen.
    stored = {
      ...stored,
      groupMemberships: [...(stored.groupMemberships ?? []), { person: { id: 'p9' } }],
    }

    // Add #2, same visit: p2 joins the selection (p1 is still ticked).
    await click(rowBoxes(root)[1])
    // PRECONDITION: the dialog closed after add #1 and both rows are now selected.
    expect(dialog()).toBeNull()
    expect(ticked(root)).toEqual([true, true])
    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // TWO reads for two adds — the record is never cached across them.
    expect(groupGetMock).toHaveBeenCalledTimes(2)
    expect(groupUpdateMock).toHaveBeenCalledTimes(2)
    // The second body is built on what the server holds NOW.
    expect(sentGroup(1).groupMemberships).toEqual([
      { person: { id: 'p1' } },
      { person: { id: 'p9' } },
      { person: { id: 'p2' } },
    ])
    // …and on the `created` the server holds, with a fresh `modified` of our own.
    expect(sentGroup(1).meta!.created).toBe('2024-01-01T08:00:00Z')
    expect(sentGroup(1).meta!.modified).toMatch(ISO_8601)
    expect(sentGroup(1).meta!.modified).not.toBe('2024-06-02T10:00:00Z')
  })

  // DUPLICATE REFUSAL, partial.
  it('skips a selected person who is already a member, and says how many were skipped', async () => {
    const anna: GroupMembership = { person: { id: 'p1', displayName: 'Anna Andersson' } }
    const loaded = groupFixture([anna])
    groupListMock.mockResolvedValue(groupPage([loaded]))
    groupGetMock.mockResolvedValue(loaded)
    groupUpdateMock.mockResolvedValue(undefined)
    const { root } = await mountSelected(
      [person({ id: 'p1', familyName: 'Ett' }), person({ id: 'p2', familyName: 'Två' })],
      [0, 1],
    )
    await openDialog(root)
    await pickGroup('Klass 7A')
    // PRECONDITION: BOTH are selected — one of them already a member.
    expect(text(root)).toContain('Markerade rader: 2')

    await confirmAdd()

    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    const members = sentGroup().groupMemberships!
    expect(members).toHaveLength(2)
    expect(members[0]).toBe(anna)
    expect(members[1]).toEqual({ person: { id: 'p2' } })
    expect(members.filter((m) => m.person!.id === 'p1')).toHaveLength(1)

    // The copy claims ONE addition, names the one that was skipped.
    const message = successToast()?.message ?? ''
    expect(message).toContain('1 personer lades till i Klass 7A')
    expect(message).toContain('1 var redan medlemmar')
    expect(message).not.toContain('2 personer lades till')
  })

  // DUPLICATE REFUSAL, total: nothing to add means NOTHING IS SENT.
  it('sends NO PUT when everyone selected is already a member, and claims nothing', async () => {
    const loaded = groupFixture([{ person: { id: 'p1' } }, { person: { id: 'p2' } }])
    groupListMock.mockResolvedValue(groupPage([loaded]))
    groupGetMock.mockResolvedValue(loaded)
    const { root } = await mountSelected([person({ id: 'p1' }), person({ id: 'p2' })], [0, 1])
    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // PRECONDITION: the group really was read.
    expect(groupGetMock).toHaveBeenCalledTimes(1)
    expect(groupUpdateMock).not.toHaveBeenCalled()
    // A quiet notice inside the dialog, naming the group. No toast of either kind.
    expect(dialog()).not.toBeNull()
    expect(text(dialog())).toContain('Alla markerade personer är redan medlemmar i Klass 7A')
    expect(toasts()).toHaveLength(0)
    // The selection is untouched.
    expect(ticked(root)).toEqual([true, true])
  })

  // The group is named from the record the SERVER returned, never from the picker's label.
  it('names the group from the READ record, not from the picker label, and claims no person write', async () => {
    groupListMock.mockResolvedValue(
      groupPage([groupFixture([], { displayName: 'Klass 7A (gammalt namn)' })]),
    )
    groupGetMock.mockResolvedValue(groupFixture([], { displayName: 'Klass 7A (döpt om)' }))
    groupUpdateMock.mockResolvedValue(undefined)
    const { root } = await mountSelected([person({ id: 'p1' })], [0])
    await openDialog(root)
    await pickGroup('Klass 7A (gammalt namn)')
    await confirmAdd()

    // PRECONDITION: the write really happened, so there is a success toast to judge.
    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    const message = successToast()?.message ?? ''
    expect(message).toContain('Klass 7A (döpt om)')
    expect(message).not.toContain('gammalt namn')
    // It says what was extended — the GROUP's member list — and not the person records.
    expect(message).toContain('gruppens medlemslista')
    expect(message).toContain('personposterna ändrades inte')
  })

  // NO RELOAD, and the selection SURVIVES — the deliberate opposite of the bulk delete.
  it('leaves the list and the selection exactly as they were after a successful add', async () => {
    groupGetMock.mockResolvedValue(groupFixture([]))
    groupUpdateMock.mockResolvedValue(undefined)
    const { root } = await mountSelected(
      [person({ id: 'p1', familyName: 'Ett' }), person({ id: 'p2', familyName: 'Två' })],
      [0, 1],
    )
    const callsBefore = listMock.mock.calls.length

    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // PRECONDITION: the write really landed.
    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    expect(successToast()).toBeDefined()
    // No new query for persons at all…
    expect(listMock.mock.calls.length).toBe(callsBefore)
    // …the rows are the same rows, still selected…
    expect(families(root)).toEqual(['Ett', 'Två'])
    expect(ticked(root)).toEqual([true, true])
    expect(text(root)).toContain('Markerade rader: 2')
    // …and the dialog is closed.
    expect(dialog()).toBeNull()
  })

  it('keeps the dialog open with the group still picked when the PUT fails', async () => {
    groupGetMock.mockResolvedValue(groupFixture([]))
    groupUpdateMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountSelected([person({ id: 'p1', familyName: 'Ett' })], [0])
    const callsBefore = listMock.mock.calls.length

    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // PRECONDITION: the write really was attempted and really failed.
    expect(groupUpdateMock).toHaveBeenCalledTimes(1)
    expect(toasts().some((item) => item.variant === 'error' && item.message === 'Serverfel.')).toBe(
      true,
    )
    // performWrite already surfaced the error; this path claims NOTHING of its own.
    expect(successToast()).toBeUndefined()
    expect(toasts()).toHaveLength(1)
    // The dialog stays open, still armed on the same group.
    expect(dialog()).not.toBeNull()
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()
    // Nothing else moved: no reload, and the selection is intact.
    expect(listMock.mock.calls.length).toBe(callsBefore)
    expect(ticked(root)).toEqual([true])
  })

  // A failed READ is not a failed write: standard error, and NO PUT.
  it('surfaces a failed pre-write read and sends no PUT at all', async () => {
    groupGetMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountSelected([person({ id: 'p1' })], [0])

    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // PRECONDITION: the read really was attempted and really failed.
    expect(groupGetMock).toHaveBeenCalledTimes(1)
    expect(groupUpdateMock).not.toHaveBeenCalled()
    expect(toasts().some((item) => item.variant === 'error' && item.message === 'Serverfel.')).toBe(
      true,
    )
    expect(successToast()).toBeUndefined()
    // Still usable: open with the group picked, and the confirm idle rather than spinning.
    expect(dialog()).not.toBeNull()
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()
    expect(dialogConfirm().getAttribute('aria-busy')).toBeNull()
    expect(ticked(root)).toEqual([true])
  })

  // Reopening starts CLEAN: no armed group and no stale "already members" notice.
  it('starts unarmed and notice-free on every reopen', async () => {
    const loaded = groupFixture([{ person: { id: 'p1' } }])
    groupListMock.mockResolvedValue(groupPage([loaded]))
    groupGetMock.mockResolvedValue(loaded)
    const { root } = await mountSelected([person({ id: 'p1' })], [0])

    await openDialog(root)
    await pickGroup('Klass 7A')
    await confirmAdd()

    // PRECONDITION: the dialog really is armed and really is showing the notice.
    expect(text(dialog())).toContain('redan medlemmar')
    expect(dialogConfirm().getAttribute('disabled')).toBeNull()

    await click(dialogCancel()!)
    await openDialog(root)

    expect(dialogConfirm().getAttribute('disabled')).not.toBeNull()
    expect(text(dialog())).not.toContain('redan medlemmar')
  })
})

// ---------------------------------------------------------------------------
// D23 / UC-INF-74 phase 1 — THIS VIEW'S OWN data-testid surface, SEVEN ids. Five are
// CONDITIONAL, so each is asserted in a state where its element really renders.
// `testid()` throws unless exactly one element carries the id.
// ---------------------------------------------------------------------------
describe('PersonListView data-testid (D23 / UC-INF-74 phase 1)', () => {
  it('carries import-persons and create-person on the two HEADER buttons while rows exist', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })], null))
    const { root } = await mountView()

    // PRECONDITION: this is the non-empty state, so create-person is at its HEADER site.
    expect(root.querySelector('.empty-state')).toBeNull()

    // The quiet secondary entry to the bulk import (UC-PER-07).
    const importPersons = testid(root, 'import-persons')
    expect(importPersons.tagName).toBe('BUTTON')
    expect(importPersons.classList).toContain('app-button--secondary')

    const create = testid(root, 'create-person')
    expect(create.tagName).toBe('BUTTON')
    expect(create.classList).toContain('app-button--primary')

    const header = root.querySelector('.person-list__header-actions')!
    expect(header.querySelector('[data-testid="import-persons"]')).not.toBeNull()
    expect(header.querySelector('[data-testid="create-person"]')).not.toBeNull()
  })

  it('carries create-person on the EMPTY-STATE action when no persons exist', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    // PRECONDITION: the other of the two mutually exclusive sites is the live one.
    expect(root.querySelector('.empty-state')).not.toBeNull()
    expect(
      root.querySelector('.person-list__header')!.querySelector('[data-testid="create-person"]'),
    ).toBeNull()

    const create = testid(root, 'create-person')
    expect(create.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.empty-state__action')!.querySelector('[data-testid="create-person"]'),
    ).not.toBeNull()
    // The import entry stays available so an empty system can be seeded from a file.
    expect(testid(root, 'import-persons').tagName).toBe('BUTTON')
  })

  it('carries search-persons on the search INPUT (not filter-text, and not a bare search)', async () => {
    listMock.mockResolvedValue(page([person({ id: '1' })], null))
    const { root } = await mountView()

    const search = testid(root, 'search-persons')
    expect(search.tagName).toBe('INPUT')
    expect(search.getAttribute('type')).toBe('text')
    // A real server-side search, so it does NOT carry the other lists' `filter-text`.
    expect(root.querySelector('[data-testid="filter-text"]')).toBeNull()
  })

  it('carries clear-selection, add-to-group and delete-selected on the bar a LIVE selection creates', async () => {
    listMock.mockResolvedValue(
      page([person({ id: '1', familyName: 'Ett' }), person({ id: '2', familyName: 'Två' })], null),
    )
    const { root } = await mountView()

    // Nothing selected, so the whole bar — and all three ids with it — is absent.
    expect(root.querySelector('.person-list__selection')).toBeNull()
    expect(root.querySelector('[data-testid="clear-selection"]')).toBeNull()
    expect(root.querySelector('[data-testid="add-to-group"]')).toBeNull()
    expect(root.querySelector('[data-testid="delete-selected"]')).toBeNull()

    await click(rowBoxes(root)[0])

    // PRECONDITION: the bar really is showing, i.e. a row really is selected.
    expect(text(root)).toContain('Markerade rader: 1')

    const bar = root.querySelector('.person-list__selection')!
    const clearSelection = testid(root, 'clear-selection')
    const addToGroup = testid(root, 'add-to-group')
    const deleteSelected = testid(root, 'delete-selected')

    for (const button of [clearSelection, addToGroup, deleteSelected]) {
      expect(button.tagName).toBe('BUTTON')
    }
    expect(bar.querySelector('[data-testid="clear-selection"]')).not.toBeNull()
    expect(bar.querySelector('[data-testid="add-to-group"]')).not.toBeNull()
    expect(bar.querySelector('[data-testid="delete-selected"]')).not.toBeNull()

    // REQ-UX-17 / REQ-UX-18: two benign secondaries and the screen's ONE danger.
    expect(clearSelection.classList).toContain('app-button--secondary')
    expect(addToGroup.classList).toContain('app-button--secondary')
    expect(deleteSelected.classList).toContain('app-button--danger')

    // And all three go with the selection, which is the other half of "conditional".
    await click(clearSelection)
    expect(root.querySelector('[data-testid="clear-selection"]')).toBeNull()
    expect(root.querySelector('[data-testid="add-to-group"]')).toBeNull()
    expect(root.querySelector('[data-testid="delete-selected"]')).toBeNull()
  })

  it('carries load-more on the footer button that only exists while a cursor remains', async () => {
    listMock
      .mockResolvedValueOnce(page([person({ id: '1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([person({ id: '2' })], null)) // prefetch of page 2
    const { root } = await mountView()

    const loadMore = testid(root, 'load-more')
    expect(loadMore.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.person-list__footer')!.querySelector('[data-testid="load-more"]'),
    ).not.toBeNull()

    // …and it goes with the cursor.
    await click(loadMore)
    expect(root.querySelector('[data-testid="load-more"]')).toBeNull()
  })
})

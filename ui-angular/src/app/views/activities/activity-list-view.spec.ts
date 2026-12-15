import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { activities, ApiError, duties, groups, organisations, persons } from '@/api'
import type { Activity, ActivityListParams, ActivityType, ListResponse, Organisation } from '@/api'
import { useToast } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { i18n, t } from '@/i18n'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { ActivityListView } from './activity-list-view'
import { text, userActions } from '../../../testing/helpers'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHODS are spied.
// `activities.list` backs the list; `organisations.lookup` is the ONE batch lookup this
// screen makes per page. `groups/duties/persons.lookup` and every `get` are spied PURELY so
// the tests can prove the list never touches them. `presentError` stays real (it toasts).
let listMock: MockInstance<typeof activities.list>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let groupLookupMock: MockInstance<typeof groups.lookup>
let dutyLookupMock: MockInstance<typeof duties.lookup>
let personLookupMock: MockInstance<typeof persons.lookup>
let activityGetMock: MockInstance<typeof activities.get>
let orgGetMock: MockInstance<typeof organisations.get>
let groupGetMock: MockInstance<typeof groups.get>
let dutyGetMock: MockInstance<typeof duties.get>
let personGetMock: MockInstance<typeof persons.get>

/** The 5 ActivityType literals, in contract order (the wire values, REQ-UX-13). */
const ACTIVITY_TYPES: ActivityType[] = [
  'Undervisning',
  'Elevaktivitet',
  'Provaktivitet',
  'Läraraktivitet',
  'Övrigt',
]

/** The ingest shape: references carrying NOTHING but the id (REQ-BE-02). */
function activity(overrides: Partial<Activity> & { id: string }): Activity {
  return {
    displayName: `Aktivitet ${overrides.id}`,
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

function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

/** Lookup mock that resolves every id it is asked about. */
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
  { path: 'activities', component: ActivityListView },
  // UC-ACT-02 — the target of this screen's one primary action.
  { path: 'activities/new', component: Stub },
  { path: 'activities/:id', component: Stub },
  // The organisation picker's dependency-order create link (UC-X-01).
  { path: 'organisations/new', component: Stub },
]

let harness: RouterTestingHarness

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/activities')
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, router: TestBed.inject(Router) }
}

/** The params object of the Nth `activities.list` call. */
function callParams(n = 0): ActivityListParams {
  return listMock.mock.calls[n][0] as ActivityListParams
}

const rows = (root: Element) => [...root.querySelectorAll('tbody tr')]
const cells = (row: Element) => [...row.querySelectorAll('td')].map((td) => text(td).trim())
const buttons = (root: Element) => [...root.querySelectorAll('button')]
const loadMoreButton = (root: Element) => buttons(root).find((b) => text(b).includes('Hämta fler'))
const headerButtons = (root: Element) => root.querySelectorAll('thead button')

const { click, setValue } = userActions(() => harness.fixture)

/** VTU `findComponent(ReferencePicker).vm.$emit('update:modelValue', v)`: the picker's output. */
async function pickOrganisation(value: string) {
  const picker = harness.fixture.debugElement.query(By.directive(ReferencePicker))
  ;(picker.componentInstance as ReferencePicker).valueChange.emit(value)
  await settle(harness.fixture)
}

const unexpected = () => Promise.reject(new Error('unexpected call'))

beforeEach(() => {
  listMock = vi.spyOn(activities, 'list')
  // The default lookup resolves NOTHING, so tests that do not care about the organisation
  // name exercise the degraded path (embedded name / id fallback).
  orgLookupMock = vi.spyOn(organisations, 'lookup').mockResolvedValue(page([]))
  groupLookupMock = vi.spyOn(groups, 'lookup').mockResolvedValue(page([]))
  dutyLookupMock = vi.spyOn(duties, 'lookup').mockResolvedValue(page([]))
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page([]))
  activityGetMock = vi.spyOn(activities, 'get').mockImplementation(unexpected)
  orgGetMock = vi.spyOn(organisations, 'get').mockImplementation(unexpected)
  groupGetMock = vi.spyOn(groups, 'get').mockImplementation(unexpected)
  dutyGetMock = vi.spyOn(duties, 'get').mockImplementation(unexpected)
  personGetMock = vi.spyOn(persons, 'get').mockImplementation(unexpected)
  // The organisation picker's own search: never opened here, so never reached.
  vi.spyOn(organisations, 'list').mockResolvedValue(page([]))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ActivityListView (UC-ACT-01 list)', () => {
  // The row's own identity needs NO lookup; the organisation name comes from the one batch
  // lookup, and the group/teacher columns are COUNTS — the names are the detail page's job.
  it('renders displayName, the activityType label, the resolved organisation name and the group/teacher counts', async () => {
    listMock.mockResolvedValue(
      page([
        activity({
          id: 'a1',
          displayName: 'Matematik 7A',
          activityType: 'Provaktivitet',
          groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }],
          teachers: [{ duty: { id: 'd1' } }, { duty: { id: 'd2' } }],
          organisation: { id: 'org-1' },
        }),
      ]),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    const row = cells(rows(root)[0])
    expect(row[0]).toBe('Matematik 7A')
    // The localised type label, not the raw enum literal path.
    expect(row[1]).toBe('Provaktivitet')
    expect(row[2]).toBe('Vasa skola')
    // Counts, not names.
    expect(row[3]).toBe('3')
    expect(row[4]).toBe('2')
    // The modified date renders (locale date derived from meta.modified).
    expect(row[5].length).toBeGreaterThan(0)
  })

  it('renders an em dash for an activity with no activityType (it is optional) and 0 teachers', async () => {
    listMock.mockResolvedValue(
      page([activity({ id: 'a1', activityType: undefined, teachers: undefined })]),
    )
    resolveAllOrganisations()
    const { root } = await mountView()

    const row = cells(rows(root)[0])
    expect(row[1]).toBe('—')
    expect(row[4]).toBe('0')
  })

  // THE CORE of the list/detail cost split: ONE lookup for a whole page, and NOT the
  // two-hop teacher chain.
  it('issues exactly ONE organisations.lookup for a page of 20 activities, no per-row GET, and NO duties/persons/groups lookup at all', async () => {
    const data = Array.from({ length: 20 }, (_, i) =>
      activity({
        id: `a${i + 1}`,
        // Two organisations across twenty rows: the batch is the DISTINCT set.
        organisation: { id: i < 10 ? 'org-1' : 'org-2' },
        groups: [{ id: `g${i + 1}` }],
        teachers: [{ duty: { id: `d${i + 1}` } }],
      }),
    )
    listMock.mockResolvedValue(page(data))
    resolveAllOrganisations()
    const { root } = await mountView()

    // TWO calls for the whole page, CONSTANT in N.
    expect(listMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1', 'org-2'] })

    // THE POINT OF THE SPLIT: no teacher chain, no group names.
    expect(dutyLookupMock).not.toHaveBeenCalled()
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(groupLookupMock).not.toHaveBeenCalled()

    // The N+1 this screen must not have: not a single per-row GET, of any kind.
    expect(activityGetMock).not.toHaveBeenCalled()
    expect(orgGetMock).not.toHaveBeenCalled()
    expect(groupGetMock).not.toHaveBeenCalled()
    expect(dutyGetMock).not.toHaveBeenCalled()
    expect(personGetMock).not.toHaveBeenCalled()
    expect(rows(root)).toHaveLength(20)
  })

  it('load-more looks up ONLY the new page ids, and the speculative prefetch looks up nothing', async () => {
    const page1 = [
      activity({ id: 'a1', organisation: { id: 'org-1' } }),
      activity({ id: 'a2', organisation: { id: 'org-1' } }),
    ]
    const page2 = [
      activity({ id: 'a3', organisation: { id: 'org-2' } }),
      // An already-resolved reference, deliberately repeated on page 2.
      activity({ id: 'a4', organisation: { id: 'org-1' } }),
    ]
    listMock
      .mockResolvedValueOnce(page(page1, 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page(page2, null)) // prefetch of page 2
    resolveAllOrganisations()
    const { root } = await mountView()

    // Page 2 was already FETCHED (prefetch) but is not on screen, so it bought no lookups.
    expect(listMock).toHaveBeenCalledTimes(2)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1'] })

    await click(loadMoreButton(root)!)

    // ONE more call, carrying ONLY what page 2 adds.
    expect(orgLookupMock).toHaveBeenCalledTimes(2)
    expect(orgLookupMock.mock.calls[1][0]).toEqual({ ids: ['org-2'] })
    expect(rows(root)).toHaveLength(4)
  })

  it('sends ONLY { pageToken } on token-bearing fetches (no organisation, no sortkey, no limit)', async () => {
    listMock
      .mockResolvedValueOnce(page([activity({ id: 'a1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([activity({ id: 'a2' })], 'CURSOR-3')) // prefetch of page 2
      .mockResolvedValueOnce(page([activity({ id: 'a3' })], null)) // prefetch after load-more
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

  // The same rule under the condition that actually breaks it: an organisation filter on the
  // query and a sort clicked.
  it('keeps token-bearing fetches token-only with an organisation filter AND a sort active', async () => {
    listMock.mockImplementation(async (params) => {
      const p = (params ?? {}) as ActivityListParams
      if (p.pageToken === 'CURSOR-2') return page([activity({ id: 'a2' })], 'CURSOR-3')
      if (p.pageToken === 'CURSOR-3') return page([activity({ id: 'a3' })], null)
      return page([activity({ id: 'a1' })], 'CURSOR-2')
    })
    const { root } = await mountView()

    // Put a server-side filter and a (client-side) sort on the live query.
    await pickOrganisation('org-7')
    await click(headerButtons(root)[0])

    // The filter re-query IS a first-page fetch: filter + limit, never a `sortkey`.
    const fresh = callParams(listMock.mock.calls.length - 2)
    expect(fresh.organisation).toBe('org-7')
    expect(fresh.sortkey).toBeUndefined()
    expect(fresh.limit).toBe(50)

    listMock.mockClear()
    await click(loadMoreButton(root)!)

    // Every subsequent token-bearing call carries the token and NOTHING else.
    expect(listMock.mock.calls.length).toBeGreaterThan(0)
    for (const [params] of listMock.mock.calls) {
      expect(Object.keys((params ?? {}) as ActivityListParams)).toEqual(['pageToken'])
    }
  })

  it('sends organisation as a SINGLE value (not an array) and re-queries from page one', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
    await mountView()
    listMock.mockClear()

    // The canonical ReferencePicker produces the id; emit its exact output.
    await pickOrganisation('org-7')

    expect(listMock).toHaveBeenCalledTimes(1)
    // §7.1: a scalar for /activities — NOT the repeated array /groups uses.
    expect(callParams(0).organisation).toBe('org-7')
    expect(Array.isArray(callParams(0).organisation)).toBe(false)
    // Changing the filter resets paging: no pageToken carried into the query.
    expect(callParams(0).pageToken).toBeUndefined()
  })

  it('clearing the organisation filter restores the unfiltered list', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
    const { root } = await mountView()

    await pickOrganisation('org-7')

    listMock.mockClear()
    const clear = buttons(root).find((b) => text(b).trim() === 'Rensa filter')
    expect(clear).toBeTruthy()
    await click(clear!)

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(callParams(0).organisation).toBeUndefined()
  })

  // UC-INF-09 — sorting is CLIENT-SIDE (decision D1). `activityType` and the `organisation`
  // REFERENCE column are sortable — the latter by the resolved LABEL. The counts are not.
  describe('client-side sorting (UC-INF-09 / D1)', () => {
    function column(root: Element, index: number) {
      return rows(root).map((row) => cells(row)[index])
    }

    it('offers displayName, activityType, organisation and meta.modified as sortable', async () => {
      listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
      const { root } = await mountView()
      expect(headerButtons(root)).toHaveLength(4)
    })

    it('reorders on the displayName header, both directions, with NO re-query', async () => {
      listMock.mockResolvedValue(
        page(
          [
            activity({ id: 'a1', displayName: 'Ängström matematik' }),
            activity({ id: 'a2', displayName: 'Zetterberg fysik' }),
            activity({ id: 'a3', displayName: 'Åkesson kemi' }),
          ],
          null,
        ),
      )
      resolveAllOrganisations()
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length
      const lookupsAfterLoad = orgLookupMock.mock.calls.length

      const header = () => headerButtons(root)[0]
      await click(header())
      // sv-SE collation: å/ä/ö sort AFTER z.
      expect(column(root, 0)).toEqual(['Zetterberg fysik', 'Åkesson kemi', 'Ängström matematik'])

      await click(header())
      expect(column(root, 0)).toEqual(['Ängström matematik', 'Åkesson kemi', 'Zetterberg fysik'])

      // Neither the list nor the organisation lookup was re-issued.
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
      expect(orgLookupMock.mock.calls.length).toBe(lookupsAfterLoad)
      for (const [params] of listMock.mock.calls) {
        expect((params as ActivityListParams | undefined)?.sortkey).toBeUndefined()
      }
    })

    it('sorts the organisation column by the RESOLVED NAME, not the id', async () => {
      // The ids sort in the OPPOSITE order to the names they resolve to.
      listMock.mockResolvedValue(
        page(
          [
            activity({ id: 'a1', displayName: 'Först', organisation: { id: 'org-aaa' } }),
            activity({ id: 'a2', displayName: 'Sedan', organisation: { id: 'org-zzz' } }),
          ],
          null,
        ),
      )
      orgLookupMock.mockResolvedValue(
        page([organisation('org-aaa', 'Öbergsskolan'), organisation('org-zzz', 'Almhults skola')]),
      )
      const { root } = await mountView()

      const header = () => headerButtons(root)[2]
      await click(header())
      expect(column(root, 2)).toEqual(['Almhults skola', 'Öbergsskolan'])

      await click(header())
      expect(column(root, 2)).toEqual(['Öbergsskolan', 'Almhults skola'])
    })

    it('sorts activityType by its LABEL and puts a row without one last, both ways', async () => {
      listMock.mockResolvedValue(
        page(
          [
            activity({ id: 'a1', displayName: 'Utan typ', activityType: undefined }),
            activity({ id: 'a2', displayName: 'Övrigt', activityType: 'Övrigt' }),
            activity({ id: 'a3', displayName: 'Elev', activityType: 'Elevaktivitet' }),
          ],
          null,
        ),
      )
      resolveAllOrganisations()
      const { root } = await mountView()

      const header = () => headerButtons(root)[1]
      await click(header())
      // Labels, not the raw literals: 'Elevaktivitet' < 'Övrigt' in sv-SE.
      expect(column(root, 1)).toEqual(['Elevaktivitet', 'Övrigt', '—'])

      await click(header())
      expect(column(root, 1)).toEqual(['Övrigt', 'Elevaktivitet', '—'])

      expect(text(root)).not.toContain('undefined')
    })

    it('sorts the modified column and puts a row with no meta last', async () => {
      listMock.mockResolvedValue(
        page(
          [
            activity({ id: 'a1', displayName: 'Mellan' }),
            activity({ id: 'a2', displayName: 'Utan datum', meta: undefined }),
            activity({
              id: 'a3',
              displayName: 'Äldst',
              meta: { created: '2023-01-01T08:00:00Z', modified: '2023-01-02T08:00:00Z' },
            }),
          ],
          null,
        ),
      )
      resolveAllOrganisations()
      const { root } = await mountView()

      await click(headerButtons(root)[3])
      expect(column(root, 0)).toEqual(['Äldst', 'Mellan', 'Utan datum'])
    })

    it('applies the text filter first and the sort second (both, composed)', async () => {
      listMock.mockResolvedValue(
        page(
          [
            activity({ id: 'a1', displayName: 'Matematik B' }),
            activity({ id: 'a2', displayName: 'Fysik A' }),
            activity({ id: 'a3', displayName: 'Matematik A' }),
          ],
          null,
        ),
      )
      resolveAllOrganisations()
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      await setValue(testid(root, 'filter-text'), 'matematik')
      await click(headerButtons(root)[0])

      expect(column(root, 0)).toEqual(['Matematik A', 'Matematik B'])
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    })

    it('states the sort scope while pages remain, and drops it once everything is loaded', async () => {
      listMock
        .mockResolvedValueOnce(page([activity({ id: 'a1' })], 'CURSOR-2')) // initial load
        .mockResolvedValueOnce(page([activity({ id: 'a2' })], null)) // prefetch of page 2
      resolveAllOrganisations()
      const { root } = await mountView()

      expect(text(root)).toContain('Sorterar hämtade rader')

      await click(loadMoreButton(root)!)

      expect(text(root)).not.toContain('Sorterar hämtade rader')
    })
  })

  it('keeps the rows usable when the lookup fails: id fallback, a quiet notice, no toast', async () => {
    listMock.mockResolvedValue(
      page([
        activity({ id: 'a1', displayName: 'Matematik 7A', organisation: { id: 'org-1' } }),
        // A reference the EXPOSE read path did expand: step 2 of the precedence.
        activity({
          id: 'a2',
          displayName: 'Svenska 8B',
          organisation: { id: 'org-2', displayName: 'Björk skola' },
        }),
      ]),
    )
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountView()

    // The rows still render, degraded to the id; the activity's own fields are unaffected.
    const row = cells(rows(root)[0])
    expect(row[0]).toBe('Matematik 7A')
    expect(row[1]).toBe('Undervisning')
    expect(row[2]).toBe('org-1')
    expect(cells(rows(root)[1])[2]).toBe('Björk skola')

    // A quiet inline notice, NOT a blocking error and NOT a toast.
    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('hittades inte')
  })

  // The lookup result is NOT 1:1 with the request: the endpoint silently omits ids.
  it('marks an organisation the lookup was asked about but did not return', async () => {
    listMock.mockResolvedValue(
      page([
        activity({ id: 'a1', organisation: { id: 'org-1' } }),
        activity({ id: 'a2', organisation: { id: 'org-gone' } }),
      ]),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()

    expect(cells(rows(root)[0])[2]).toBe('Vasa skola')
    expect(cells(rows(root)[1])[2]).toBe('org-gone (hittades inte)')
  })

  // The lookup runs AFTER the rows are applied, so real rows are on screen while the name is
  // still in flight. That cell must not show the raw UUID.
  it('shows a quiet placeholder instead of the raw id while the lookup is in flight', async () => {
    listMock.mockResolvedValue(
      page([
        activity({ id: 'a1', organisation: { id: 'org-uuid-1' } }),
        // Already carries an embedded name: renders at once, NEVER a placeholder.
        activity({ id: 'a2', organisation: { id: 'org-uuid-2', displayName: 'Björk skola' } }),
      ]),
    )
    const gate = deferred<ListResponse<Organisation>>()
    orgLookupMock.mockReturnValue(gate.promise)

    const { root } = await mountView()

    expect(cells(rows(root)[0])[2]).toBe('Hämtar…')
    // THE POINT: no UUID ever reaches the reader.
    expect(text(root)).not.toContain('org-uuid-1')
    expect(cells(rows(root)[1])[2]).toBe('Björk skola')

    gate.resolve(page([organisation('org-uuid-1', 'Vasa skola')]))
    await settle(harness.fixture)

    expect(cells(rows(root)[0])[2]).toBe('Vasa skola')
    expect(text(root)).not.toContain('Hämtar…')
  })

  it('filters loaded rows client-side over the name and the resolved organisation, without any extra API call', async () => {
    listMock.mockResolvedValue(
      page([
        activity({ id: 'a1', displayName: 'Matematik 7A', organisation: { id: 'org-1' } }),
        activity({ id: 'a2', displayName: 'Svenska 8B', organisation: { id: 'org-1' } }),
      ]),
    )
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    await setValue(testid(root, 'filter-text'), 'svenska')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('Svenska 8B')
    expect(text(root)).not.toContain('Matematik 7A')
    // No network call for the client-side filter — of any kind.
    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
  })

  it('navigates to /activities/:id on row click', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a42' })]))
    const { root, router } = await mountView()

    // The click lands on the <tr> itself (not the first cell's link): the row-click path.
    await click(root.querySelector('tbody tr')!)

    // Route names do not exist in Angular: the outcome is asserted.
    expect(router.url).toBe('/activities/a42')
  })

  it('shows the empty state when there are no activities and no filter', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga aktiviteter ännu')
    // An empty page has no ids → no lookups at all.
    expect(orgLookupMock).not.toHaveBeenCalled()
  })

  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state.
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(text(root)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(root)).not.toContain('Inga aktiviteter ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(buttons(root).some((b) => text(b).trim() === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga aktiviteter ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()
    expect(root.querySelector('.activity-list')).not.toBeNull()
  })

  // REQ-UX-18: exactly one filled button per screen — in the header when rows exist, in the
  // empty state when they do not, never both.
  describe('create action (UC-ACT-02 integration)', () => {
    it('shows exactly one primary button (the header create action) when rows exist', async () => {
      listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
      const { root } = await mountView()

      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny aktivitet')
    })

    it('the header create button navigates to the create route', async () => {
      listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
      const { root, router } = await mountView()

      const create = buttons(root).find((b) => text(b).trim() === 'Ny aktivitet')
      await click(create!)

      expect(router.url).toBe('/activities/new')
    })

    it('offers the create action in the empty state (and still exactly one primary)', async () => {
      listMock.mockResolvedValue(page([], null))
      const { root, router } = await mountView()

      expect(text(root)).toContain('Inga aktiviteter ännu')
      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny aktivitet')

      await click(primaries[0])
      expect(router.url).toBe('/activities/new')
    })
  })

  // The ActivityType literals are the WIRE values and are used verbatim as i18n keys, so
  // this pins that every one of them RESOLVES in both catalogs rather than falling back.
  it('has an activityType label for all 5 literals in both catalogs', () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const type of ACTIVITY_TYPES) {
        const key = `activities.activityType.${type}`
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
// `create-activity` in BOTH of its mutually exclusive sites. `testid()` throws unless
// exactly one element carries the id.
// ---------------------------------------------------------------------------
describe('ActivityListView data-testid (D23 / UC-INF-74 phase 1)', () => {
  it('carries create-activity on the HEADER button while rows exist', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
    const { root } = await mountView()

    // PRECONDITION: this is the non-empty state, so it is the HEADER site of the two.
    expect(root.querySelector('.empty-state')).toBeNull()

    const create = testid(root, 'create-activity')
    expect(create.tagName).toBe('BUTTON')
    expect(create.classList).toContain('app-button--primary')
    expect(
      root
        .querySelector('.activity-list__header')!
        .querySelector('[data-testid="create-activity"]'),
    ).not.toBeNull()
  })

  it('carries create-activity on the EMPTY-STATE action when no activities exist', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    // PRECONDITION: the other of the two mutually exclusive sites is the live one.
    expect(root.querySelector('.empty-state')).not.toBeNull()
    expect(root.querySelector('.activity-list__header button')).toBeNull()

    const create = testid(root, 'create-activity')
    expect(create.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.empty-state__action')!.querySelector('[data-testid="create-activity"]'),
    ).not.toBeNull()
  })

  it('carries filter-text on the text INPUT and filter-school-unit on the picker COMBOBOX', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
    const { root } = await mountView()

    const textInput = testid(root, 'filter-text')
    expect(textInput.tagName).toBe('INPUT')
    expect(textInput.getAttribute('type')).toBe('text')

    // The id must be on the combobox the user types into — not on the FormField wrapper,
    // and not on the picker's own host.
    const organisationInput = testid(root, 'filter-school-unit')
    expect(organisationInput.tagName).toBe('INPUT')
    expect(organisationInput.getAttribute('role')).toBe('combobox')
  })

  it('carries clear-filters on the button that only exists once a filter is active', async () => {
    listMock.mockResolvedValue(page([activity({ id: 'a1' })], null))
    const { root } = await mountView()

    // The state that makes the assertion below mean anything: no filter, no button.
    expect(root.querySelector('[data-testid="clear-filters"]')).toBeNull()

    await setValue(testid(root, 'filter-text'), 'matematik')

    const clear = testid(root, 'clear-filters')
    expect(clear.tagName).toBe('BUTTON')
    expect(clear.classList).toContain('app-button--secondary')
    expect(
      root.querySelector('.filter-row__actions')!.querySelector('[data-testid="clear-filters"]'),
    ).not.toBeNull()
  })

  it('carries load-more on the footer button that only exists while a cursor remains', async () => {
    listMock
      .mockResolvedValueOnce(page([activity({ id: 'a1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([activity({ id: 'a2' })], null)) // prefetch of page 2
    const { root } = await mountView()

    const loadMore = testid(root, 'load-more')
    expect(loadMore.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.activity-list__footer')!.querySelector('[data-testid="load-more"]'),
    ).not.toBeNull()

    // …and it goes with the cursor, which proves the state above was the one that renders it.
    await click(loadMore)
    expect(root.querySelector('[data-testid="load-more"]')).toBeNull()
  })
})

import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { buildQuery, organisations } from '@/api'
import type { ListResponse, Organisation, OrganisationListParams } from '@/api'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { OrganisationListView } from './organisation-list-view'
import { text } from '../../../testing/helpers'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHOD is spied.
// `buildQuery` is the REAL serializer — the wire-value regression below depends on that.
let listMock: MockInstance<typeof organisations.list>

/** `modified: null` builds a row with NO `meta` at all (absent-value sorting). */
function org(
  id: string,
  displayName: string,
  schoolUnitCode: string,
  modified: string | null = '2024-06-01T09:30:00Z',
): Organisation {
  return {
    id,
    displayName,
    schoolUnitCode,
    ...(modified === null ? {} : { meta: { created: '2024-01-01T08:00:00Z', modified } }),
  }
}

function page(data: Organisation[], pageToken: string | null = null): ListResponse<Organisation> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'organisations', component: OrganisationListView },
  { path: 'organisations/new', component: Stub },
  { path: 'organisations/:id', component: Stub },
]

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  const harness = await RouterTestingHarness.create('/organisations')
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, harness, router: TestBed.inject(Router) }
}

/** The params object of the Nth `organisations.list` call. */
function callParams(n = 0): OrganisationListParams {
  return listMock.mock.calls[n][0] as OrganisationListParams
}

const rows = (root: Element) => [...root.querySelectorAll('tbody tr')]
const buttons = (root: Element) => [...root.querySelectorAll('button')]
const button = (root: Element, label: string) => buttons(root).find((b) => text(b).includes(label))

/** VTU `setValue`: write the value, fire `input`, let Angular render. */
async function setValue(harness: RouterTestingHarness, el: Element, value: string) {
  ;(el as HTMLInputElement).value = value
  el.dispatchEvent(new Event('input'))
  await settle(harness.fixture)
}

async function click(harness: RouterTestingHarness, el: Element) {
  ;(el as HTMLElement).click()
  await settle(harness.fixture)
}

beforeEach(() => {
  listMock = vi.spyOn(organisations, 'list')
})

describe('OrganisationListView (UC-ORG-01 list)', () => {
  it('renders rows from a mocked {data, pageToken} response', async () => {
    listMock.mockResolvedValue(
      page([org('1', 'Vasa skola', 'SU-100'), org('2', 'Nobel', 'SU-200')]),
    )
    const { root } = await mountView()

    expect(rows(root)).toHaveLength(2)
    expect(text(root)).toContain('Vasa skola')
    expect(text(root)).toContain('SU-100')
    expect(text(root)).toContain('Nobel')
    expect(text(root)).toContain('SU-200')
  })

  it('appends the next page via pageToken on load-more, then hides it when exhausted', async () => {
    // First page carries a cursor; the prefetch of page 2 returns no further cursor.
    listMock
      .mockResolvedValueOnce(page([org('1', 'A', 'SU-1')], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([org('2', 'B', 'SU-2')], null)) // prefetch of page 2
    const { root, harness } = await mountView()

    // Load-more button is visible while there is a cursor.
    const loadMore = button(root, 'Hämta fler')
    expect(loadMore).toBeTruthy()

    await click(harness, loadMore!)

    // Page 2 appended; the prefetch used the returned cursor.
    expect(rows(root)).toHaveLength(2)
    expect(callParams(1).pageToken).toBe('CURSOR-2')
    // Cursor is now null → the load-more affordance is gone.
    expect(buttons(root).some((b) => text(b).includes('Hämta fler'))).toBe(false)
  })

  it('sends ONLY pageToken on token-bearing fetches (gateway 400s pageToken + meta.* filters)', async () => {
    // Regression: RequestHelper.queryParamsValid rejects any request combining
    // `pageToken` with the meta.* date filters, and the token already encodes the
    // original query (filters, limit) — so with a date filter active, every
    // subsequent-page request must carry pageToken and nothing else.
    listMock.mockResolvedValueOnce(page([org('1', 'A', 'SU-1')], null)) // initial load
    const { root, harness } = await mountView()

    // Activate a sort. UC-INF-09: this is CLIENT-SIDE, so it issues no request at
    // all — it is here to prove an active sort cannot leak into a later query.
    await click(harness, root.querySelectorAll('thead button')[0])

    // …then the server-side date filter (reloads page 1).
    listMock.mockReset()
    listMock
      .mockResolvedValueOnce(page([org('2', 'B', 'SU-2')], 'CURSOR-2')) // filter reload (page 1)
      .mockResolvedValueOnce(page([org('3', 'C', 'SU-3')], 'CURSOR-3')) // prefetch of page 2
      .mockResolvedValueOnce(page([org('4', 'D', 'SU-4')], null)) // prefetch after load-more
    await setValue(harness, root.querySelector('input[type="date"]')!, '2024-05-01')

    // The first-page reload carries the full param set — and never `sortkey`. The value is a
    // full RFC 3339 offset date-time for the START of the picked day (see utils/queryDate).
    expect(callParams(0)['meta.modified.after']).toMatch(/^2024-05-01T00:00:00(Z|[+-]\d{2}:\d{2})$/)
    expect(callParams(0).sortkey).toBeUndefined()
    expect(callParams(0).limit).toBeDefined()
    // …but the token-bearing prefetch of page 2 sends ONLY { pageToken }.
    expect(Object.keys(callParams(1))).toEqual(['pageToken'])
    expect(callParams(1).pageToken).toBe('CURSOR-2')

    // Load-more issues the next token-bearing request — again ONLY { pageToken }.
    await click(harness, button(root, 'Hämta fler')!)

    const loadMoreParams = callParams(2)
    expect(Object.keys(loadMoreParams)).toEqual(['pageToken'])
    expect(loadMoreParams.pageToken).toBe('CURSOR-3')
    expect(loadMoreParams['meta.modified.after']).toBeUndefined()
    expect(loadMoreParams.sortkey).toBeUndefined()
    expect(loadMoreParams.limit).toBeUndefined()
  })

  it('filters loaded rows client-side without any extra API call', async () => {
    listMock.mockResolvedValue(
      page([org('1', 'Vasa skola', 'SU-1'), org('2', 'Nobel', 'SU-2')], null),
    )
    const { root, harness } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    await setValue(harness, root.querySelector('input[type="text"]')!, 'vasa')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('Vasa skola')
    expect(text(root)).not.toContain('Nobel')
    // No network call was made for the client-side filter.
    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
  })

  // REGRESSION, and SILENT: a row with no `displayName` (optional in organisation.schema.json)
  // made `filteredRows` throw, so the table kept its last good value — every row, unfiltered.
  // So this test asserts on the ROW SET, never on the absence of a console error.
  it('filters past a row with NO displayName instead of silently returning everything', async () => {
    const nameless = { id: '2', schoolUnitCode: 'SU-2' } as unknown as Organisation
    listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-1'), nameless], null))
    const { root, harness } = await mountView()

    // Both rows render before the search.
    expect(rows(root)).toHaveLength(2)

    await setValue(harness, root.querySelector('input[type="text"]')!, 'vasa')

    // The search ACTUALLY narrowed. Without the `?? ''` this stays at 2.
    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('Vasa skola')
    expect(text(root)).not.toContain('SU-2')
    expect(text(root)).not.toContain('undefined')
  })

  // The other half: a nameless row stays findable by its (schema-required) schoolUnitCode.
  it('still finds a row with no displayName by its schoolUnitCode', async () => {
    const nameless = { id: '2', schoolUnitCode: 'SU-2' } as unknown as Organisation
    listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-1'), nameless], null))
    const { root, harness } = await mountView()

    await setValue(harness, root.querySelector('input[type="text"]')!, 'su-2')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('SU-2')
    expect(text(root)).not.toContain('Vasa skola')
  })

  // Pins the ORDER a user sees (blanks-last in both directions), not the `sortValue` spelling.
  it('sorts a row with no displayName LAST in both directions (blanks-last, no fallback)', async () => {
    const nameless = { id: '3', schoolUnitCode: 'SU-3' } as unknown as Organisation
    listMock.mockResolvedValue(
      page([org('1', 'Vasa skola', 'SU-1'), nameless, org('2', 'Nobel', 'SU-2')], null),
    )
    const { root, harness } = await mountView()

    const header = () => root.querySelectorAll('thead button')[0]

    await click(harness, header())
    expect(renderedNames(root)).toEqual(['Nobel', 'Vasa skola', ''])

    await click(harness, header())
    expect(renderedNames(root)).toEqual(['Vasa skola', 'Nobel', ''])
  })

  it('sends meta.modified.after as the dotted param when the date filter is applied', async () => {
    listMock.mockResolvedValue(page([org('1', 'A', 'SU-1')], null))
    const { root, harness } = await mountView()
    listMock.mockClear()

    await setValue(harness, root.querySelector('input[type="date"]')!, '2024-05-01')

    expect(listMock).toHaveBeenCalled()
    // The VALUE is the start of the picked day as an offset date-time, not the raw picker value.
    expect(callParams(0)['meta.modified.after']).toMatch(/^2024-05-01T00:00:00(Z|[+-]\d{2}:\d{2})$/)
  })

  // Regression for the 400 that shipped: the picker's `YYYY-MM-DD` used to go on the wire
  // verbatim. This checks the value is PARSEABLE, through the real `buildQuery` — the only
  // place the percent-encoding of the `+` offset can be observed.
  it('puts a parseable RFC 3339 timestamp on the wire, with no bare `+`', async () => {
    listMock.mockResolvedValue(page([org('1', 'A', 'SU-1')], null))
    const { root, harness } = await mountView()
    listMock.mockClear()

    await setValue(harness, root.querySelector('input[type="date"]')!, '2024-05-01')

    const sent = callParams(0)['meta.modified.after'] as string
    // Not the raw picker value.
    expect(sent).not.toBe('2024-05-01')
    // Date + time + a real offset (the RUNNER's zone, so matched as a shape).
    expect(sent).toMatch(/^2024-05-01T00:00:00(Z|[+-]\d{2}:\d{2})$/)
    // And it really denotes local midnight on the picked day.
    const parsed = new Date(sent)
    expect(Number.isNaN(parsed.getTime())).toBe(false)
    expect(parsed.getFullYear()).toBe(2024)
    expect(parsed.getMonth()).toBe(4)
    expect(parsed.getDate()).toBe(1)
    expect(parsed.getHours()).toBe(0)

    // A `+` offset MUST be percent-encoded: a bare `+` decodes to a space (a 400).
    const query = buildQuery(callParams(0) as object)
    expect(query).not.toMatch(/=[^&]*\+/)
    expect(new URLSearchParams(query).get('meta.modified.after')).toBe(sent)
  })

  it('shows the empty state copy when there are no rows', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()
    expect(text(root)).toContain('Inga skolenheter ännu')
  })

  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state. BOTH
  // directions, or the pair proves nothing.
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(text(root)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(root)).not.toContain('Inga skolenheter ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(buttons(root).some((b) => text(b).trim() === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga skolenheter ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()
    // View still renders, no throw.
    expect(root.querySelector('.org-list')).not.toBeNull()
    expect(rows(root).length).toBeGreaterThanOrEqual(0)
  })

  it('navigates to the detail route on row click', async () => {
    listMock.mockResolvedValue(page([org('42', 'Vasa skola', 'SU-1')], null))
    const { root, harness, router } = await mountView()

    // The click lands on the <tr> itself (not the first cell's link): the row-click path.
    await click(harness, root.querySelector('tbody tr')!)

    // Route names do not exist in Angular: the outcome is asserted (04 §3).
    expect(router.url).toBe('/organisations/42')
  })

  // UC-INF-09 — sorting is CLIENT-SIDE (decision D1): no `sortkey` round trip.
  describe('client-side sorting (UC-INF-09 / D1)', () => {
    it('reorders the loaded rows on a header click — both directions, NO re-query', async () => {
      listMock.mockResolvedValue(
        page([org('1', 'Vasa skola', 'SU-1'), org('2', 'Nobel', 'SU-2')], null),
      )
      const { root, harness } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      const header = () => root.querySelectorAll('thead button')[0]
      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Nobel', 'Vasa skola'])

      // Second click flips to descending.
      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Vasa skola', 'Nobel'])

      // The whole point: not one request, and no `sortkey` anywhere.
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
      for (const [params] of listMock.mock.calls) {
        expect((params as Record<string, unknown> | undefined)?.['sortkey']).toBeUndefined()
      }
    })

    it('sorts the modified column, both directions, without a request', async () => {
      listMock.mockResolvedValue(
        page(
          [
            org('1', 'Mellan', 'SU-1', '2024-06-01T09:30:00Z'),
            org('2', 'Äldst', 'SU-2', '2023-01-01T09:30:00Z'),
            org('3', 'Nyast', 'SU-3', '2025-03-01T09:30:00Z'),
          ],
          null,
        ),
      )
      const { root, harness } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      const header = () => root.querySelectorAll('thead button')[1]
      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Äldst', 'Mellan', 'Nyast'])

      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Nyast', 'Mellan', 'Äldst'])

      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    })

    it('collates å/ä/ö after z (sv-SE), which a naive string compare gets wrong', async () => {
      listMock.mockResolvedValue(
        page(
          [
            org('1', 'Öbergsskolan', 'SU-1'),
            org('2', 'Ängströmskolan', 'SU-2'),
            org('3', 'Zetterbergsskolan', 'SU-3'),
            org('4', 'Åkessonskolan', 'SU-4'),
          ],
          null,
        ),
      )
      const { root, harness } = await mountView()

      await click(harness, root.querySelectorAll('thead button')[0])

      expect(renderedNames(root)).toEqual([
        'Zetterbergsskolan',
        'Åkessonskolan',
        'Ängströmskolan',
        'Öbergsskolan',
      ])
    })

    it('sorts a row with no meta.modified LAST in both directions, never as "undefined"', async () => {
      listMock.mockResolvedValue(
        page(
          [
            org('1', 'Utan datum', 'SU-1', null),
            org('2', 'Nyare', 'SU-2', '2025-03-01T09:30:00Z'),
            org('3', 'Äldre', 'SU-3', '2023-01-01T09:30:00Z'),
          ],
          null,
        ),
      )
      const { root, harness } = await mountView()

      const header = () => root.querySelectorAll('thead button')[1]
      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Äldre', 'Nyare', 'Utan datum'])

      // Flipping the direction must NOT float the blank to the top.
      await click(harness, header())
      expect(renderedNames(root)).toEqual(['Nyare', 'Äldre', 'Utan datum'])

      // The empty cell stays empty — no stringified placeholder anywhere.
      expect(text(root)).not.toContain('undefined')
      expect(text(rows(root)[2].querySelectorAll('td')[2]).trim()).toBe('')
    })

    it('applies the text filter first and the sort second (both, composed)', async () => {
      listMock.mockResolvedValue(
        page(
          [
            org('1', 'Vasa gymnasium', 'SU-1'),
            org('2', 'Nobel', 'SU-2'),
            org('3', 'Vasa grundskola', 'SU-3'),
          ],
          null,
        ),
      )
      const { root, harness } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      await setValue(harness, root.querySelector('input[type="text"]')!, 'vasa')
      await click(harness, root.querySelectorAll('thead button')[0])

      // Filtered to the two Vasa rows AND ordered by name.
      expect(renderedNames(root)).toEqual(['Vasa grundskola', 'Vasa gymnasium'])
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    })

    it('shows the active direction on the header (aria-sort tracks the real state)', async () => {
      listMock.mockResolvedValue(page([org('1', 'A', 'SU-1'), org('2', 'B', 'SU-2')], null))
      const { root, harness } = await mountView()

      const nameTh = () => root.querySelectorAll('th')[0]
      expect(nameTh().getAttribute('aria-sort')).toBeNull()

      await click(harness, root.querySelectorAll('thead button')[0])
      expect(nameTh().getAttribute('aria-sort')).toBe('ascending')

      await click(harness, root.querySelectorAll('thead button')[0])
      expect(nameTh().getAttribute('aria-sort')).toBe('descending')
    })

    it('states the sort scope while pages remain, and drops it once everything is loaded', async () => {
      listMock
        .mockResolvedValueOnce(page([org('1', 'A', 'SU-1')], 'CURSOR-2')) // initial load
        .mockResolvedValueOnce(page([org('2', 'B', 'SU-2')], null)) // prefetch of page 2
      const { root, harness } = await mountView()

      // Mirrors the text filter's own honesty ('Filtrerar hämtade rader').
      expect(text(root)).toContain('Sorterar hämtade rader')

      await click(harness, button(root, 'Hämta fler')!)

      // Cursor exhausted → the caveat no longer applies, so it goes away.
      expect(text(root)).not.toContain('Sorterar hämtade rader')
    })
  })

  describe('create action (UC-ORG-02 integration)', () => {
    it('shows exactly one primary button (the header create action) when rows exist', async () => {
      listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-1')], null))
      const { root } = await mountView()

      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny skolenhet')
    })

    it('the header create button navigates to the create route', async () => {
      listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-1')], null))
      const { root, harness, router } = await mountView()

      const create = buttons(root).find((b) => text(b).trim() === 'Ny skolenhet')
      await click(harness, create!)

      expect(router.url).toBe('/organisations/new')
    })

    it('offers the create action in the empty state (and still exactly one primary)', async () => {
      listMock.mockResolvedValue(page([], null))
      const { root, harness, router } = await mountView()

      // Empty state renders with its message + the single primary create action.
      expect(text(root)).toContain('Inga skolenheter ännu')
      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny skolenhet')

      await click(harness, primaries[0])
      expect(router.url).toBe('/organisations/new')
    })
  })
})

/** The displayName column of every rendered row, in render order. */
function renderedNames(root: Element): string[] {
  return rows(root).map((row) => text(row.querySelectorAll('td')[0]).trim())
}

// ---------------------------------------------------------------------------
// D23 / UC-INF-74 phase 1 — THIS VIEW'S OWN data-testid surface. Four of the five are
// CONDITIONAL, so each is asserted in a state where its element really renders, and
// `create-school-unit` in BOTH of its mutually exclusive sites. `testid()` throws unless
// exactly one element carries the id. The `type` separates the text box from the date picker.
// ---------------------------------------------------------------------------
describe('OrganisationListView data-testid (D23 / UC-INF-74 phase 1)', () => {
  it('carries create-school-unit on the HEADER button while rows exist', async () => {
    listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-100')], null))
    const { root } = await mountView()

    // PRECONDITION: this is the non-empty state, so it is the HEADER site of the two.
    expect(root.querySelector('.empty-state')).toBeNull()

    const create = testid(root, 'create-school-unit')
    expect(create.tagName).toBe('BUTTON')
    expect(create.classList).toContain('app-button--primary')
    expect(
      root.querySelector('.org-list__header')!.querySelector('[data-testid="create-school-unit"]'),
    ).not.toBeNull()
  })

  it('carries create-school-unit on the EMPTY-STATE action when no organisations exist', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    // PRECONDITION: the other of the two mutually exclusive sites is the live one.
    expect(root.querySelector('.empty-state')).not.toBeNull()
    expect(root.querySelector('.org-list__header button')).toBeNull()

    const create = testid(root, 'create-school-unit')
    expect(create.tagName).toBe('BUTTON')
    expect(
      root
        .querySelector('.empty-state__action')!
        .querySelector('[data-testid="create-school-unit"]'),
    ).not.toBeNull()
  })

  it('carries filter-text on the TEXT input and filter-modified-after on the DATE input', async () => {
    listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-100')], null))
    const { root } = await mountView()

    const textInput = testid(root, 'filter-text')
    expect(textInput.tagName).toBe('INPUT')
    expect(textInput.getAttribute('type')).toBe('text')

    const modifiedAfter = testid(root, 'filter-modified-after')
    expect(modifiedAfter.tagName).toBe('INPUT')
    expect(modifiedAfter.getAttribute('type')).toBe('date')
  })

  it('carries clear-filters on the button that only exists once a filter is active', async () => {
    listMock.mockResolvedValue(page([org('1', 'Vasa skola', 'SU-100')], null))
    const { root, harness } = await mountView()

    // The state that makes the assertion below mean anything: no filter, no button.
    expect(root.querySelector('[data-testid="clear-filters"]')).toBeNull()

    await setValue(harness, testid(root, 'filter-text'), 'vasa')

    const clear = testid(root, 'clear-filters')
    expect(clear.tagName).toBe('BUTTON')
    expect(clear.classList).toContain('app-button--secondary')
    expect(
      root.querySelector('.filter-row__actions')!.querySelector('[data-testid="clear-filters"]'),
    ).not.toBeNull()
  })

  it('carries load-more on the footer button that only exists while a cursor remains', async () => {
    listMock
      .mockResolvedValueOnce(page([org('1', 'A', 'SU-1')], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([org('2', 'B', 'SU-2')], null)) // prefetch of page 2
    const { root, harness } = await mountView()

    const loadMore = testid(root, 'load-more')
    expect(loadMore.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.org-list__footer')!.querySelector('[data-testid="load-more"]'),
    ).not.toBeNull()

    // …and it goes with the cursor, which proves the state above was the one that renders it.
    await click(harness, loadMore)
    expect(root.querySelector('[data-testid="load-more"]')).toBeNull()
  })
})

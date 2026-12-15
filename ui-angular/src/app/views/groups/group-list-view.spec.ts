import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { groups } from '@/api'
import type { Group, GroupListParams, ListResponse } from '@/api'
import { SelectField } from '@/components/kit'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { GroupListView } from './group-list-view'
import { text, userActions } from '../../../testing/helpers'

// `vi.mock('@/api')` is ignored by the Angular builder (05 §5): the client METHOD is spied.
// `presentError` (in @/composables) is left real — it just pushes a toast — so we assert the
// error path does not crash the view.
let listMock: MockInstance<typeof groups.list>

function group(overrides: Partial<Group> & { id: string }): Group {
  return {
    displayName: 'Klass 7A',
    groupType: 'Klass',
    organisation: { id: 'org-1', displayName: 'Vasa skola' },
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    ...overrides,
  }
}

function page(data: Group[], pageToken: string | null = null): ListResponse<Group> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'groups', component: GroupListView },
  { path: 'groups/new', component: Stub },
  { path: 'groups/:id', component: Stub },
]

let harness: RouterTestingHarness

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/groups')
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, router: TestBed.inject(Router) }
}

/** The params object of the Nth `groups.list` call. */
function callParams(n = 0): GroupListParams {
  return listMock.mock.calls[n][0] as GroupListParams
}

const rows = (root: Element) => [...root.querySelectorAll('tbody tr')]
const cells = (row: Element) => [...row.querySelectorAll('td')]
const buttons = (root: Element) => [...root.querySelectorAll('button')]

const { click, setValue } = userActions(() => harness.fixture)

/** Vue `findComponent(SelectField).vm.$emit('update:modelValue', v)`: fire the output itself. */
async function emitGroupType(value: string) {
  harness.fixture.debugElement
    .query(By.directive(SelectField))
    .triggerEventHandler('valueChange', value)
  await settle(harness.fixture)
}

beforeEach(() => {
  listMock = vi.spyOn(groups, 'list')
})

describe('GroupListView (UC-GRP-01 list)', () => {
  it('renders displayName, the groupType LABEL, member count and the modified date', async () => {
    listMock.mockResolvedValue(
      page([
        group({
          id: '1',
          displayName: 'Matematik NA22',
          groupType: 'Undervisning',
          groupMemberships: [{ person: { id: 'p1' } }, { person: { id: 'p2' } }],
        }),
      ]),
    )
    const { root } = await mountView()

    expect(text(root)).toContain('Matematik NA22')
    // groupType shows the localised label, not the raw enum value literal.
    expect(text(root)).toContain('Undervisning')
    // Member count is the 3rd column cell (displayName, groupType, members, modified).
    const row = cells(rows(root)[0])
    expect(text(row[2]).trim()).toBe('2')
    // The modified date renders (locale date derived from meta.modified).
    expect(text(row[3]).trim().length).toBeGreaterThan(0)
  })

  // --- UC-INF-57: the same cell, for a groupType the catalogs do NOT list (defence in depth:
  // group.schema.json enumerates groupType, but a READ is not validated). ---
  const UNKNOWN_GROUP_TYPE = 'Studiegrupp' as Group['groupType']

  // Asserted separately so a catalog edit that adds the key fails HERE rather than silently
  // turning the test below into a tautology.
  it('is asserting over a groupType the catalogs really do not list', async () => {
    const svSE = (await import('@/i18n/locales/sv-SE')).default
    const en = (await import('@/i18n/locales/en')).default
    expect(hasCatalogKey(svSE, `groups.groupType.${UNKNOWN_GROUP_TYPE}`)).toBe(false)
    expect(hasCatalogKey(en, `groups.groupType.${UNKNOWN_GROUP_TYPE}`)).toBe(false)
  })

  it('renders an UNKNOWN groupType as the raw wire value in the cell, never the key path', async () => {
    listMock.mockResolvedValue(
      page([group({ id: '1', displayName: 'Matematik NA22', groupType: UNKNOWN_GROUP_TYPE })]),
    )
    const { root } = await mountView()

    const row = cells(rows(root)[0])
    // PRECONDITION on the column order the assertion depends on (displayName, groupType,
    // members, modified) — cell 1 is the groupType, not cell 0.
    expect(text(row[0]).trim()).toBe('Matematik NA22')
    expect(text(row[1]).trim()).toBe('Studiegrupp')
    expect(root.innerHTML).not.toContain('groups.groupType')
  })

  it('shows a member count of 0 for a group with no memberships', async () => {
    listMock.mockResolvedValue(page([group({ id: '1', groupMemberships: [] })]))
    const { root } = await mountView()
    expect(text(cells(rows(root)[0])[2]).trim()).toBe('0')
  })

  it('navigates to /groups/:id on row click', async () => {
    listMock.mockResolvedValue(page([group({ id: '42' })]))
    const { root, router } = await mountView()

    await click(root.querySelector('tbody tr')!)

    // Route names do not exist in Angular: the outcome is asserted (04 §3).
    expect(router.url).toBe('/groups/42')
  })

  it('sends groupType as a repeated-ARRAY param and resets paging when the filter changes', async () => {
    listMock.mockResolvedValue(page([group({ id: '1' })], null))
    await mountView()
    listMock.mockClear()

    // The one filter SelectField; fire the exact output its model declares.
    await emitGroupType('Klass')

    expect(listMock).toHaveBeenCalledTimes(1)
    // §7.1 repeated-array param — an array, not a scalar.
    expect(Array.isArray(callParams(0).groupType)).toBe(true)
    expect(callParams(0).groupType).toEqual(['Klass'])
    // Changing the filter resets paging: no pageToken carried into the query.
    expect(callParams(0).pageToken).toBeUndefined()
  })

  it('clearing the groupType filter restores the unfiltered list', async () => {
    listMock.mockResolvedValue(page([group({ id: '1' })], null))
    const { root } = await mountView()

    // Apply a filter first.
    await emitGroupType('Klass')

    // …then clear it via the "Rensa filter" button.
    listMock.mockClear()
    const clear = buttons(root).find((b) => text(b).trim() === 'Rensa filter')
    expect(clear).toBeTruthy()
    await click(clear!)

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(callParams(0).groupType).toBeUndefined()
  })

  it('filters loaded rows client-side without any extra API call', async () => {
    listMock.mockResolvedValue(
      page([
        group({ id: '1', displayName: 'Klass 7A' }),
        group({ id: '2', displayName: 'Klass 8B' }),
      ]),
    )
    const { root } = await mountView()
    const callsAfterLoad = listMock.mock.calls.length

    await setValue(root.querySelector('input[type="text"]')!, '7a')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('Klass 7A')
    expect(text(root)).not.toContain('Klass 8B')
    // No network call was made for the client-side filter.
    expect(listMock.mock.calls.length).toBe(callsAfterLoad)
  })

  it('sends ONLY { pageToken } on token-bearing fetches (shared core regression)', async () => {
    listMock
      .mockResolvedValueOnce(page([group({ id: '1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([group({ id: '2' })], 'CURSOR-3')) // prefetch of page 2
      .mockResolvedValueOnce(page([group({ id: '3' })], null)) // prefetch after load-more
    const { root } = await mountView()

    // The prefetch of page 2 sent ONLY { pageToken }.
    expect(Object.keys(callParams(1))).toEqual(['pageToken'])
    expect(callParams(1).pageToken).toBe('CURSOR-2')

    const loadMore = buttons(root).find((b) => text(b).includes('Hämta fler'))
    await click(loadMore!)

    expect(Object.keys(callParams(2))).toEqual(['pageToken'])
    expect(callParams(2).pageToken).toBe('CURSOR-3')
  })

  it('shows the empty state when there are no groups and no filter', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()
    expect(text(root)).toContain('Inga grupper ännu')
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
    expect(text(root)).not.toContain('Inga grupper ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(buttons(root).some((b) => text(b).trim() === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    expect(text(root)).toContain('Inga grupper ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    listMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()
    expect(root.querySelector('.group-list')).not.toBeNull()
  })

  // UC-INF-09 — sorting is CLIENT-SIDE (decision D1).
  describe('client-side sorting (UC-INF-09 / D1)', () => {
    function names(root: Element) {
      return rows(root).map((row) => text(row.querySelectorAll('td')[0]).trim())
    }

    it('reorders on the displayName header, both directions, with NO re-query', async () => {
      listMock.mockResolvedValue(
        page([
          group({ id: '1', displayName: 'Klass 8B' }),
          group({ id: '2', displayName: 'Klass 7A' }),
        ]),
      )
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      const header = () => root.querySelectorAll('thead button')[0]
      await click(header())
      expect(names(root)).toEqual(['Klass 7A', 'Klass 8B'])

      // Descending: impossible before, the enum had DisplayNameAsc only.
      await click(header())
      expect(names(root)).toEqual(['Klass 8B', 'Klass 7A'])

      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
      for (const [params] of listMock.mock.calls) {
        expect((params as GroupListParams | undefined)?.sortkey).toBeUndefined()
      }
    })

    it('sorts the modified column both ways and puts a group with no meta last', async () => {
      listMock.mockResolvedValue(
        page([
          group({ id: '1', displayName: 'Mellan' }),
          group({ id: '2', displayName: 'Utan datum', meta: undefined }),
          group({
            id: '3',
            displayName: 'Äldst',
            meta: { created: '2023-01-01T08:00:00Z', modified: '2023-01-02T08:00:00Z' },
          }),
        ]),
      )
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      const header = () => root.querySelectorAll('thead button')[1]
      await click(header())
      expect(names(root)).toEqual(['Äldst', 'Mellan', 'Utan datum'])

      await click(header())
      expect(names(root)).toEqual(['Mellan', 'Äldst', 'Utan datum'])

      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
      expect(text(root)).not.toContain('undefined')
    })

    it('collates å/ä/ö after z (sv-SE), which a naive string compare gets wrong', async () => {
      listMock.mockResolvedValue(
        page([
          group({ id: '1', displayName: 'Öberg' }),
          group({ id: '2', displayName: 'Ängström' }),
          group({ id: '3', displayName: 'Zetterberg' }),
          group({ id: '4', displayName: 'Åkesson' }),
        ]),
      )
      const { root } = await mountView()

      await click(root.querySelectorAll('thead button')[0])

      expect(names(root)).toEqual(['Zetterberg', 'Åkesson', 'Ängström', 'Öberg'])
    })

    it('applies the text filter first and the sort second (both, composed)', async () => {
      listMock.mockResolvedValue(
        page([
          group({ id: '1', displayName: 'Klass 9C' }),
          group({ id: '2', displayName: 'Mentor 7A' }),
          group({ id: '3', displayName: 'Klass 7A' }),
        ]),
      )
      const { root } = await mountView()
      const callsAfterLoad = listMock.mock.calls.length

      await setValue(root.querySelector('input[type="text"]')!, 'klass')
      await click(root.querySelectorAll('thead button')[0])

      expect(names(root)).toEqual(['Klass 7A', 'Klass 9C'])
      expect(listMock.mock.calls.length).toBe(callsAfterLoad)
    })

    it('states the sort scope while pages remain, and drops it once everything is loaded', async () => {
      listMock
        .mockResolvedValueOnce(page([group({ id: '1' })], 'CURSOR-2')) // initial load
        .mockResolvedValueOnce(page([group({ id: '2' })], null)) // prefetch of page 2
      const { root } = await mountView()

      expect(text(root)).toContain('Sorterar hämtade rader')

      const loadMore = buttons(root).find((b) => text(b).includes('Hämta fler'))
      await click(loadMore!)

      expect(text(root)).not.toContain('Sorterar hämtade rader')
    })
  })

  describe('create action (UC-GRP-02 integration)', () => {
    it('shows exactly one primary button (the header create action) when rows exist', async () => {
      listMock.mockResolvedValue(page([group({ id: '1' })], null))
      const { root } = await mountView()

      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny grupp')
    })

    it('the header create button navigates to the create route', async () => {
      listMock.mockResolvedValue(page([group({ id: '1' })], null))
      const { root, router } = await mountView()

      const create = buttons(root).find((b) => text(b).trim() === 'Ny grupp')
      await click(create!)

      expect(router.url).toBe('/groups/new')
    })

    it('offers the create action in the empty state (and still exactly one primary)', async () => {
      listMock.mockResolvedValue(page([], null))
      const { root, router } = await mountView()

      expect(text(root)).toContain('Inga grupper ännu')
      const primaries = root.querySelectorAll('.app-button--primary')
      expect(primaries).toHaveLength(1)
      expect(text(primaries[0]).trim()).toBe('Ny grupp')

      await click(primaries[0])
      expect(router.url).toBe('/groups/new')
    })
  })
})

// ---------------------------------------------------------------------------
// D23 / UC-INF-74 phase 1 — THIS VIEW'S OWN data-testid surface. Four of the five sit on
// CONDITIONAL elements, so each is asserted in a state where its element really renders, and
// `create-group` in BOTH of its mutually exclusive sites. `testid()` throws unless exactly one
// element carries the id. Each assertion also names the ELEMENT the id landed on.
// ---------------------------------------------------------------------------
describe('GroupListView data-testid (D23 / UC-INF-74 phase 1)', () => {
  it('carries create-group on the HEADER button while rows exist', async () => {
    listMock.mockResolvedValue(page([group({ id: '1' })], null))
    const { root } = await mountView()

    // PRECONDITION: this is the non-empty state, so it is the HEADER site of the two.
    expect(root.querySelector('.empty-state')).toBeNull()

    const create = testid(root, 'create-group')
    expect(create.tagName).toBe('BUTTON')
    expect(create.classList).toContain('app-button--primary')
    expect(
      root.querySelector('.group-list__header')!.querySelector('[data-testid="create-group"]'),
    ).not.toBeNull()
  })

  it('carries create-group on the EMPTY-STATE action when no groups exist', async () => {
    listMock.mockResolvedValue(page([], null))
    const { root } = await mountView()

    // PRECONDITION: the other of the two mutually exclusive sites is the live one.
    expect(root.querySelector('.empty-state')).not.toBeNull()
    expect(root.querySelector('.group-list__header button')).toBeNull()

    const create = testid(root, 'create-group')
    expect(create.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.empty-state__action')!.querySelector('[data-testid="create-group"]'),
    ).not.toBeNull()
  })

  it('carries filter-text on the text INPUT and filter-group-type on the select TRIGGER', async () => {
    listMock.mockResolvedValue(page([group({ id: '1' })], null))
    const { root } = await mountView()

    const textInput = testid(root, 'filter-text')
    expect(textInput.tagName).toBe('INPUT')
    expect(textInput.getAttribute('type')).toBe('text')

    // The id must be on the combobox button a test would click — not on the FormField
    // wrapper around it.
    const groupType = testid(root, 'filter-group-type')
    expect(groupType.tagName).toBe('BUTTON')
    expect(groupType.getAttribute('role')).toBe('combobox')
  })

  it('carries clear-filters on the button that only exists once a filter is active', async () => {
    listMock.mockResolvedValue(page([group({ id: '1', displayName: 'Klass 7A' })], null))
    const { root } = await mountView()

    // The state that makes the assertion below mean anything: no filter, no button.
    expect(root.querySelector('[data-testid="clear-filters"]')).toBeNull()

    await setValue(testid(root, 'filter-text'), 'klass')

    const clear = testid(root, 'clear-filters')
    expect(clear.tagName).toBe('BUTTON')
    expect(clear.classList).toContain('app-button--secondary')
    expect(
      root.querySelector('.filter-row__actions')!.querySelector('[data-testid="clear-filters"]'),
    ).not.toBeNull()
  })

  it('carries load-more on the footer button that only exists while a cursor remains', async () => {
    listMock
      .mockResolvedValueOnce(page([group({ id: '1' })], 'CURSOR-2')) // initial load
      .mockResolvedValueOnce(page([group({ id: '2' })], null)) // prefetch of page 2
    const { root } = await mountView()

    const loadMore = testid(root, 'load-more')
    expect(loadMore.tagName).toBe('BUTTON')
    expect(
      root.querySelector('.group-list__footer')!.querySelector('[data-testid="load-more"]'),
    ).not.toBeNull()

    // …and it goes with the cursor, which is what proves the state above was the
    // one that renders it rather than an unconditional element.
    await click(loadMore)
    expect(root.querySelector('[data-testid="load-more"]')).toBeNull()
  })
})

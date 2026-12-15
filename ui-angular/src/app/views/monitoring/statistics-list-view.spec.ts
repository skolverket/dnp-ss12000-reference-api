import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STATISTICS_COUNT_KEYS, type StatisticsRow } from '@/composables'
import type { StatisticsEntry } from '@/api'
import { i18n, t } from '@/i18n'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import { hasCatalogKey, mountWithI18n, settle } from '../../../testing/mountWithI18n'
import { sortHeader } from '../../../testing/sortHeader'
import { testid, testids } from '../../../testing/testid'
import { StatisticsListView } from './statistics-list-view'

// This spec mocks `fetch`, NOT `statistics.list` — deliberately, exactly as
// log-list-view.spec does: the envelope binding (the `statistics` key, falling back to the
// spec's `logs`, which these fixtures use) is what is pinned end-to-end, and every paging
// assertion inspects the real query string.
const fetchMock = vi.fn()

/** A gateway 200 whose body is the `/statistics` envelope, verbatim — note `logs`. */
function statisticsEnvelope(logs: StatisticsEntry[], pageToken: string | null): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ logs, pageToken })),
  } as unknown as Response
}

/**
 * Serve `/statistics` from a map of pageToken → page. The key '' is the first page (no
 * token). Keyed on the token because the core PREFETCHES the next page during load.
 */
function servePages(pages: Record<string, { logs: StatisticsEntry[]; pageToken: string | null }>) {
  fetchMock.mockImplementation((url: string) => {
    const token = new URLSearchParams(url.split('?')[1] ?? '').get('pageToken') ?? ''
    const page = pages[token]
    if (!page) throw new Error(`unexpected /statistics request: ${url}`)
    return Promise.resolve(statisticsEnvelope(page.logs, page.pageToken))
  })
}

/** The common single-page case. */
function serveOnePage(logs: StatisticsEntry[]) {
  servePages({ '': { logs, pageToken: null } })
}

/** The query params of the Nth fetch call, as a plain object. */
function queryOf(n: number): Record<string, string> {
  const url = fetchMock.mock.calls[n][0] as string
  return Object.fromEntries(new URLSearchParams(url.split('?')[1] ?? ''))
}

/**
 * A minimal StatisticsEntry: `resourceType` and the three counts are REQUIRED, and
 * `timeOfOccurance` is the only optional field of the column set — so no timestamp.
 */
function entry(overrides: Partial<StatisticsEntry> = {}): StatisticsEntry {
  return { resourceType: 'Person', newCount: 0, updatedCount: 0, deletedCount: 0, ...overrides }
}

/** A fresh testing module per mount, so a test can mount twice as the Vue spec did. */
async function mountView(): Promise<ComponentFixture<StatisticsListView>> {
  TestBed.resetTestingModule()
  return mountWithI18n(StatisticsListView)
}

const root = (fixture: ComponentFixture<unknown>) => fixture.nativeElement as HTMLElement
const text = (el: Element) => (el.textContent ?? '').trim()
const rows = (el: ParentNode) => [...el.querySelectorAll('tbody tr')]
const cells = (row: Element) => [...row.querySelectorAll('td')]

function loadMoreButton(fixture: ComponentFixture<unknown>) {
  return [...root(fixture).querySelectorAll('button')].find((b) => text(b).includes('Hämta fler'))
}

async function click(fixture: ComponentFixture<unknown>, el: Element) {
  ;(el as HTMLElement).click()
  await settle(fixture)
}

/**
 * The keys the rows are rendered under, read off the view's list state. Nothing in the
 * DOM carries them, and a StatisticsEntry has no id — so their uniqueness and stability
 * IS the design decision under test. The assertions never state what a key IS.
 */
function rowKeys(fixture: ComponentFixture<StatisticsListView>): number[] {
  const view = fixture.componentInstance as unknown as {
    list: { visibleRows: () => StatisticsRow[] }
  }
  return view.list.visibleRows().map((row) => row.key)
}

/** One chart group's three bar values, as the TEXT a reader actually sees (decision (b)). */
function barValues(group: Element): string[] {
  return [...group.querySelectorAll('.statistics__bar-value')].map(text)
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('StatisticsListView (UC-MON-02)', () => {
  it('reads the rows from body.logs and renders all five columns', async () => {
    serveOnePage([
      entry({
        resourceType: 'Person',
        newCount: 12,
        updatedCount: 3,
        deletedCount: 1,
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }),
    ])
    const fixture = await mountView()
    const el = root(fixture)

    expect(fetchMock.mock.calls[0][0]).toContain('/statistics?')
    expect([...el.querySelectorAll('thead th')].map(text)).toEqual([
      'Resurstyp',
      'Nya',
      'Uppdaterade',
      'Borttagna',
      'Tidpunkt',
    ])

    const row = cells(rows(el)[0])
    expect(row).toHaveLength(5)
    expect(text(row[0])).toBe('Person')
    expect(text(row[1])).toBe('12')
    expect(text(row[2])).toBe('3')
    expect(text(row[3])).toBe('1')
    // The timestamp renders as a locale date-time, not the raw ISO string.
    expect(text(row[4])).not.toBe('—')
    expect(text(row[4])).not.toContain('2026-07-01T08:15:00Z')
  })

  // Paging (REQ-UX-04 + decision C1): /statistics takes ONLY `limit` and `pageToken`.
  it('pages via body.pageToken and sends ONLY { pageToken } on a token-bearing fetch', async () => {
    servePages({
      '': { logs: [entry({ resourceType: 'Person', newCount: 1 })], pageToken: 'CURSOR-2' },
      'CURSOR-2': { logs: [entry({ resourceType: 'Group', newCount: 2 })], pageToken: null },
    })
    const fixture = await mountView()

    // The first-page fetch carries the full param set: the limit and nothing else.
    expect(queryOf(0)).toEqual({ limit: '50' })
    // The prefetch of the next page carries the token and NOTHING else.
    expect(queryOf(1)).toEqual({ pageToken: 'CURSOR-2' })

    await click(fixture, loadMoreButton(fixture)!)

    expect(rows(root(fixture))).toHaveLength(2)
    // Every token-bearing call, across the whole run, stayed token-only.
    for (const [url] of fetchMock.mock.calls) {
      const params = Object.fromEntries(new URLSearchParams((url as string).split('?')[1] ?? ''))
      if (params['pageToken']) expect(Object.keys(params)).toEqual(['pageToken'])
      expect(params['sortkey']).toBeUndefined()
    }
    // The cursor is exhausted, so the load-more button is gone.
    expect(loadMoreButton(fixture)).toBeUndefined()
  })

  // REQ-UX-16 — the three counts are numeric columns: right-aligned with tabular figures.
  it('renders the three count columns as numeric (right-aligned, tabular figures)', async () => {
    serveOnePage([entry({ newCount: 120, updatedCount: 7, deletedCount: 0 })])
    const fixture = await mountView()
    const el = root(fixture)

    const headers = el.querySelectorAll('thead th')
    const row = cells(rows(el)[0])
    const expected = ['120', '7', '0']

    for (const [offset, key] of STATISTICS_COUNT_KEYS.entries()) {
      const index = offset + 1 // column 0 is resourceType
      expect([...headers[index].classList], key).toContain('data-table__th--numeric')
      expect([...row[index].classList], key).toContain('data-table__td--numeric')
      expect([...row[index].classList], key).toContain('tabular-nums')
      // A zero is a real reported value and renders as "0", never as a blank.
      expect(text(row[index]), key).toBe(expected[offset])
    }

    // resourceType is text, so it stays left-aligned.
    expect([...headers[0].classList]).not.toContain('data-table__th--numeric')
  })

  // Design decision (a): an entry with no timestamp keeps its place in BOTH representations;
  // what it costs is membership of the stated time span, and the view says how many.
  it('em-dashes a missing timeOfOccurance, still counts it in the chart, and says how many', async () => {
    serveOnePage([
      entry({ resourceType: 'Person', newCount: 5, timeOfOccurance: '2026-07-01T08:15:00Z' }),
      entry({ resourceType: 'Person', newCount: 7 }),
    ])
    const fixture = await mountView()
    const el = root(fixture)

    // The table shows EVERY entry; the blank cell gets the shared em dash.
    const all = rows(el)
    expect(all).toHaveLength(2)
    expect(text(cells(all[0])[4])).not.toBe('—')
    expect(text(cells(all[1])[4])).toBe('—')

    // The chart sums BOTH entries: 5 + 7.
    const groups = el.querySelectorAll('.statistics__group')
    expect(groups).toHaveLength(1)
    expect(barValues(groups[0])).toEqual(['12', '0', '0'])

    // ...and the untimed row is named, so the time span is not read as covering it.
    expect(text(el)).toContain('Rader utan tidpunkt: 1')
    expect(text(el)).not.toContain('undefined')
    expect(text(el)).not.toContain('NaN')
  })

  it('says so plainly when NO loaded row has a timeOfOccurance', async () => {
    serveOnePage([entry({ newCount: 4 })])
    const el = root(await mountView())

    // No span can be stated at all, so the caption says that.
    expect(text(el)).toContain('Ingen rad har en tidpunkt')
    expect(text(el)).not.toContain('undefined')
  })

  // The chart (spec: "a simple bar ... no elaborate charting") and design decision (b).
  describe('chart', () => {
    it('renders one bar group per resourceType present, totalled across entries', async () => {
      serveOnePage([
        entry({ resourceType: 'Person', newCount: 2, updatedCount: 1, deletedCount: 0 }),
        entry({ resourceType: 'Group', newCount: 4, updatedCount: 0, deletedCount: 3 }),
        entry({ resourceType: 'Person', newCount: 5, updatedCount: 0, deletedCount: 0 }),
      ])
      const el = root(await mountView())

      const groups = [...el.querySelectorAll('.statistics__group')]
      // Two resourceTypes across three entries — one group each, not one per entry.
      expect(groups).toHaveLength(2)
      // Groups are ordered by their localised label, collated in sv-SE.
      expect(groups.map((g) => text(g.querySelector('.statistics__group-label')!))).toEqual([
        'Grupp',
        'Person',
      ])
      expect(barValues(groups[0])).toEqual(['4', '0', '3'])
      // The two Person entries are summed: 2+5 new, 1+0 updated.
      expect(barValues(groups[1])).toEqual(['7', '1', '0'])
    })

    it('keeps every label and number as text and hides only the bar geometry', async () => {
      serveOnePage([entry({ resourceType: 'Person', newCount: 9, updatedCount: 4 })])
      const el = root(await mountView())

      const chart = el.querySelector('.statistics__chart')!
      const bars = [...chart.querySelectorAll('.statistics__bar')]
      expect(bars).toHaveLength(3)

      // Each of the three kinds is named in words.
      expect(bars.map((bar) => text(bar.querySelector('.statistics__bar-label')!))).toEqual([
        'Nya',
        'Uppdaterade',
        'Borttagna',
      ])

      for (const bar of bars) {
        // Decision (b): the TRACK is decorative and hidden.
        expect(bar.querySelector('.statistics__bar-track')!.getAttribute('aria-hidden')).toBe(
          'true',
        )
        // ...and the number is a SIBLING of it, not a descendant.
        expect(bar.querySelector('.statistics__bar-track .statistics__bar-value')).toBeNull()
        expect(bar.querySelector('.statistics__bar-value')!.getAttribute('aria-hidden')).toBeNull()
      }

      // No `role="img"` and no SVG: the chart's own markup already IS the text.
      expect(chart.querySelector('[role="img"]')).toBeNull()
      expect(chart.querySelector('svg')).toBeNull()
      // The whole chart is NOT hidden.
      expect(chart.getAttribute('aria-hidden')).toBeNull()
    })

    it('scales bars against the largest single count and survives an all-zero result', async () => {
      serveOnePage([entry({ resourceType: 'Person', newCount: 10, updatedCount: 5 })])
      const withCounts = root(await mountView())

      const fills = withCounts.querySelectorAll('.statistics__bar-fill')
      expect(fills[0].getAttribute('style')).toContain('width: 100%')
      expect(fills[1].getAttribute('style')).toContain('width: 50%')
      expect(fills[2].getAttribute('style')).toContain('width: 0%')

      // A sync that changed nothing is a NORMAL result: no width may come out NaN.
      fetchMock.mockReset()
      serveOnePage([entry({ resourceType: 'Person' })])
      const allZero = root(await mountView())
      for (const fill of allZero.querySelectorAll('.statistics__bar-fill')) {
        expect(fill.getAttribute('style')).toContain('width: 0%')
        expect(fill.getAttribute('style')).not.toContain('NaN')
      }
      expect(barValues(allZero.querySelectorAll('.statistics__group')[0])).toEqual(['0', '0', '0'])
    })

    it('states that the chart totals only the loaded rows while pages remain', async () => {
      servePages({
        '': { logs: [entry({ newCount: 1 })], pageToken: 'CURSOR-2' },
        'CURSOR-2': { logs: [entry({ newCount: 2 })], pageToken: null },
      })
      const fixture = await mountView()
      const el = root(fixture)

      expect(text(el)).toContain('Diagrammet summerar bara hämtade rader')

      await click(fixture, loadMoreButton(fixture)!)

      // The caveat is gone, and the totals moved on with the new page.
      expect(text(el)).not.toContain('Diagrammet summerar bara hämtade rader')
      expect(barValues(el.querySelectorAll('.statistics__group')[0])).toEqual(['3', '0', '0'])
    })
  })

  // Sorting is CLIENT-SIDE (UC-INF-09 / D1). /statistics declares no `sortkey`.
  it('reorders resourceType both directions with no request and no sortkey', async () => {
    serveOnePage([
      entry({ resourceType: 'Organisation' }),
      entry({ resourceType: 'Group' }),
      entry({ resourceType: 'Activity' }),
    ])
    const fixture = await mountView()
    const el = root(fixture)
    const callsAfterLoad = fetchMock.mock.calls.length

    // All five columns are sortable (UC-INF-40); the tests below give the 5 its meaning.
    expect(el.querySelectorAll('thead button')).toHaveLength(5)

    const column = () => rows(el).map((row) => text(cells(row)[0]))

    await click(fixture, sortHeader(el, 'Resurstyp'))
    expect(column()).toEqual(['Aktivitet', 'Grupp', 'Skolenhet'])

    await click(fixture, sortHeader(el, 'Resurstyp'))
    expect(column()).toEqual(['Skolenhet', 'Grupp', 'Aktivitet'])

    // A client-side sort costs no request, and certainly sends no sortkey.
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
    for (const [url] of fetchMock.mock.calls) {
      expect(url as string).not.toContain('sortkey')
    }
  })

  // UC-INF-57 — the resourceType CELL goes through `enumLabel` like the sort and the chart.
  describe('a resourceType the catalogs do not list (UC-INF-57)', () => {
    /** The resourceType column (index 0) for every visible row, in screen order. */
    function typeColumn(el: ParentNode) {
      return rows(el).map((row) => text(cells(row)[0]))
    }

    // Unbounded by CONTRACT (no schema enum), unreachable in PRACTICE today; no cast needed.
    const UNKNOWN_TYPE = 'Subscription'

    // Asserted separately so a catalog edit that adds the key fails HERE.
    it('is asserting over a resourceType the catalogs really do not list', () => {
      expect(hasCatalogKey(svSE, `enums.resourceType.${UNKNOWN_TYPE}`)).toBe(false)
      expect(hasCatalogKey(en, `enums.resourceType.${UNKNOWN_TYPE}`)).toBe(false)
    })

    it('renders it as the raw wire value in the cell, never the key path', async () => {
      serveOnePage([entry({ resourceType: UNKNOWN_TYPE, newCount: 3 })])
      const el = root(await mountView())

      expect(typeColumn(el)).toEqual(['Subscription'])
      expect(el.innerHTML).not.toContain('enums.resourceType')
    })

    // ⚠ Cell, sort and chart label must be ONE string.
    it('agrees with the sort and the chart label on the SAME string', async () => {
      // PRECONDITION for the expected collation: P < S < T.
      expect(t('enums.resourceType.Person')).toBe('Person')
      expect(t('enums.resourceType.Duty')).toBe('Tjänstgöring')

      serveOnePage([
        entry({ resourceType: 'Duty' }),
        entry({ resourceType: UNKNOWN_TYPE }),
        entry({ resourceType: 'Person' }),
      ])
      const fixture = await mountView()
      const el = root(fixture)

      // The chart is ordered by the SAME labels (aggregated off `rows`, not the sort).
      const groups = [...el.querySelectorAll('.statistics__group')]
      expect(groups.map((g) => text(g.querySelector('.statistics__group-label')!))).toEqual([
        'Person',
        'Subscription',
        'Tjänstgöring',
      ])

      await click(fixture, sortHeader(el, 'Resurstyp'))
      expect(typeColumn(el)).toEqual(['Person', 'Subscription', 'Tjänstgöring'])

      await click(fixture, sortHeader(el, 'Resurstyp'))
      expect(typeColumn(el)).toEqual(['Tjänstgöring', 'Subscription', 'Person'])
    })
  })

  it('sorts timeOfOccurance chronologically and puts a row without one last', async () => {
    serveOnePage([
      entry({ resourceType: 'Person', timeOfOccurance: '2026-06-01T10:00:00Z' }),
      entry({ resourceType: 'Group' }),
      entry({ resourceType: 'Activity', timeOfOccurance: '2026-01-01T10:00:00Z' }),
    ])
    const fixture = await mountView()
    const el = root(fixture)

    const column = () => rows(el).map((row) => text(cells(row)[0]))

    await click(fixture, sortHeader(el, 'Tidpunkt'))
    expect(column()).toEqual(['Aktivitet', 'Person', 'Grupp'])

    // Blanks stay last when the direction flips.
    await click(fixture, sortHeader(el, 'Tidpunkt'))
    expect(column()).toEqual(['Person', 'Aktivitet', 'Grupp'])
  })

  it('sorts each of the three count columns by MAGNITUDE, both directions', async () => {
    // The SAME three values in a different order down each column, so each column's
    // correct order is wrong for the other two. 9 / 10 / 100 fail under text collation.
    serveOnePage([
      entry({ resourceType: 'Person', newCount: 10, updatedCount: 9, deletedCount: 100 }),
      entry({ resourceType: 'Group', newCount: 9, updatedCount: 100, deletedCount: 10 }),
      entry({ resourceType: 'Activity', newCount: 100, updatedCount: 10, deletedCount: 9 }),
    ])
    const fixture = await mountView()
    const el = root(fixture)
    const callsAfterLoad = fetchMock.mock.calls.length

    const cases = [
      { label: 'Nya', ascending: ['Grupp', 'Person', 'Aktivitet'] },
      { label: 'Uppdaterade', ascending: ['Person', 'Aktivitet', 'Grupp'] },
      { label: 'Borttagna', ascending: ['Aktivitet', 'Grupp', 'Person'] },
    ]
    const column = () => rows(el).map((row) => text(cells(row)[0]))

    for (const { label, ascending } of cases) {
      await click(fixture, sortHeader(el, label))
      expect(column(), label).toEqual(ascending)

      await click(fixture, sortHeader(el, label))
      // Every value in the column is distinct, so descending is exactly the reverse.
      expect(column(), label).toEqual([...ascending].reverse())
    }

    // REQ-UX-16 survived: `numeric` and `sortable` are independent flags.
    const headers = el.querySelectorAll('thead th')
    const row = cells(rows(el)[0])
    for (const [offset, key] of STATISTICS_COUNT_KEYS.entries()) {
      const index = offset + 1 // column 0 is resourceType
      expect(headers[index].querySelector('button'), key).not.toBeNull()
      expect([...headers[index].classList], key).toContain('data-table__th--numeric')
      expect([...row[index].classList], key).toContain('data-table__td--numeric')
      expect([...row[index].classList], key).toContain('tabular-nums')
    }

    // Still client-side: /statistics declares no `sortkey` (REQ-API-00).
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
    for (const [url] of fetchMock.mock.calls) {
      expect(url as string).not.toContain('sortkey')
    }
  })

  it('sorts a 0 count as a NUMBER and not as a blank, in both directions', async () => {
    serveOnePage([
      entry({ resourceType: 'Person', newCount: 5 }),
      entry({ resourceType: 'Group', newCount: 0 }),
      entry({ resourceType: 'Activity', newCount: 12 }),
    ])
    const fixture = await mountView()
    const el = root(fixture)

    const types = () => rows(el).map((row) => text(cells(row)[0]))
    const counts = () => rows(el).map((row) => text(cells(row)[1]))

    await click(fixture, sortHeader(el, 'Nya'))
    // Ascending, the zero is the SMALLEST value and leads.
    expect(types()).toEqual(['Grupp', 'Person', 'Aktivitet'])
    expect(counts()).toEqual(['0', '5', '12'])

    await click(fixture, sortHeader(el, 'Nya'))
    // Descending it goes LAST — a blank would sit last in both directions.
    expect(types()).toEqual(['Aktivitet', 'Person', 'Grupp'])
    expect(counts()).toEqual(['12', '5', '0'])
    // ...and it stays a digit throughout, never the em dash a blank cell would get.
    expect(counts()).not.toContain('—')
  })

  // Row identity: a StatisticsEntry has NO id, and no field combination is unique either.
  describe('row keys', () => {
    /** Two byte-identical entries: same resourceType, same counts, same instant. */
    function identical(): StatisticsEntry {
      return {
        resourceType: 'Person',
        newCount: 4,
        updatedCount: 2,
        deletedCount: 0,
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }
    }

    it('gives byte-identical entries distinct keys that survive a load more', async () => {
      servePages({
        '': { logs: [identical(), identical()], pageToken: 'CURSOR-2' },
        'CURSOR-2': { logs: [identical()], pageToken: null },
      })
      const fixture = await mountView()
      const el = root(fixture)

      // BOTH identical entries render — collapsing them would hide half the data.
      expect(rows(el)).toHaveLength(2)
      const before = rowKeys(fixture)
      expect(new Set(before).size).toBe(2)
      const firstRowElement = rows(el)[0]

      await click(fixture, loadMoreButton(fixture)!)

      const after = rowKeys(fixture)
      expect(after).toHaveLength(3)
      expect(new Set(after).size).toBe(3)
      // Paging APPENDS, so page one's keys are unchanged — and their DOM nodes with them.
      expect(after.slice(0, 2)).toEqual(before)
      expect(rows(el)[0]).toBe(firstRowElement)
    })

    it('renders each identical entry under its own key, so no row mistracks its record', async () => {
      // A reorder is what exposes a duplicate key, so the reorder is a PRECONDITION and is
      // asserted (UC-INF-42); the fixture makes `Resurstyp` the ONLY header that moves a row.
      // Angular reports a duplicated `track` key with a console warning (NG0955), which is
      // what the filter below looks for (Vue's said "Duplicate keys").
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      serveOnePage([
        identical(),
        identical(),
        entry({ resourceType: 'Group', newCount: 9, updatedCount: 9, deletedCount: 9 }),
      ])
      const fixture = await mountView()
      const el = root(fixture)

      const types = () => rows(el).map((row) => text(cells(row)[0]))
      const loadOrder = types()
      expect(loadOrder).toEqual(['Person', 'Person', 'Grupp'])

      await click(fixture, sortHeader(el, 'Resurstyp'))

      // The rows really MOVED: Grupp collates before Person, so the row loaded last leads.
      const sortedOrder = types()
      expect(sortedOrder).toEqual(['Grupp', 'Person', 'Person'])
      expect(sortedOrder).not.toEqual(loadOrder)

      expect(rows(el)).toHaveLength(3)
      const duplicates = warn.mock.calls
        .map((call) => String(call[0]))
        .filter((message) => /duplicate/i.test(message))
      expect(duplicates).toEqual([])
    })
  })

  // REQ-UX-18: read-only statistics need no filled button — ZERO, with rows and when empty.
  it('renders zero primary buttons with rows', async () => {
    serveOnePage([entry({ newCount: 3 })])
    const el = root(await mountView())

    expect(rows(el)).toHaveLength(1)
    expect(el.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('renders zero primary buttons in the empty state', async () => {
    serveOnePage([])
    const el = root(await mountView())

    expect(text(el)).toContain('Ingen statistik ännu')
    // No chart either: there is nothing to total.
    expect(el.querySelector('.statistics__chart')).toBeNull()
    expect(el.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('shows the loading skeleton while the first page is in flight', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    fetchMock.mockImplementation(async () => {
      await gate
      return statisticsEnvelope([entry({ resourceType: 'Person', newCount: 8 })], null)
    })

    const fixture = await mountView()
    const el = root(fixture)

    // Skeleton rows — never an empty state; the chart waits for real numbers.
    expect(el.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(text(el)).not.toContain('Ingen statistik ännu')
    expect(el.querySelector('.statistics__chart')).toBeNull()

    release()
    await settle(fixture)

    expect(el.querySelectorAll('.app-skeleton')).toHaveLength(0)
    expect(el.querySelector('.statistics__chart')).not.toBeNull()
  })

  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state.
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const el = root(await mountView())

    expect(el.querySelector('.list-load-error')).not.toBeNull()
    expect(text(el)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(el)).not.toContain('Ingen statistik ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(el.querySelectorAll('.app-button--primary')).toHaveLength(0)
    expect([...el.querySelectorAll('button')].some((b) => text(b) === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    serveOnePage([])
    const el = root(await mountView())

    expect(text(el)).toContain('Ingen statistik ännu')
    expect(el.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const el = root(await mountView())

    expect(el.querySelector('.statistics')).not.toBeNull()
    // Nothing loaded, so the screen reads as empty rather than as a half-drawn chart.
    expect(el.querySelector('.statistics__chart')).toBeNull()
  })

  // The count field names are used verbatim as i18n keys, so pin that every one RESOLVES
  // in both catalogs rather than falling back to the key path.
  it('has column and chart labels for every count key in both catalogs', () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      const keys = [
        'statistics.title',
        'statistics.empty',
        'statistics.columns.resourceType',
        'statistics.columns.timeOfOccurance',
        'statistics.chart.title',
        'statistics.chart.windowUnknown',
        'monitoring.tabs.logs',
        'monitoring.tabs.statistics',
        ...STATISTICS_COUNT_KEYS.flatMap((key) => [
          `statistics.columns.${key}`,
          `statistics.chart.kind.${key}`,
        ]),
      ]
      for (const key of keys) {
        const label = t(key)
        expect(label, `${locale} ${key}`).not.toBe(key)
        expect(label.length, `${locale} ${key}`).toBeGreaterThan(0)
      }
    }
  })
})

// data-testid (D23 / UC-INF-74 phase 4c): the entity word, the ROW SHAPE, and the chart.
describe('StatisticsListView data-testid (D23 / UC-INF-74 phase 4c)', () => {
  it('names every element a test drives, and nothing else', async () => {
    serveOnePage([
      entry({
        resourceType: 'Person',
        newCount: 12,
        updatedCount: 3,
        deletedCount: 1,
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }),
    ])
    const el = root(await mountView())

    // Exhaustive AND ordered, so it moves in both directions.
    expect(testids(el)).toEqual([
      'statistics-chart',
      'chart-group-Person',
      'chart-bar-new-count',
      'chart-bar-updated-count',
      'chart-bar-deleted-count',
      'statistics-table',
      'sort-resource-type',
      'sort-new-count',
      'sort-updated-count',
      'sort-deleted-count',
      'sort-time-of-occurance',
      'statistics-row',
      'cell-resource-type',
      'cell-new-count',
      'cell-updated-count',
      'cell-deleted-count',
      'cell-time-of-occurance',
    ])
  })

  /**
   * THE LOAD-BEARING ONE: `rowKey` returns a LOAD INDEX, so a suffixed row id would be
   * D23's forbidden generated index. `testidAnonymousRows` prevents that.
   */
  it('keys the rows BARE, because a StatisticsEntry carries no id of its own', async () => {
    serveOnePage([
      entry({ resourceType: 'Person' }),
      entry({ resourceType: 'Group' }),
      entry({ resourceType: 'Activity' }),
    ])
    const el = root(await mountView())

    expect(el.querySelectorAll('[data-testid="statistics-row"]')).toHaveLength(3)
    // The narrow anti-reversion pattern: `-row-<digits>`.
    expect(testids(el).filter((id) => /-row-\d+$/.test(id))).toEqual([])

    // And the bare id is deliberately AMBIGUOUS.
    expect(() => testid(el, 'statistics-row')).toThrow(/found 3/)
  })

  it('reaches one row by position and reads its cells without a CSS class', async () => {
    serveOnePage([
      entry({ resourceType: 'Person', newCount: 1 }),
      entry({ resourceType: 'Group', newCount: 7 }),
    ])
    const el = root(await mountView())

    // What a test author writes for "the second row's Nya count".
    const second = el.querySelectorAll('[data-testid="statistics-row"]')[1]
    expect(text(testid(second, 'cell-resource-type'))).toBe('Grupp')
    expect(text(testid(second, 'cell-new-count'))).toBe('7')
  })

  it('reaches one chart bar through its group, with no reliance on bar order', async () => {
    serveOnePage([
      entry({ resourceType: 'Person', newCount: 4, updatedCount: 2 }),
      entry({ resourceType: 'Group', newCount: 9 }),
    ])
    const el = root(await mountView())

    const person = testid(el, 'chart-group-Person')
    expect(text(testid(person, 'chart-bar-new-count'))).toBe('4')
    expect(text(testid(person, 'chart-bar-updated-count'))).toBe('2')
    expect(text(testid(testid(el, 'chart-group-Group'), 'chart-bar-new-count'))).toBe('9')

    // The bar id repeats once per group, so it is only unique THROUGH the group.
    expect(() => testid(el, 'chart-bar-new-count')).toThrow(/found 2/)
  })

  it('names the load-more button, and it is the button that pages', async () => {
    servePages({
      '': { logs: [entry({ resourceType: 'Person' })], pageToken: 'p2' },
      p2: { logs: [entry({ resourceType: 'Group' })], pageToken: null },
    })
    const fixture = await mountView()
    const el = root(fixture)

    const more = testid(el, 'load-more')
    expect(more.tagName).toBe('BUTTON')
    await click(fixture, more)

    expect(el.querySelectorAll('[data-testid="statistics-row"]')).toHaveLength(2)
    // Exhausted cursor: the button is gone, and so is its id.
    expect(testids(el)).not.toContain('load-more')
  })

  it('adds no ids at all to the empty state, the error state or the skeleton', async () => {
    serveOnePage([])
    expect(testids(root(await mountView()))).toEqual([])

    fetchMock.mockRejectedValue(new Error('network down'))
    // ListLoadError is its own component and outside this phase; this screen adds nothing.
    expect(testids(root(await mountView()))).toEqual([])
  })
})

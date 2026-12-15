import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectField } from '@/components/kit'
import type { LogRow } from '@/composables'
import type { LogEntry, SeverityLevel } from '@/api'
import { i18n, t } from '@/i18n'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { sortHeader } from '../../../testing/sortHeader'
import { testid, testids } from '../../../testing/testid'
import { LogListView } from './log-list-view'

// This spec mocks `fetch`, NOT `log.list` — deliberately. The acceptance criterion is that
// entries are read from `body.logs` (/log's wire key is a contract quirk); mocking
// `log.list` would mock away the exact binding the criterion names. As a bonus every paging
// assertion below inspects the real query string rather than a params object.
const fetchMock = vi.fn()

/** A gateway 200 whose body is the `/log` envelope, verbatim. */
function logEnvelope(logs: LogEntry[], pageToken: string | null): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ logs, pageToken })),
  } as unknown as Response
}

/**
 * Serve `/log` from a map of pageToken → page. The key '' is the first page (no token).
 * Keyed on the token rather than on call order because the core PREFETCHES the next page.
 */
function servePages(pages: Record<string, { logs: LogEntry[]; pageToken: string | null }>) {
  fetchMock.mockImplementation((url: string) => {
    const token = new URLSearchParams(url.split('?')[1] ?? '').get('pageToken') ?? ''
    const page = pages[token]
    if (!page) throw new Error(`unexpected /log request: ${url}`)
    return Promise.resolve(logEnvelope(page.logs, page.pageToken))
  })
}

/** The common single-page case. */
function serveOnePage(logs: LogEntry[]) {
  servePages({ '': { logs, pageToken: null } })
}

/** The query params of the Nth fetch call, as a plain object. */
function queryOf(n: number): Record<string, string> {
  const url = fetchMock.mock.calls[n][0] as string
  return Object.fromEntries(new URLSearchParams(url.split('?')[1] ?? ''))
}

/**
 * A minimal LogEntry: `severityLevel` and `message` are the ONLY required fields, so the
 * default carries nothing else.
 */
function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return { message: 'Provisionering klar', severityLevel: 'Info', ...overrides }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'monitoring', component: LogListView },
  // All five EndPoint detail routes — the deep-link targets of `resourceId`.
  { path: 'organisations/:id', component: Stub },
  { path: 'persons/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  { path: 'duties/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
]

/** A fresh testing module per mount (one harness per module), as Vue built one router per mount. */
async function mountView() {
  TestBed.resetTestingModule()
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  const harness = await RouterTestingHarness.create('/monitoring')
  await settle(harness.fixture)
  const root = harness.fixture.nativeElement as HTMLElement
  return { root, harness }
}

type Mounted = Awaited<ReturnType<typeof mountView>>

const text = (el: Element) => (el.textContent ?? '').trim()
const rows = (root: ParentNode) => [...root.querySelectorAll('tbody tr')]
const cells = (row: Element) => [...row.querySelectorAll('td')]
const buttons = (root: ParentNode) => [...root.querySelectorAll('button')]

function loadMoreButton(root: ParentNode) {
  return buttons(root).find((b) => text(b).includes('Hämta fler'))
}

async function click({ harness }: Mounted, el: Element) {
  ;(el as HTMLElement).click()
  await settle(harness.fixture)
}

/** VTU `findComponent(SelectField).vm.$emit('update:modelValue', value)`: the select's model emits. */
async function chooseSeverity({ harness }: Mounted, value: string) {
  const select = harness.fixture.debugElement.query(By.directive(SelectField))
  ;(select.componentInstance as SelectField).value.set(value)
  await settle(harness.fixture)
}

/**
 * The keys the rows are rendered under, read off the view's `tableRows`. Nothing in the
 * DOM carries them, and a LogEntry has no id — so their uniqueness and stability IS the
 * design decision under test. The assertions never state what a key IS.
 */
function rowKeys({ harness }: Mounted): number[] {
  const view = harness.routeDebugElement!.componentInstance as unknown as {
    tableRows: () => LogRow[]
  }
  return view.tableRows().map((row) => row.key)
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('LogListView (UC-MON-01)', () => {
  it('reads the rows from body.logs and renders all five columns', async () => {
    serveOnePage([
      entry({
        severityLevel: 'Warning',
        message: 'Okänd kurskod SV01',
        messageType: 'MAPPING',
        resourceType: 'Person',
        resourceId: 'p-1',
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }),
    ])
    const { root } = await mountView()

    expect(fetchMock.mock.calls[0][0]).toContain('/log?')
    expect([...root.querySelectorAll('thead th')].map(text)).toEqual([
      'Nivå',
      'Meddelande',
      'Resurstyp',
      'Resurs-id',
      'Tidpunkt',
    ])

    const row = cells(rows(root)[0])
    expect(row).toHaveLength(5)
    expect(text(row[0])).toBe('Varning')
    expect(text(row[1])).toContain('Okänd kurskod SV01')
    // messageType is a qualifier on the message, not a sixth column.
    expect(text(row[1])).toContain('MAPPING')
    expect(text(row[2])).toBe('Person')
    expect(text(row[3])).toBe('p-1')
    // The timestamp renders as a locale date-time, not the raw ISO string.
    expect(text(row[4])).not.toBe('—')
    expect(text(row[4])).not.toContain('2026-07-01T08:15:00Z')
  })

  // Paging (REQ-UX-04 + decision C1). /log takes ONLY `limit` and `pageToken`, so the
  // assertion is on the whole param SET, not on named absences.
  it('pages via body.pageToken and sends ONLY { pageToken } on a token-bearing fetch', async () => {
    servePages({
      '': { logs: [entry({ message: 'sida 1' })], pageToken: 'CURSOR-2' },
      'CURSOR-2': { logs: [entry({ message: 'sida 2' })], pageToken: null },
    })
    const mounted = await mountView()
    const { root } = mounted

    // The first-page fetch carries the full param set: the limit and nothing else.
    expect(queryOf(0)).toEqual({ limit: '50' })
    // The prefetch of the next page carries the token and NOTHING else.
    expect(queryOf(1)).toEqual({ pageToken: 'CURSOR-2' })

    await click(mounted, loadMoreButton(root)!)

    expect(rows(root)).toHaveLength(2)
    expect(text(root)).toContain('sida 1')
    expect(text(root)).toContain('sida 2')
    // Every token-bearing call, across the whole run, stayed token-only.
    for (const [url] of fetchMock.mock.calls) {
      const params = Object.fromEntries(new URLSearchParams((url as string).split('?')[1] ?? ''))
      if (params['pageToken']) expect(Object.keys(params)).toEqual(['pageToken'])
      expect(params['sortkey']).toBeUndefined()
    }
    // The cursor is exhausted, so the load-more button is gone.
    expect(loadMoreButton(root)).toBeUndefined()
  })

  // REQ-UX-17 — severity is a semantic token PAIRED with an icon and a text label.
  it('makes Error rows visually distinct and labels them with an icon plus text', async () => {
    serveOnePage([
      entry({ severityLevel: 'Error', message: 'Serverfel vid import' }),
      entry({ severityLevel: 'Info', message: 'Import klar' }),
    ])
    const { root } = await mountView()

    const all = rows(root)
    expect([...all[0].classList]).toContain('log-list__row--error')
    expect([...all[1].classList]).not.toContain('log-list__row--error')

    const badge = all[0].querySelector('.app-badge')!
    expect([...badge.classList]).toContain('app-badge--error')
    // The two carriers colour cannot replace: an icon and a word.
    expect(badge.querySelector('svg')).not.toBeNull()
    expect(text(badge)).toBe('Fel')
  })

  it('renders each of the three severity levels with its own token and label', async () => {
    serveOnePage([
      entry({ severityLevel: 'Info', message: 'a' }),
      entry({ severityLevel: 'Warning', message: 'b' }),
      entry({ severityLevel: 'Error', message: 'c' }),
    ])
    const { root } = await mountView()

    const badges = [...root.querySelectorAll('tbody .app-badge')]
    expect(badges.map(text)).toEqual(['Info', 'Varning', 'Fel'])
    expect(badges.map((b) => [...b.classList].find((c) => c.startsWith('app-badge--')))).toEqual([
      'app-badge--info',
      'app-badge--warning',
      'app-badge--error',
    ])
    // Every badge carries an icon, not just a hue.
    expect(badges.every((b) => b.querySelector('svg') !== null)).toBe(true)
  })

  // Deep-linking (business rule): a populated resourceType + resourceId always resolves.
  it('deep-links resourceId to the matching detail route for all five resource types', async () => {
    serveOnePage([
      entry({ resourceType: 'Organisation', resourceId: 'org-1' }),
      entry({ resourceType: 'Person', resourceId: 'p-1' }),
      entry({ resourceType: 'Group', resourceId: 'g-1' }),
      entry({ resourceType: 'Duty', resourceId: 'd-1' }),
      entry({ resourceType: 'Activity', resourceId: 'a-1' }),
    ])
    const { root } = await mountView()

    const links = [...root.querySelectorAll('tbody a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/organisations/org-1',
      '/persons/p-1',
      '/groups/g-1',
      '/duties/d-1',
      '/activities/a-1',
    ])
    // The link's text is the id the row shows, not the route path.
    expect(text(links[3])).toBe('d-1')
  })

  it('renders no link when either half of the resource is missing', async () => {
    serveOnePage([
      // Neither half: nothing to link and nothing to show.
      entry({ message: 'ingen resurs' }),
      // An id with no type: five entities could own it, so it cannot be addressed.
      entry({ message: 'bara id', resourceId: 'orphan-1' }),
      // A type with no id: no record to point at.
      entry({ message: 'bara typ', resourceType: 'Group' }),
    ])
    const { root } = await mountView()

    expect(root.querySelectorAll('tbody a')).toHaveLength(0)

    const all = rows(root)
    expect(text(cells(all[0])[2])).toBe('—')
    expect(text(cells(all[0])[3])).toBe('—')
    // The unaddressable id is still SHOWN — just not as a link.
    expect(text(cells(all[1])[3])).toBe('orphan-1')
    expect(text(cells(all[2])[2])).toBe('Grupp')
    expect(text(cells(all[2])[3])).toBe('—')
  })

  // UC-INF-58 — a `resourceType` the detail-route table does not list, WITH an id. In Vue
  // the row used to throw during render; here it must render as text.
  it('renders an unroutable resourceType as text and still links the listed row (UC-INF-58)', async () => {
    const UNROUTABLE = 'Subscription'
    serveOnePage([
      entry({ message: 'okänd typ', resourceType: UNROUTABLE, resourceId: 'sub-1' }),
      entry({ message: 'känd typ', resourceType: 'Person', resourceId: 'p-1' }),
    ])
    const { root } = await mountView()

    const all = rows(root)
    expect(all).toHaveLength(2)

    // No link — but no information lost either: the raw wire type and the id are on screen.
    expect(text(cells(all[0])[2])).toBe('Subscription')
    expect(text(cells(all[0])[3])).toBe('sub-1')
    expect(all[0].querySelectorAll('a')).toHaveLength(0)

    // THE PRECONDITION: the listed type on the same page still deep-links.
    expect(cells(all[1])[3].querySelector('a')!.getAttribute('href')).toBe('/persons/p-1')
    expect(root.querySelectorAll('tbody a')).toHaveLength(1)

    expect(text(root)).not.toContain('undefined')
    expect(root.innerHTML).not.toContain('enums.resourceType')
  })

  // Everything except `severityLevel` and `message` is optional in the contract.
  it('renders a row with no time, no messageType and no resource without printing "undefined"', async () => {
    serveOnePage([entry({ message: 'Bara ett meddelande', severityLevel: 'Info' })])
    const { root } = await mountView()

    const row = cells(rows(root)[0])
    expect(text(row[0])).toBe('Info')
    // No messageType line appended to the message.
    expect(text(row[1])).toBe('Bara ett meddelande')
    expect(text(row[2])).toBe('—')
    expect(text(row[3])).toBe('—')
    expect(text(row[4])).toBe('—')
    expect(text(root)).not.toContain('undefined')
    expect(text(root)).not.toContain('NaN')
  })

  // The severity filter is CLIENT-SIDE because /log has no severity param, and the screen
  // has to say so while pages remain.
  it('narrows rows with the client-side severity filter and states its scope while pages remain', async () => {
    servePages({
      '': {
        logs: [
          entry({ severityLevel: 'Info', message: 'info-rad' }),
          entry({ severityLevel: 'Error', message: 'fel-rad' }),
        ],
        pageToken: 'CURSOR-2',
      },
      'CURSOR-2': { logs: [entry({ message: 'sida-2' })], pageToken: null },
    })
    const mounted = await mountView()
    const { root } = mounted
    const callsAfterLoad = fetchMock.mock.calls.length

    // The honest caveat, with its reason, while more pages exist.
    expect(text(root)).toContain('Filtrerar hämtade rader')
    expect(text(root)).toContain('/log har inget filter för allvarlighetsgrad')

    await chooseSeverity(mounted, 'Error')

    expect(rows(root)).toHaveLength(1)
    expect(text(root)).toContain('fel-rad')
    expect(text(root)).not.toContain('info-rad')
    // A client-side filter costs no request, and certainly sends no severity param.
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)

    // Clearing restores every level, still without a request.
    await click(
      mounted,
      buttons(root).find((b) => text(b) === 'Rensa filter')!,
    )
    expect(rows(root)).toHaveLength(2)
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
  })

  it('drops the filter-scope caveat once every page is loaded', async () => {
    servePages({
      '': { logs: [entry({ message: 'sida 1' })], pageToken: 'CURSOR-2' },
      'CURSOR-2': { logs: [entry({ message: 'sida 2' })], pageToken: null },
    })
    const mounted = await mountView()
    const { root } = mounted

    expect(text(root)).toContain('/log har inget filter för allvarlighetsgrad')
    expect(text(root)).toContain('Sorterar hämtade rader')

    await click(mounted, loadMoreButton(root)!)

    // The loaded rows now ARE the whole log, so both caveats are gone.
    expect(text(root)).not.toContain('/log har inget filter för allvarlighetsgrad')
    expect(text(root)).not.toContain('Sorterar hämtade rader')
  })

  // Sorting is CLIENT-SIDE (UC-INF-09 / D1). /log declares no `sortkey` at all.
  describe('client-side sorting', () => {
    function column(root: ParentNode, index: number) {
      return rows(root).map((row) => text(cells(row)[index]))
    }

    it('offers severityLevel, message, resourceType and timeOfOccurance as sortable', async () => {
      serveOnePage([entry()])
      const { root } = await mountView()
      // Four of the five columns; `resourceId` (an opaque id) is the one left out.
      expect(root.querySelectorAll('thead button')).toHaveLength(4)
    })

    it('sorts severityLevel by ESCALATION, not by either alphabet, in both directions', async () => {
      serveOnePage([
        entry({ severityLevel: 'Warning', message: 'b' }),
        entry({ severityLevel: 'Error', message: 'c' }),
        entry({ severityLevel: 'Info', message: 'a' }),
      ])
      const mounted = await mountView()
      const { root } = mounted
      const callsAfterLoad = fetchMock.mock.calls.length

      const header = () => sortHeader(root, 'Nivå')
      await click(mounted, header())
      // The one order this column exists for: least severe first, most severe last.
      expect(column(root, 0)).toEqual(['Info', 'Varning', 'Fel'])
      // BOTH alphabets are wrong here (wire literals and sv-SE labels).
      expect(column(root, 0)).not.toEqual(['Fel', 'Info', 'Varning'])

      await click(mounted, header())
      expect(column(root, 0)).toEqual(['Fel', 'Varning', 'Info'])

      // A slot-rendered column really does sort, and the slot keeps drawing its badge.
      const badges = rows(root).map((row) => row.querySelector('.app-badge'))
      expect(badges.every((badge) => badge !== null)).toBe(true)
      expect(
        badges.map((badge) => [...badge!.classList].find((c) => c.startsWith('app-badge--'))),
      ).toEqual(['app-badge--error', 'app-badge--warning', 'app-badge--info'])

      // REQ-UX-16 is independent of sortability: the header gained a button and stayed
      // LEFT-aligned with no tabular figures.
      const th = root.querySelectorAll('thead th')[0]
      expect(th.querySelector('button')).not.toBeNull()
      expect([...th.classList]).not.toContain('data-table__th--numeric')
      expect([...cells(rows(root)[0])[0].classList]).not.toContain('tabular-nums')

      // A client-side sort costs no request, and certainly sends no sortkey.
      expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
      for (const [url] of fetchMock.mock.calls) {
        expect(url as string).not.toContain('sortkey')
      }
    })

    it('reorders the message column both directions with no request and no sortkey', async () => {
      serveOnePage([
        entry({ message: 'Ängström' }),
        entry({ message: 'Zetterberg' }),
        entry({ message: 'Åkesson' }),
      ])
      const mounted = await mountView()
      const { root } = mounted
      const callsAfterLoad = fetchMock.mock.calls.length

      const header = () => sortHeader(root, 'Meddelande')
      await click(mounted, header())
      // sv-SE collation: å/ä/ö sort AFTER z.
      expect(column(root, 1)).toEqual(['Zetterberg', 'Åkesson', 'Ängström'])

      await click(mounted, header())
      expect(column(root, 1)).toEqual(['Ängström', 'Åkesson', 'Zetterberg'])

      expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
      for (const [url] of fetchMock.mock.calls) {
        expect(url as string).not.toContain('sortkey')
      }
    })

    it('sorts timeOfOccurance chronologically and puts a row without one last', async () => {
      serveOnePage([
        entry({ message: 'mitten', timeOfOccurance: '2026-06-01T10:00:00Z' }),
        entry({ message: 'utan tid' }),
        entry({ message: 'äldst', timeOfOccurance: '2026-01-01T10:00:00Z' }),
      ])
      const mounted = await mountView()
      const { root } = mounted

      await click(mounted, sortHeader(root, 'Tidpunkt'))
      expect(column(root, 1)).toEqual(['äldst', 'mitten', 'utan tid'])

      // Blanks stay last when the direction flips.
      await click(mounted, sortHeader(root, 'Tidpunkt'))
      expect(column(root, 1)).toEqual(['mitten', 'äldst', 'utan tid'])
    })

    it('sorts resourceType by its localised label, blanks last', async () => {
      serveOnePage([
        entry({ message: 'a', resourceType: 'Organisation' }),
        entry({ message: 'b' }),
        entry({ message: 'c', resourceType: 'Activity' }),
      ])
      const mounted = await mountView()
      const { root } = mounted

      await click(mounted, sortHeader(root, 'Resurstyp'))
      expect(column(root, 2)).toEqual(['Aktivitet', 'Skolenhet', '—'])
    })
  })

  // Row identity: a LogEntry has NO id, and no field combination is unique either.
  describe('row keys', () => {
    /** Two byte-identical entries: the same message, resource and instant. */
    function identical(): LogEntry {
      return {
        message: 'Kunde inte mappa kurskod',
        severityLevel: 'Error',
        messageType: 'MAPPING',
        resourceType: 'Person',
        resourceId: 'p-1',
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }
    }

    it('gives byte-identical entries distinct keys that survive a load more', async () => {
      servePages({
        '': { logs: [identical(), identical()], pageToken: 'CURSOR-2' },
        'CURSOR-2': { logs: [identical()], pageToken: null },
      })
      const mounted = await mountView()
      const { root } = mounted

      expect(rows(root)).toHaveLength(2)
      const before = rowKeys(mounted)
      // Distinct despite identical content: two log lines are two log lines.
      expect(new Set(before).size).toBe(2)
      const firstRowElement = rows(root)[0]

      await click(mounted, loadMoreButton(root)!)

      const after = rowKeys(mounted)
      expect(after).toHaveLength(3)
      expect(new Set(after).size).toBe(3)
      // Paging APPENDS, so page one's keys are unchanged — and their DOM nodes with them.
      expect(after.slice(0, 2)).toEqual(before)
      expect(rows(root)[0]).toBe(firstRowElement)
    })

    it('renders each identical entry under its own key, so no row mistracks its record', async () => {
      // A reorder is what exposes a duplicate key, so the reorder is a PRECONDITION and is
      // asserted (UC-INF-42). The fixture makes `Meddelande` the ONLY header that moves a row.
      // Angular reports a duplicated `track` key with a console warning (NG0955), which is
      // what the filter below looks for (Vue's said "Duplicate keys").
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      serveOnePage([
        identical(),
        identical(),
        entry({ message: 'Anslutning bruten', severityLevel: 'Error' }),
      ])
      const mounted = await mountView()
      const { root } = mounted

      // The sorted column's own text: `.log-list__message` is the message on its own.
      const messages = () => rows(root).map((row) => text(row.querySelector('.log-list__message')!))
      const loadOrder = messages()
      expect(loadOrder).toEqual([
        'Kunde inte mappa kurskod',
        'Kunde inte mappa kurskod',
        'Anslutning bruten',
      ])

      await click(mounted, sortHeader(root, 'Meddelande'))

      // The rows really MOVED: sv-SE collates A before K, so the row loaded last leads.
      const sortedOrder = messages()
      expect(sortedOrder).toEqual([
        'Anslutning bruten',
        'Kunde inte mappa kurskod',
        'Kunde inte mappa kurskod',
      ])
      expect(sortedOrder).not.toEqual(loadOrder)

      expect(rows(root)).toHaveLength(3)
      const duplicates = warn.mock.calls
        .map((call) => String(call[0]))
        .filter((message) => /duplicate/i.test(message))
      expect(duplicates).toEqual([])
    })

    it('keeps a row bound to its own record when the filter changes', async () => {
      // The guard against keying on the FILTERED position: with a visibleRows index the
      // Error row would take over the Info row's key and its element.
      serveOnePage([
        entry({ severityLevel: 'Info', message: 'info-rad' }),
        entry({ severityLevel: 'Error', message: 'fel-rad' }),
      ])
      const mounted = await mountView()
      const { root } = mounted

      const [infoElement, errorElement] = rows(root)
      const errorKey = rowKeys(mounted)[1]

      await chooseSeverity(mounted, 'Error')

      const remaining = rows(root)
      expect(remaining).toHaveLength(1)
      expect(text(remaining[0])).toContain('fel-rad')
      // The Error row kept ITS key, so its element was reused — not the Info row's.
      expect(rowKeys(mounted)).toEqual([errorKey])
      expect(remaining[0]).toBe(errorElement)
      expect(remaining[0]).not.toBe(infoElement)
    })
  })

  // REQ-UX-18: a read-only log needs no filled button — ZERO, with rows and when empty.
  it('renders zero primary buttons with rows', async () => {
    serveOnePage([entry({ severityLevel: 'Error' })])
    const { root } = await mountView()

    expect(rows(root)).toHaveLength(1)
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('renders zero primary buttons in the empty state', async () => {
    serveOnePage([])
    const { root } = await mountView()

    expect(text(root)).toContain('Inga loggposter ännu')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('shows the loading skeleton while the first page is in flight', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    fetchMock.mockImplementation(async () => {
      await gate
      return logEnvelope([entry({ message: 'kom fram' })], null)
    })

    const { root, harness } = await mountView()

    // Skeleton rows — never an empty state, which would claim there is nothing to show.
    expect(root.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(text(root)).not.toContain('Inga loggposter')

    release()
    await settle(harness.fixture)

    expect(root.querySelectorAll('.app-skeleton')).toHaveLength(0)
    expect(text(root)).toContain('kom fram')
  })

  it('shows the no-matches message when the filter hides every loaded row', async () => {
    serveOnePage([entry({ severityLevel: 'Info', message: 'info-rad' })])
    const mounted = await mountView()

    await chooseSeverity(mounted, 'Error')

    // Distinct from "no logs yet": the filter stays on screen so it can be cleared.
    expect(text(mounted.root)).toContain('Inga loggposter matchar filtret')
    expect(text(mounted.root)).not.toContain('Inga loggposter ännu')
  })

  // UC-INF-29 — a FAILED load must render the ERROR state, never the EMPTY state. BOTH
  // directions, or the pair proves nothing.
  it('renders the error state and NOT the empty state when the initial load fails (UC-INF-29)', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.list-load-error')).not.toBeNull()
    expect(text(root)).toContain('Listan kunde inte hämtas')
    // The claim we must never make about a request that did not answer.
    expect(text(root)).not.toContain('Inga loggposter ännu')
    // REQ-UX-18: the retry is SECONDARY, so the screen's primary count is unchanged.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(0)
    expect(buttons(root).some((b) => text(b) === 'Försök igen')).toBe(true)
  })

  it('renders the empty state and NOT the error state when the load succeeds with no rows (UC-INF-29)', async () => {
    serveOnePage([])
    const { root } = await mountView()

    expect(text(root)).toContain('Inga loggposter ännu')
    expect(root.querySelector('.list-load-error')).toBeNull()
  })

  it('does not crash when the initial fetch fails (presentError path)', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountView()

    expect(root.querySelector('.log-list')).not.toBeNull()
  })

  // UC-INF-57 — the two labels on this screen that UC-INF-45 left on a bare `t()`.
  describe('wire values the catalogs do not list (UC-INF-57)', () => {
    /** The text of column `index` for every visible row, in screen order. */
    function column(root: ParentNode, index: number) {
      return rows(root).map((row) => text(cells(row)[index]))
    }

    // `severityLevel` has a schema enum, so reaching an unlisted level needs the cast;
    // `resourceType` has none, so an unlisted value is ordinary well-typed input.
    const UNKNOWN_LEVEL = 'Critical' as SeverityLevel
    const UNKNOWN_TYPE = 'Subscription'

    // Asserted separately so a catalog edit that adds either key fails HERE.
    it('is asserting over values the catalogs really do not list', () => {
      for (const catalog of [svSE, en]) {
        expect(hasCatalogKey(catalog, `enums.severityLevel.${UNKNOWN_LEVEL}`)).toBe(false)
        expect(hasCatalogKey(catalog, `enums.resourceType.${UNKNOWN_TYPE}`)).toBe(false)
      }
    })

    it('renders an UNKNOWN severityLevel as the raw wire value in the badge', async () => {
      serveOnePage([entry({ message: 'a', severityLevel: UNKNOWN_LEVEL })])
      const { root } = await mountView()

      // The badge is the `severityLevel` cell template, column 0.
      expect(text(root.querySelector('tbody tr .app-badge')!)).toBe('Critical')
      expect(column(root, 0)).toEqual(['Critical'])
      expect(root.innerHTML).not.toContain('enums.severityLevel')
    })

    it('renders an UNKNOWN resourceType as the raw wire value in the cell', async () => {
      serveOnePage([entry({ message: 'a', resourceType: UNKNOWN_TYPE })])
      const { root } = await mountView()

      expect(column(root, 2)).toEqual(['Subscription'])
      expect(root.innerHTML).not.toContain('enums.resourceType')
    })

    // ⚠ The sorted CELL TEXTS against the sv-SE collation of the labels pin both halves at
    // once: revert the cell and a key path shows; revert the sort and the row moves.
    it('sorts an UNKNOWN resourceType by the SAME string the cell shows', async () => {
      // PRECONDITION for the expected collation: P < S < T.
      expect(t('enums.resourceType.Person')).toBe('Person')
      expect(t('enums.resourceType.Duty')).toBe('Tjänstgöring')

      serveOnePage([
        entry({ message: 'a', resourceType: 'Duty' }),
        entry({ message: 'b', resourceType: UNKNOWN_TYPE }),
        entry({ message: 'c', resourceType: 'Person' }),
      ])
      const mounted = await mountView()
      const { root } = mounted

      await click(mounted, sortHeader(root, 'Resurstyp'))
      expect(column(root, 2)).toEqual(['Person', 'Subscription', 'Tjänstgöring'])

      await click(mounted, sortHeader(root, 'Resurstyp'))
      expect(column(root, 2)).toEqual(['Tjänstgöring', 'Subscription', 'Person'])
    })
  })

  // The enum literals are the WIRE values used verbatim as i18n keys, so pin that every
  // one RESOLVES in both catalogs rather than falling back to the key path.
  it('has severityLevel and resourceType labels for every literal in both catalogs', () => {
    const levels: SeverityLevel[] = ['Info', 'Warning', 'Error']
    const types = ['Activity', 'Duty', 'Group', 'Person', 'Organisation']
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const key of [
        ...levels.map((l) => `enums.severityLevel.${l}`),
        ...types.map((type) => `enums.resourceType.${type}`),
      ]) {
        const label = t(key)
        expect(label).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })
})

// data-testid (D23 / UC-INF-74 phase 4c). What is pinned HERE is what this screen decided
// for itself: the entity word, the ROW SHAPE, and the filters row.
describe('LogListView data-testid (D23 / UC-INF-74 phase 4c)', () => {
  it('names every element a test drives, and nothing else', async () => {
    serveOnePage([
      entry({
        severityLevel: 'Warning',
        message: 'Okänd kurskod SV01',
        resourceType: 'Person',
        resourceId: 'p-1',
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }),
    ])
    const { root } = await mountView()

    // Exhaustive AND ordered. `clear-filters` and `load-more` are absent by construction.
    expect(testids(root)).toEqual([
      'filter-severity-level',
      'log-table',
      'sort-severity-level',
      'sort-message',
      'sort-resource-type',
      'sort-time-of-occurance',
      'log-row',
      'cell-severity-level',
      'cell-message',
      'cell-resource-type',
      'cell-resource-id',
      'open-resource',
      'cell-time-of-occurance',
    ])
    // `resourceId` is deliberately NOT sortable, so it has a cell id and no sort id.
    expect(testids(root)).not.toContain('sort-resource-id')
  })

  /**
   * THE LOAD-BEARING ONE: `rowKey` returns a LOAD INDEX, so a suffixed row id would be
   * D23's forbidden generated index.
   */
  it('keys the rows BARE, because a LogEntry carries no id of its own', async () => {
    serveOnePage([
      entry({ message: 'ett', severityLevel: 'Info' }),
      entry({ message: 'tva', severityLevel: 'Warning' }),
      entry({ message: 'tre', severityLevel: 'Error' }),
    ])
    const { root } = await mountView()

    expect(root.querySelectorAll('[data-testid="log-row"]')).toHaveLength(3)
    // The NARROW anti-reversion pattern: `-row-<digits>`.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    // Ambiguous on purpose: the helper refuses to hand back row 0 silently.
    expect(() => testid(root, 'log-row')).toThrow(/found 3/)
  })

  it('survives a re-sort: the ids follow the rows, and none of them is positional', async () => {
    serveOnePage([
      entry({ message: 'ett', severityLevel: 'Info' }),
      entry({ message: 'tva', severityLevel: 'Error' }),
    ])
    const mounted = await mountView()
    const { root } = mounted

    const messageOf = (n: number) =>
      text(testid(root.querySelectorAll('[data-testid="log-row"]')[n], 'cell-message'))
    expect(messageOf(0)).toContain('ett')

    // Sort by severity: escalating, so Error leads once the direction flips.
    await click(mounted, sortHeader(root, 'Nivå'))
    await click(mounted, sortHeader(root, 'Nivå'))

    expect(messageOf(0)).toContain('tva')
    expect(root.querySelectorAll('[data-testid="log-row"]')).toHaveLength(2)
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
  })

  it('names the deep link, and only on a row whose resource resolves to a page', async () => {
    serveOnePage([
      entry({ message: 'lankad', resourceType: 'Person', resourceId: 'p-1' }),
      // No resourceType at all: utils/resourceLink.ts returns null, so the cell is text.
      entry({ message: 'olankad', resourceId: 'x-9' }),
    ])
    const { root } = await mountView()

    const all = root.querySelectorAll('[data-testid="log-row"]')
    expect(testid(all[0], 'open-resource').getAttribute('href')).toBe('/persons/p-1')
    // The unlinked row still has the cell, and still shows the id — it just has no link.
    expect(all[1].querySelectorAll('[data-testid="open-resource"]')).toHaveLength(0)
    expect(text(testid(all[1], 'cell-resource-id'))).toBe('x-9')
  })

  it('names the severity filter and the clear button the way every list screen does', async () => {
    serveOnePage([
      entry({ message: 'info-rad', severityLevel: 'Info' }),
      entry({ message: 'fel-rad', severityLevel: 'Error' }),
    ])
    const mounted = await mountView()
    const { root } = mounted

    // Nothing filtered yet, so there is nothing to clear and no id for it.
    expect(testids(root)).not.toContain('clear-filters')

    // The id is on the CONTROL, not on FormField's layout wrapper.
    expect([...testid(root, 'filter-severity-level').classList]).not.toContain('form-field')

    await chooseSeverity(mounted, 'Error')

    expect(root.querySelectorAll('[data-testid="log-row"]')).toHaveLength(1)
    await click(mounted, testid(root, 'clear-filters'))

    expect(root.querySelectorAll('[data-testid="log-row"]')).toHaveLength(2)
    expect(testids(root)).not.toContain('clear-filters')
  })

  it('names the load-more button, and it is the button that pages', async () => {
    servePages({
      '': { logs: [entry({ message: 'sida 1' })], pageToken: 'CURSOR-2' },
      'CURSOR-2': { logs: [entry({ message: 'sida 2' })], pageToken: null },
    })
    const mounted = await mountView()
    const { root } = mounted

    const more = testid(root, 'load-more')
    expect(more.tagName).toBe('BUTTON')
    await click(mounted, more)

    expect(root.querySelectorAll('[data-testid="log-row"]')).toHaveLength(2)
    expect(testids(root)).not.toContain('load-more')
  })

  it('adds no ids at all to the empty state or the error state', async () => {
    serveOnePage([])
    expect(testids((await mountView()).root)).toEqual([])

    fetchMock.mockRejectedValue(new Error('network down'))
    // The filter stays on screen so it can still be changed (UC-INF-29); ListLoadError
    // contributes nothing.
    expect(testids((await mountView()).root)).toEqual(['filter-severity-level'])
  })
})

import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter } from '@angular/router'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { EndPoint, LogEntry, SeverityLevel } from '@/api'
import { useToast } from '@/components/kit/useToast'
import { i18n, t } from '@/i18n'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { RelatedLogsPanel } from './related-logs-panel'

// This spec mocks `fetch`, NOT `log.list` — the same call LogListView.spec makes, for
// the same reason. `/log`'s wire key is a contract quirk (§5: the array property is
// `logs`, not `data`), and mocking the client would mock away the exact `body.logs`
// binding the panel depends on. Stubbing fetch also means every paging assertion
// below inspects the REAL query string, which is what UC-MON-04's third acceptance
// criterion is about ("only standard /log paging params are used").
const fetchMock = vi.fn()

/** A gateway 200 whose body is the `/log` envelope, verbatim. */
function logEnvelope(logs: LogEntry[], pageToken: string | null): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ logs, pageToken })),
  } as unknown as Response
}

/** Serve one `/log` page. `pageToken` non-null means older pages exist. */
function servePage(logs: LogEntry[], pageToken: string | null = null) {
  fetchMock.mockImplementation(() => Promise.resolve(logEnvelope(logs, pageToken)))
}

/**
 * A minimal LogEntry: `severityLevel` and `message` are the ONLY required fields, so
 * the default carries NEITHER `resourceId` nor `resourceType` — which is exactly the
 * entry that must match nothing.
 */
function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return { message: 'Provisionering klar', severityLevel: 'Info', ...overrides }
}

/**
 * The panel's only routing dependency: REQ-REL-03's "view all in Monitoring" link.
 * `/monitoring` carries NO `?tab=` — the log tab is MonitoringView's default and
 * deliberately has no param of its own.
 */
const ROUTES = [{ path: 'monitoring', children: [] }]

interface Panel {
  fixture: ComponentFixture<RelatedLogsPanel>
  el: HTMLElement
}

function createPanel(resourceType: EndPoint, resourceId: string): Panel {
  TestBed.resetTestingModule()
  TestBed.configureTestingModule({ providers: [provideRouter(ROUTES)] })
  const fixture = TestBed.createComponent(RelatedLogsPanel)
  fixture.componentRef.setInput('resourceType', resourceType)
  fixture.componentRef.setInput('resourceId', resourceId)
  return { fixture, el: fixture.nativeElement as HTMLElement }
}

async function mountPanel(resourceType: EndPoint = 'Organisation', resourceId = 'org-1') {
  const panel = createPanel(resourceType, resourceId)
  await settle(panel.fixture)
  return panel
}

/** The panel's "view all in Monitoring" link. */
function viewAllLink(panel: Panel) {
  return panel.el.querySelector('.related-logs__link')
}

/** Every query param of every fetch in the run, flattened. */
function allParams(): Record<string, string>[] {
  return fetchMock.mock.calls.map(([url]) =>
    Object.fromEntries(new URLSearchParams((url as string).split('?')[1] ?? '')),
  )
}

function rowTexts(panel: Panel): string[] {
  return [...panel.el.querySelectorAll('.related-logs__message')].map(
    (m) => m.textContent?.trim() ?? '',
  )
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('RelatedLogsPanel (UC-MON-04 / REQ-REL-03)', () => {
  // -------------------------------------------------------------------------
  // The match: BOTH halves. `resourceId` alone is ambiguous (five entity types could
  // own that id) and `resourceType` alone names a kind, not a record.
  // -------------------------------------------------------------------------
  it('renders only entries whose resourceId AND resourceType both match', async () => {
    servePage([
      entry({ message: 'träff', resourceType: 'Organisation', resourceId: 'org-1' }),
      // Right id, WRONG type — a different record that happens to share the id.
      entry({ message: 'bara id-match', resourceType: 'Person', resourceId: 'org-1' }),
      // Right type, WRONG id — another organisation entirely.
      entry({ message: 'bara typ-match', resourceType: 'Organisation', resourceId: 'org-2' }),
    ])
    const panel = await mountPanel('Organisation', 'org-1')

    expect(rowTexts(panel)).toEqual(['träff'])
    expect(panel.el.textContent).not.toContain('bara id-match')
    expect(panel.el.textContent).not.toContain('bara typ-match')
  })

  it('excludes an entry carrying neither field without crashing', async () => {
    // The MINIMAL valid LogEntry: both resource fields are optional in the contract,
    // so this is a normal entry, not an edge case.
    servePage([entry({ message: 'ingen resurs' }), entry({ message: 'bara id', resourceId: 'x' })])
    const panel = await mountPanel('Organisation', 'org-1')

    expect(panel.el.querySelector('.related-logs')).not.toBeNull()
    expect(rowTexts(panel)).toEqual([])
    expect(panel.el.textContent).not.toContain('undefined')
    expect(panel.el.textContent).not.toContain('ingen resurs')
  })

  it('matches each of the five resource types against its own entries', async () => {
    const types: EndPoint[] = ['Organisation', 'Person', 'Group', 'Duty', 'Activity']
    servePage(
      types.map((type) =>
        entry({ message: `för ${type}`, resourceType: type, resourceId: 'shared-id' }),
      ),
    )

    for (const type of types) {
      const panel = await mountPanel(type, 'shared-id')
      // The id is shared by all five, so only the TYPE can discriminate here.
      expect(rowTexts(panel)).toEqual([`för ${type}`])
    }
  })

  // -------------------------------------------------------------------------
  // The empty state. Two wordings, because they are two different claims — see
  // `emptyMessage` in the component.
  // -------------------------------------------------------------------------
  it('shows the plain "no related log entries" state when the scan reached the end of the log', async () => {
    // pageToken null → the scan covered the WHOLE log, so "this record has none" is
    // a fact and UC-MON-04's acceptance criterion's exact wording is the honest one.
    servePage([entry({ message: 'annan post', resourceType: 'Person', resourceId: 'p-1' })], null)
    const panel = await mountPanel('Organisation', 'org-1')

    expect(panel.el.textContent).toContain('Inga relaterade loggposter')
    // No bounded caveat: there is nothing left unscanned to caveat.
    expect(panel.el.textContent).not.toContain('senaste loggposterna')
  })

  it('states the bounded scan in the empty state instead of claiming the record has no logs', async () => {
    // pageToken present → older entries exist that we did NOT look at. Saying "no
    // related log entries" here would be the dishonest version.
    servePage([entry({ message: 'a' }), entry({ message: 'b' })], 'CURSOR-2')
    const panel = await mountPanel('Organisation', 'org-1')

    // The claim is about the WINDOW, and it names how many entries were examined.
    expect(panel.el.textContent).toContain(
      'Inga relaterade loggposter bland de 2 senaste loggposterna',
    )
    // The scope notice states the bound and its REASON. It does NOT also name
    // Monitoring in prose — the link below is the way there, and one panel must not
    // say the same thing twice.
    expect(panel.el.textContent).toContain('Söker bara i de 2 senaste loggposterna')
    expect(panel.el.textContent).toContain('/log har inget filter för resourceId')
    expect(viewAllLink(panel)!.getAttribute('href')).toBe('/monitoring')
  })

  it('keeps the bounded-scan notice alongside rows, since older matches may still exist', async () => {
    servePage([entry({ message: 'träff', resourceType: 'Duty', resourceId: 'd-1' })], 'CURSOR-2')
    const panel = await mountPanel('Duty', 'd-1')

    expect(rowTexts(panel)).toEqual(['träff'])
    expect(panel.el.textContent).toContain('Söker bara i de 1 senaste loggposterna')
  })

  it('drops the scope notice when the scan reached the end of the log', async () => {
    servePage([entry({ message: 'träff', resourceType: 'Duty', resourceId: 'd-1' })], null)
    const panel = await mountPanel('Duty', 'd-1')

    expect(rowTexts(panel)).toEqual(['träff'])
    // The rows ARE every related entry, so there is no caveat to make.
    expect(panel.el.textContent).not.toContain('Söker bara i de')
  })

  // -------------------------------------------------------------------------
  // REQ-API-00 / UC-MON-04 acceptance criterion 3: no new query parameter. The
  // endpoint declares ONLY `limit` and `pageToken` (PagingParams).
  // -------------------------------------------------------------------------
  it('sends only `limit` and never a resourceId/resourceType param', async () => {
    servePage([entry({ resourceType: 'Group', resourceId: 'g-1' })], 'CURSOR-2')
    await mountPanel('Group', 'g-1')

    expect(fetchMock.mock.calls[0][0]).toContain('/log?')
    // The whole param SET, not named absences: nothing else may be there at all.
    expect(allParams()).toEqual([{ limit: '50' }])
    for (const [url] of fetchMock.mock.calls) {
      expect(url as string).not.toContain('resourceId')
      expect(url as string).not.toContain('resourceType')
      expect(url as string).not.toContain('sortkey')
    }
  })

  // -------------------------------------------------------------------------
  // The bound. A `pageToken` in the response is an INVITATION to keep paging; the
  // panel must decline it — otherwise opening a detail page scans the whole log.
  // -------------------------------------------------------------------------
  it('stops after exactly ONE request even though the response offers a next page', async () => {
    servePage([entry({ message: 'sida 1' })], 'CURSOR-2')
    await mountPanel('Organisation', 'org-1')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Not even a speculative prefetch: no call carried the offered cursor.
    expect(allParams().some((params) => 'pageToken' in params)).toBe(false)
  })

  it('re-scans once, and only once, when the viewed record changes', async () => {
    servePage(
      [entry({ message: 'träff a', resourceType: 'Person', resourceId: 'p-1' })],
      'CURSOR-2',
    )
    const panel = await mountPanel('Person', 'p-1')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    servePage(
      [entry({ message: 'träff b', resourceType: 'Person', resourceId: 'p-2' })],
      'CURSOR-2',
    )
    panel.fixture.componentRef.setInput('resourceId', 'p-2')
    await settle(panel.fixture)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(rowTexts(panel)).toEqual(['träff b'])
  })

  // -------------------------------------------------------------------------
  // REQ-UX-17 / UC-MON-01: severity is a semantic token PAIRED with an icon and a
  // text label. The label assertions are what stop colour-alone from passing.
  // -------------------------------------------------------------------------
  it('renders severity as a semantic token with an icon AND a text label', async () => {
    servePage([
      entry({ severityLevel: 'Info', message: 'i', resourceType: 'Group', resourceId: 'g-1' }),
      entry({ severityLevel: 'Warning', message: 'w', resourceType: 'Group', resourceId: 'g-1' }),
      entry({ severityLevel: 'Error', message: 'e', resourceType: 'Group', resourceId: 'g-1' }),
    ])
    const panel = await mountPanel('Group', 'g-1')

    const badges = [...panel.el.querySelectorAll('.app-badge')]
    // Error first (REQ-REL-03), so the labels arrive in escalation-descending order.
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['Fel', 'Varning', 'Info'])
    expect(badges.map((b) => [...b.classList].find((c) => c.startsWith('app-badge--')))).toEqual([
      'app-badge--error',
      'app-badge--warning',
      'app-badge--info',
    ])
    // The two carriers colour cannot replace: an icon and a word, on every badge.
    expect(badges.every((b) => b.querySelector('svg') !== null)).toBe(true)
  })

  it('sorts Error first and keeps the gateway newest-first order within a level', async () => {
    // `/log` returns newest-first (the gateway sorts `_id: -1`), so the sort must be
    // STABLE: same-severity entries keep the order they arrived in.
    servePage([
      entry({ severityLevel: 'Info', message: 'info-ny', resourceType: 'Duty', resourceId: 'd-1' }),
      entry({ severityLevel: 'Error', message: 'fel-ny', resourceType: 'Duty', resourceId: 'd-1' }),
      entry({
        severityLevel: 'Info',
        message: 'info-gammal',
        resourceType: 'Duty',
        resourceId: 'd-1',
      }),
      entry({
        severityLevel: 'Error',
        message: 'fel-gammal',
        resourceType: 'Duty',
        resourceId: 'd-1',
      }),
      entry({
        severityLevel: 'Warning',
        message: 'varning',
        resourceType: 'Duty',
        resourceId: 'd-1',
      }),
    ])
    const panel = await mountPanel('Duty', 'd-1')

    expect(rowTexts(panel)).toEqual(['fel-ny', 'fel-gammal', 'varning', 'info-ny', 'info-gammal'])
  })

  // -------------------------------------------------------------------------
  // A `severityLevel` the panel's rank map does not list. Defence in depth, NOT a live
  // path: the schema puts an `enum` on the field, but a validated write is no promise
  // about a READ. Before the guard these levels made the comparator return NaN, which
  // does not throw: the sort simply had no defined result.
  // -------------------------------------------------------------------------
  describe('a severityLevel outside the rank map', () => {
    // THE CASTS ARE LOAD-BEARING: `SeverityLevel` is a CLOSED union, so a cast is the
    // only way a test can reach a state the type says cannot exist. 'Critical', 'Fatal',
    // 'Debug' is neither their alphabetical order nor their order by length, so a
    // fallback that ranked unknowns by anything DERIVED from the value would reorder them.
    const UNKNOWN_LEVELS = [
      'Critical' as SeverityLevel,
      'Fatal' as SeverityLevel,
      'Debug' as SeverityLevel,
    ]
    const [UNKNOWN_LEVEL] = UNKNOWN_LEVELS

    it('sorts an unlisted level LAST, after Info, never above Error', async () => {
      // The unknown arrives FIRST, which is where a comparator that cannot rank it
      // leaves it — so this order is what the defect actually produced on screen.
      servePage([
        entry({
          severityLevel: UNKNOWN_LEVEL,
          message: 'okänd',
          resourceType: 'Duty',
          resourceId: 'd-1',
        }),
        entry({ severityLevel: 'Info', message: 'info', resourceType: 'Duty', resourceId: 'd-1' }),
        entry({ severityLevel: 'Error', message: 'fel', resourceType: 'Duty', resourceId: 'd-1' }),
        entry({
          severityLevel: 'Warning',
          message: 'varning',
          resourceType: 'Duty',
          resourceId: 'd-1',
        }),
      ])
      const panel = await mountPanel('Duty', 'd-1')

      // The RULING: last. The requirement being protected is "Error first", so an
      // unrecognised value must not be promoted above a real error as a
      // most-severe-unknown would be.
      expect(rowTexts(panel)).toEqual(['fel', 'varning', 'info', 'okänd'])
      // It still renders in full: the raw wire value as text (utils/enumLabel.ts) in a
      // neutral badge (SEVERITY_VARIANT misses too).
      const last = [...panel.el.querySelectorAll('.app-badge')].at(-1)!
      expect(last.textContent?.trim()).toBe('Critical')
      expect([...last.classList]).toContain('app-badge--neutral')
      expect(panel.el.textContent).not.toContain('NaN')
      expect(panel.el.textContent).not.toContain('enums.severityLevel')
    })

    it('gives every unlisted level the SAME rank, so a pair of them keeps the gateway order', async () => {
      // All three tie, and `Array.prototype.sort` is stable, so they keep the
      // newest-first order `/log` returned them in.
      servePage([
        ...UNKNOWN_LEVELS.map((severityLevel, index) =>
          entry({
            severityLevel,
            message: `okänd-${index}`,
            resourceType: 'Duty',
            resourceId: 'd-1',
          }),
        ),
        entry({ severityLevel: 'Error', message: 'fel', resourceType: 'Duty', resourceId: 'd-1' }),
      ])
      const panel = await mountPanel('Duty', 'd-1')

      // Error first even though all three unknowns arrived ahead of it, then the
      // unknowns in ARRIVAL order — not sorted among themselves.
      expect(rowTexts(panel)).toEqual(['fel', 'okänd-0', 'okänd-1', 'okänd-2'])
    })
  })

  it('gives byte-identical entries their own rows and no duplicate-key warning', async () => {
    // A LogEntry has no id and no unique field combination, so two identical entries
    // are two REAL log lines — a content-derived key would collapse them.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const identical = (): LogEntry => ({
      message: 'Kunde inte mappa kurskod',
      severityLevel: 'Error',
      resourceType: 'Activity',
      resourceId: 'a-1',
      timeOfOccurance: '2026-07-01T08:15:00Z',
    })
    servePage([identical(), identical()])
    const panel = await mountPanel('Activity', 'a-1')

    expect(panel.el.querySelectorAll('.related-logs__row')).toHaveLength(2)
    // Angular's equivalent of Vue's "Duplicate keys" warning is NG0955 "duplicated keys".
    const duplicates = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((message) => /Duplicate keys|duplicated keys|NG0955/i.test(message))
    expect(duplicates).toEqual([])
  })

  // -------------------------------------------------------------------------
  // Blank treatment. `timeOfOccurance` is optional (and misspelled in the contract).
  // -------------------------------------------------------------------------
  it('renders the em dash for a missing or unreadable timestamp', async () => {
    servePage([
      entry({ message: 'utan tid', resourceType: 'Group', resourceId: 'g-1' }),
      entry({
        message: 'oläsbar tid',
        resourceType: 'Group',
        resourceId: 'g-1',
        timeOfOccurance: 'inte-ett-datum',
      }),
      entry({
        message: 'med tid',
        resourceType: 'Group',
        resourceId: 'g-1',
        timeOfOccurance: '2026-07-01T08:15:00Z',
      }),
    ])
    const panel = await mountPanel('Group', 'g-1')

    const times = [...panel.el.querySelectorAll('.related-logs__time')].map(
      (el) => el.textContent?.trim() ?? '',
    )
    expect(times[0]).toBe('—')
    expect(times[1]).toBe('—')
    expect(times[2]).not.toBe('—')
    // A locale date-time, not the raw ISO string.
    expect(times[2]).not.toContain('2026-07-01T08:15:00Z')
    expect(panel.el.textContent).not.toContain('undefined')
    expect(panel.el.textContent).not.toContain('NaN')
  })

  // -------------------------------------------------------------------------
  // Degraded read (UC-GRP-06 / useDutyReferences precedent): quiet notice, NO toast.
  // -------------------------------------------------------------------------
  it('shows a quiet notice and NO toast when /log fails, and does not claim the record has no logs', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const panel = await mountPanel('Organisation', 'org-1')

    expect(panel.el.textContent).toContain('Loggposterna kunde inte hämtas')
    // We do not KNOW whether this record has entries, so the empty state must not
    // appear — the notice replaces it.
    expect(panel.el.textContent).not.toContain('Inga relaterade loggposter')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('shows the skeleton while the scan is in flight, never the empty state', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    fetchMock.mockImplementation(async () => {
      await gate
      return logEnvelope(
        [entry({ resourceType: 'Person', resourceId: 'p-1', message: 'kom fram' })],
        null,
      )
    })

    const panel = createPanel('Person', 'p-1')
    await settle(panel.fixture)

    expect(panel.el.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(panel.el.textContent).not.toContain('Inga relaterade loggposter')

    release()
    await settle(panel.fixture)

    expect(panel.el.querySelectorAll('.app-skeleton')).toHaveLength(0)
    expect(panel.el.textContent).toContain('kom fram')
  })

  // -------------------------------------------------------------------------
  // REQ-REL-03's "view all in Monitoring" link — the escape hatch that makes the
  // bounded scan actionable instead of merely disclosed.
  // -------------------------------------------------------------------------
  it('links to the monitoring route with no ?tab=, since the log tab is the default', async () => {
    servePage([entry({ resourceType: 'Group', resourceId: 'g-1' })], null)
    const panel = await mountPanel('Group', 'g-1')

    const link = viewAllLink(panel)
    expect(link).not.toBeNull()
    // No query: `/monitoring` and `/monitoring?tab=logs` must not become two URLs
    // for one view (see MonitoringView).
    expect(link!.getAttribute('href')).toBe('/monitoring')
    expect(link!.textContent?.trim()).toBe('Visa alla loggposter i Övervakning')
  })

  it('offers the link in every state, including the two this panel cannot answer in', async () => {
    // Bounded scan with no match: the link is where the older entries are.
    servePage([entry({ message: 'annan' })], 'CURSOR-2')
    expect(viewAllLink(await mountPanel('Group', 'g-1'))).not.toBeNull()

    // Complete scan, rows present.
    servePage([entry({ resourceType: 'Group', resourceId: 'g-1' })], null)
    expect(viewAllLink(await mountPanel('Group', 'g-1'))).not.toBeNull()

    // Failed read — the state where somewhere else to look matters most.
    fetchMock.mockRejectedValue(new Error('network down'))
    const failed = await mountPanel('Group', 'g-1')
    expect(failed.el.textContent).toContain('Loggposterna kunde inte hämtas')
    expect(viewAllLink(failed)).not.toBeNull()
  })

  // REQ-UX-18: the panel contributes NO button of any kind to its host page — not a
  // primary, not even a secondary. The "view all" affordance is an <a>, which is
  // exactly why it cannot touch any page's primary count.
  it('renders no buttons at all, with rows and when empty', async () => {
    servePage([entry({ resourceType: 'Group', resourceId: 'g-1' })], 'CURSOR-2')
    const withRows = await mountPanel('Group', 'g-1')
    expect(withRows.el.querySelectorAll('button')).toHaveLength(0)
    expect(withRows.el.querySelectorAll('a')).toHaveLength(1)

    servePage([], null)
    const empty = await mountPanel('Group', 'g-1')
    expect(empty.el.querySelectorAll('button')).toHaveLength(0)
    expect(empty.el.querySelectorAll('a')).toHaveLength(1)
  })

  // -------------------------------------------------------------------------
  // data-testid (D23 / UC-INF-74 phase 4a). Unlike its sibling RelatedEntitiesPanel,
  // this panel names itself: it is identical on all five detail screens and at most ONE
  // of it is ever in the DOM, which is the property TypedDeleteDialog relies on for
  // `delete-dialog`.
  // -------------------------------------------------------------------------
  describe('data-testid (UC-INF-74 phase 4a)', () => {
    /** An entry this panel's `resourceType`/`resourceId` match really does select. */
    function matching(message: string, severityLevel: SeverityLevel = 'Info'): LogEntry {
      return entry({ message, severityLevel, resourceType: 'Duty', resourceId: 'd-1' })
    }

    it('names the panel, every entry row and the escape hatch, in document order', async () => {
      servePage([matching('fel', 'Error'), matching('info')], null)
      const panel = await mountPanel('Duty', 'd-1')

      expect(testids(panel.el)).toEqual([
        'related-logs',
        'log-row',
        'log-row',
        'related-logs-view-all',
      ])
      expect(testid(panel.el, 'related-logs').tagName).toBe('DETAILS')
      // The link, not a wrapper around it — REQ-REL-03's way to the unbounded log.
      const link = testid(panel.el, 'related-logs-view-all')
      expect(link.tagName).toBe('A')
      expect(link.getAttribute('href')).toBe('/monitoring')
    })

    it('repeats the row id bare, because a LogEntry has no identity to key on', async () => {
      servePage([matching('fel', 'Error'), matching('varning', 'Warning')], null)
      const panel = await mountPanel('Duty', 'd-1')

      // The guard rail, not a defect: `testid()` refuses an ambiguous id, so an author
      // cannot ask for "the log row" and silently receive row 0.
      expect(() => testid(panel.el, 'log-row')).toThrow(/found 2/)
      // What a test writes instead — position stated by the QUERY, in severity order.
      const rows = panel.el.querySelectorAll('[data-testid="log-row"]')
      expect(rows[0].textContent).toContain('fel')
      expect(rows[1].textContent).toContain('varning')
      // And nothing carries `keyByLoadOrder`'s load index: that is D23's forbidden
      // generated index, and it would renumber on the next scan.
      expect(testids(panel.el).filter((id) => /-\d+$/.test(id))).toEqual([])
    })

    it('keeps the panel and the escape hatch named in the states that have no rows', async () => {
      // Empty (complete scan): the panel is still addressable, so a test can assert
      // "this record has no entries" without matching a Swedish sentence.
      servePage([entry({ message: 'annan', resourceType: 'Person', resourceId: 'p-1' })], null)
      expect(testids((await mountPanel('Duty', 'd-1')).el)).toEqual([
        'related-logs',
        'related-logs-view-all',
      ])

      // Failed read — the state where the way out matters most (REQ-REL-03).
      fetchMock.mockRejectedValue(new Error('network down'))
      const failed = await mountPanel('Duty', 'd-1')
      expect(failed.el.textContent).toContain('Loggposterna kunde inte hämtas')
      expect(testids(failed.el)).toEqual(['related-logs', 'related-logs-view-all'])
    })
  })

  it('has every related-logs string in both catalogs', async () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const key of [
        'logs.related.title',
        'logs.related.empty',
        'logs.related.emptyBounded',
        'logs.related.scanScope',
        'logs.related.failed',
        'logs.related.viewAll',
      ]) {
        const label = t(key, { count: 50 })
        expect(label).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })
})

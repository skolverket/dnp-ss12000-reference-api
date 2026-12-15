import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter } from '@angular/router'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ApiError, type Activity, type ListResponse } from '@/api'
import { useToast } from '@/components/kit/useToast'
import { i18n, t } from '@/i18n'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { RelatedEntitiesPanel } from './related-entities-panel'

// The shared relation panel (UC-DUT-05 + UC-ORG-05 / REQ-REL-01) — the ONE component
// behind all four panels. This spec covers the panel's BEHAVIOUR with a stub fetcher;
// the four real WIRES (which filter each call site sends) are asserted against real
// query strings in DutyDetailView.spec / OrganisationDetailView.spec, because the filter
// is the host's contribution, not this component's.

/** The bound the panel imposes on every fetcher. Asserted as a literal on purpose. */
const LIMIT = 25

function activity(
  id: string,
  displayName: string,
  activityType?: Activity['activityType'],
): Activity {
  return { id, displayName, activityType, groups: [{ id: 'g1' }], organisation: { id: 'org-1' } }
}

function page(data: Activity[], pageToken: string | null = null): ListResponse<Activity> {
  return { data, pageToken }
}

/** The panel's only routing dependency: every row deep-links to a detail page. */
const ROUTES = [
  { path: 'activities/:id', children: [] },
  { path: '', children: [] },
]

/** The standard activity projection — the same three functions useRelationRows exports. */
const PROJECTION = {
  label: (item: Activity) => item.displayName,
  meta: (item: Activity) => (item.activityType ? `typ: ${item.activityType}` : ''),
  to: (item: Activity) => ['/activities', item.id],
}

interface Panel {
  fixture: ComponentFixture<RelatedEntitiesPanel<Activity>>
  el: HTMLElement
  /** Every `loaded` payload, in order — Vue's `wrapper.emitted('loaded')`. */
  loaded: Activity[][]
  setRecordId(recordId: string): Promise<void>
}

/** Subscribes to `loaded` BEFORE the first render, which is when the fetch starts. */
async function mountWith(inputs: Record<string, unknown>): Promise<Panel> {
  TestBed.resetTestingModule()
  TestBed.configureTestingModule({ providers: [provideRouter(ROUTES)] })
  const fixture = TestBed.createComponent<RelatedEntitiesPanel<Activity>>(RelatedEntitiesPanel)
  const loaded: Activity[][] = []
  fixture.componentInstance.loaded.subscribe((items) => loaded.push(items))
  for (const [name, value] of Object.entries({ ...PROJECTION, ...inputs })) {
    fixture.componentRef.setInput(name, value)
  }
  await settle(fixture)
  return {
    fixture,
    el: fixture.nativeElement as HTMLElement,
    loaded,
    async setRecordId(recordId) {
      fixture.componentRef.setInput('recordId', recordId)
      await settle(fixture)
    },
  }
}

function mountPanel(
  fetchRelated: (limit: number) => Promise<ListResponse<Activity>>,
  recordId = 'd1',
) {
  return mountWith({
    title: 'Aktiviteter som undervisas',
    emptyMessage: 'Inga aktiviteter undervisas av den här tjänstgöringen',
    recordId,
    fetchRelated,
  })
}

function rowTexts(panel: Panel): string[] {
  return [...panel.el.querySelectorAll('.related-entities__link')].map(
    (link) => link.textContent?.trim() ?? '',
  )
}

function hrefs(panel: Panel): (string | null)[] {
  return [...panel.el.querySelectorAll('a')].map((a) => a.getAttribute('href'))
}

/** Angular's duplicate-`track` warning (NG0955), Vue's "Duplicate keys" equivalent. */
function duplicateKeyWarnings(warn: { mock: { calls: unknown[][] } }): string[] {
  return warn.mock.calls
    .map((call) => String(call[0]))
    .filter((message) => /Duplicate keys|duplicated keys|NG0955/i.test(message))
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('RelatedEntitiesPanel (UC-DUT-05 / UC-ORG-05, REQ-REL-01)', () => {
  // -------------------------------------------------------------------------
  // Rows: the label, the quiet qualifier and the deep link (REQ-REL-01).
  // -------------------------------------------------------------------------
  it('renders one linked row per record, with its quiet qualifier', async () => {
    const panel = await mountPanel(() =>
      Promise.resolve(
        page([activity('a1', 'Matematik 7A', 'Undervisning'), activity('a2', 'Prov v42')]),
      ),
    )

    expect(rowTexts(panel)).toEqual(['Matematik 7A', 'Prov v42'])
    expect(hrefs(panel)).toEqual(['/activities/a1', '/activities/a2'])
    // The qualifier renders only where the projection produced one — an optional field
    // leaves no dangling separator behind.
    expect(
      [...panel.el.querySelectorAll('.related-entities__meta')].map((m) => m.textContent?.trim()),
    ).toEqual(['typ: Undervisning'])
  })

  it('keys rows on the record id, so byte-identical labels stay separate rows', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const panel = await mountPanel(() =>
      Promise.resolve(page([activity('a1', 'Matematik'), activity('a2', 'Matematik')])),
    )

    expect(panel.el.querySelectorAll('.related-entities__row')).toHaveLength(2)
    expect(duplicateKeyWarnings(warn)).toEqual([])
  })

  // -------------------------------------------------------------------------
  // The bound: ONE request carrying the panel's `limit`, and never a second page.
  // -------------------------------------------------------------------------
  it('calls the fetcher exactly once, handing it the bound', async () => {
    const fetchRelated = vi.fn((_limit: number) =>
      Promise.resolve(page([activity('a1', 'Matematik')])),
    )
    await mountPanel(fetchRelated)

    expect(fetchRelated).toHaveBeenCalledTimes(1)
    expect(fetchRelated).toHaveBeenCalledWith(LIMIT)
  })

  it('declines the offered next page: a pageToken buys no second request', async () => {
    // A `pageToken` in the response is an INVITATION to keep paging. The panel must
    // refuse it — otherwise opening a record pages a whole collection, and a
    // token-bearing fetch would have to send ONLY {pageToken} (correction C1).
    const fetchRelated = vi.fn((_limit: number) =>
      Promise.resolve(page([activity('a1', 'Matematik')], 'CURSOR-2')),
    )
    await mountPanel(fetchRelated)

    expect(fetchRelated).toHaveBeenCalledTimes(1)
    expect(fetchRelated).toHaveBeenCalledWith(LIMIT)
  })

  it('states the bound in the UI when more records exist, naming how many it shows', async () => {
    const panel = await mountPanel(() =>
      Promise.resolve(page([activity('a1', 'Matematik'), activity('a2', 'Prov')], 'CURSOR-2')),
    )

    // The claim is about the WINDOW, and it names the count actually rendered.
    expect(panel.el.textContent).toContain('Visar de 2 första posterna')
    expect(panel.el.textContent).toContain('panelen hämtar bara en sida')
    // It does not promise a list view to go to: those filters are component state, not
    // URL params, so such a link would show the UNFILTERED list.
    expect(panel.el.querySelectorAll('a')).toHaveLength(2)
  })

  it('drops the scope notice when the response carried no token', async () => {
    const panel = await mountPanel(() => Promise.resolve(page([activity('a1', 'Matematik')])))

    expect(rowTexts(panel)).toEqual(['Matematik'])
    // The rows ARE every related record, so there is no caveat to make.
    expect(panel.el.textContent).not.toContain('Visar de')
  })

  // -------------------------------------------------------------------------
  // Empty state. Unlike RelatedLogsPanel there is only ONE wording, because the
  // filter runs SERVER-side: no rows really does mean the record has none.
  // -------------------------------------------------------------------------
  it('shows the explicit empty state when the filtered call returns nothing', async () => {
    const panel = await mountPanel(() => Promise.resolve(page([])))

    expect(panel.el.textContent).toContain('Inga aktiviteter undervisas av den här tjänstgöringen')
    expect(panel.el.querySelectorAll('.related-entities__row')).toHaveLength(0)
  })

  // -------------------------------------------------------------------------
  // Degraded read (the UC-GRP-06 / useDutyReferences / RelatedLogsPanel precedent):
  // quiet inline notice, NO toast, and never the empty state.
  // -------------------------------------------------------------------------
  it('shows a quiet notice and NO toast when the call fails, without claiming there are none', async () => {
    const panel = await mountPanel(() =>
      Promise.reject(new ApiError(500, { code: 'X', message: 'Serverfel.' })),
    )

    expect(panel.el.textContent).toContain('Posterna kunde inte hämtas')
    // We do not KNOW whether this record has relations, so the empty state must not
    // appear — the notice replaces it.
    expect(panel.el.textContent).not.toContain('Inga aktiviteter undervisas')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('shows the skeleton while the call is in flight, never the empty state', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const panel = await mountWith({
      title: 'Aktiviteter',
      emptyMessage: 'Inga aktiviteter',
      recordId: 'd1',
      fetchRelated: async () => {
        await gate
        return page([activity('a1', 'kom fram')])
      },
    })

    expect(panel.el.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(panel.el.textContent).not.toContain('Inga aktiviteter')

    release()
    await settle(panel.fixture)

    expect(panel.el.querySelectorAll('.app-skeleton')).toHaveLength(0)
    expect(panel.el.textContent).toContain('kom fram')
  })

  // -------------------------------------------------------------------------
  // REQ-UX-18: the panel contributes NO button of any kind to its host page. This is
  // what lets four of them drop onto two pages that have each already spent their one
  // primary — and it is why the volume bound is a `limit` and not a "show more".
  // -------------------------------------------------------------------------
  it('renders no buttons at all — with rows, when empty, and when the call failed', async () => {
    const withRows = await mountPanel(() =>
      Promise.resolve(page([activity('a1', 'Matematik')], 'CURSOR-2')),
    )
    expect(withRows.el.querySelectorAll('button')).toHaveLength(0)

    const empty = await mountPanel(() => Promise.resolve(page([])))
    expect(empty.el.querySelectorAll('button')).toHaveLength(0)
    expect(empty.el.querySelectorAll('a')).toHaveLength(0)

    const failed = await mountPanel(() => Promise.reject(new Error('boom')))
    expect(failed.el.querySelectorAll('button')).toHaveLength(0)
  })

  // -------------------------------------------------------------------------
  // Following the record. The detail views re-fetch on a route-param change, and this
  // request CARRIES the record's identity — which is exactly why it needs the guard
  // RelatedLogsPanel can do without.
  // -------------------------------------------------------------------------
  it('re-fetches once when the viewed record changes', async () => {
    const fetchRelated = vi.fn((_limit: number) =>
      Promise.resolve(page([activity('a1', 'första')])),
    )
    const panel = await mountPanel(fetchRelated)
    expect(fetchRelated).toHaveBeenCalledTimes(1)

    fetchRelated.mockResolvedValue(page([activity('a2', 'andra')]))
    await panel.setRecordId('d2')

    expect(fetchRelated).toHaveBeenCalledTimes(2)
    expect(rowTexts(panel)).toEqual(['andra'])
  })

  it('discards a superseded response, so record A’s relations never land under record B', async () => {
    // The harm the guard prevents: navigating A → B while A's call is in flight. A
    // resolving LAST must not overwrite B's rows.
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let call = 0
    const fetchRelated = vi.fn(async () => {
      call += 1
      if (call === 1) {
        await firstGate
        return page([activity('a1', 'tillhör d1')])
      }
      return page([activity('a2', 'tillhör d2')])
    })

    const panel = await mountWith({
      title: 'Aktiviteter',
      emptyMessage: 'Inga aktiviteter',
      recordId: 'd1',
      fetchRelated,
    })

    // Navigate before the first response arrives; the second resolves immediately.
    await panel.setRecordId('d2')
    expect(rowTexts(panel)).toEqual(['tillhör d2'])

    // Now let the STALE response land. It must be dropped silently — not rendered,
    // and not reported as an error.
    releaseFirst()
    await settle(panel.fixture)

    expect(rowTexts(panel)).toEqual(['tillhör d2'])
    expect(panel.el.textContent).not.toContain('tillhör d1')
    expect(panel.el.textContent).not.toContain('Posterna kunde inte hämtas')
  })

  // -------------------------------------------------------------------------
  // The `loaded` hook — the seam a relation whose rows cannot name themselves uses for
  // its batch lookup (UC-ORG-05's duties panel; a Duty has no displayName).
  // -------------------------------------------------------------------------
  it('emits `loaded` with the applied rows, once per successful fetch', async () => {
    const panel = await mountPanel(() =>
      Promise.resolve(page([activity('a1', 'Matematik'), activity('a2', 'Prov')])),
    )

    expect(panel.loaded).toHaveLength(1)
    expect(panel.loaded[0].map((item) => item.id)).toEqual(['a1', 'a2'])
  })

  it('does not emit `loaded` when the call fails', async () => {
    const panel = await mountPanel(() => Promise.reject(new Error('boom')))

    expect(panel.loaded).toEqual([])
  })

  // -------------------------------------------------------------------------
  // data-testid (D23 / UC-INF-74 phase 4a). The panel's whole id surface is derived
  // from ONE word per call site, and the tests below pin the three things that word
  // has to buy: the derivation itself, the unchanged-fallback promise for the call
  // sites that have not opted in yet, and — the reason a word is needed at all —
  // that several panels on one page stay tellable apart.
  // -------------------------------------------------------------------------
  describe('data-testid (UC-INF-74 phase 4a)', () => {
    /** Two records whose ids are UUIDs, as every relation these panels list really is. */
    const FIRST_ID = '44444444-4444-4444-4444-000000000001'
    const SECOND_ID = '4444444f-4444-4444-4444-00000000000f'

    function mountNamedPanel(entity: string, rows: Activity[], recordId = 'org-1') {
      return mountWith({
        title: 'Grupper',
        emptyMessage: 'Inga grupper i den här organisationen',
        recordId,
        fetchRelated: () => Promise.resolve(page(rows)),
        testidEntity: entity,
      })
    }

    /** TWO panels in ONE document — the shape every detail screen really has. */
    @Component({
      imports: [RelatedEntitiesPanel],
      template: `
        <app-related-entities-panel
          [title]="'Panel ' + first"
          [emptyMessage]="'Inga ' + first"
          recordId="org-1"
          [fetchRelated]="fetchFirst"
          [testidEntity]="first"
          [label]="projection.label"
          [meta]="projection.meta"
          [to]="projection.to"
        />
        <app-related-entities-panel
          [title]="'Panel ' + second"
          [emptyMessage]="'Inga ' + second"
          recordId="org-1"
          [fetchRelated]="fetchSecond"
          [testidEntity]="second"
          [label]="projection.label"
          [meta]="projection.meta"
          [to]="projection.to"
        />
      `,
    })
    class TwoPanelHost {
      first = ''
      second = ''
      readonly projection = PROJECTION
      readonly fetchFirst = () =>
        Promise.resolve(page([activity(FIRST_ID, 'Matematik 1a'), activity(SECOND_ID, 'Klass 7A')]))
      readonly fetchSecond = () =>
        Promise.resolve(page([activity('66666666-6666-4666-8666-666666666666', 'Matematik HT26')]))
    }

    async function mountHost(firstEntity: string, secondEntity: string): Promise<HTMLElement> {
      TestBed.configureTestingModule({ providers: [provideRouter(ROUTES)] })
      const fixture = TestBed.createComponent(TwoPanelHost)
      fixture.componentInstance.first = firstEntity
      fixture.componentInstance.second = secondEntity
      await settle(fixture)
      return fixture.nativeElement as HTMLElement
    }

    // The unchanged-fallback promise, and the reason `testidEntity` is optional: the
    // five detail views are phase 4b, and until they opt in this component must render
    // the DOM it rendered before the attributes existed.
    it('renders no data-testid at all until testidEntity is supplied', async () => {
      const withRows = await mountPanel(() =>
        Promise.resolve(page([activity('a1', 'Matematik'), activity('a2', 'Prov')], 'CURSOR-2')),
      )
      expect(testids(withRows.el)).toEqual([])

      const empty = await mountPanel(() => Promise.resolve(page([])))
      expect(testids(empty.el)).toEqual([])

      const failed = await mountPanel(() => Promise.reject(new Error('boom')))
      expect(testids(failed.el)).toEqual([])
    })

    it('derives the panel, every row and every row link from that one word', async () => {
      const panel = await mountNamedPanel('group', [
        activity(FIRST_ID, 'Matematik 1a'),
        activity(SECOND_ID, 'Klass 7A'),
      ])

      // Document order: the disclosure, then each row followed by its own link.
      expect(testids(panel.el)).toEqual([
        'group-panel',
        `group-row-${FIRST_ID}`,
        'open-group',
        `group-row-${SECOND_ID}`,
        'open-group',
      ])
      // The id lands on the ROW and on the LINK, never on the layout in between.
      expect(testid(panel.el, 'group-panel').tagName).toBe('DETAILS')
      expect(testid(panel.el, `group-row-${FIRST_ID}`).tagName).toBe('LI')
      expect(
        [...panel.el.querySelectorAll('[data-testid="open-group"]')].map((el) => el.tagName),
      ).toEqual(['A', 'A'])
    })

    it('keys each row on the record’s own id, never on its position', async () => {
      const panel = await mountNamedPanel('group', [
        activity(SECOND_ID, 'Klass 7A'),
        activity(FIRST_ID, 'Matematik 1a'),
      ])

      // The records arrive in the OPPOSITE order to the test above, and each id follows
      // its record rather than its slot — which a `group-row-0` scheme could not do.
      expect(testids(panel.el).filter((id) => id.startsWith('group-row-'))).toEqual([
        `group-row-${SECOND_ID}`,
        `group-row-${FIRST_ID}`,
      ])
      expect(testids(panel.el).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    })

    it('keeps the panel named through the empty and the failed read, with no rows', async () => {
      const empty = await mountNamedPanel('group', [])
      expect(testids(empty.el)).toEqual(['group-panel'])

      const failed = await mountWith({
        title: 'Grupper',
        emptyMessage: 'Inga grupper',
        recordId: 'org-1',
        fetchRelated: () => Promise.reject(new ApiError(500, { code: 'X', message: 'Serverfel.' })),
        testidEntity: 'group',
      })
      // The panel is still addressable in the one state where a test most needs to say
      // "this panel is on screen and it has no rows" — see the degraded-read tests above.
      expect(testids(failed.el)).toEqual(['group-panel'])
    })

    // ⚠ THE AMBIGUITY PROPERTY ITSELF — the reason the name is a prop and not a fixed
    // string in the component. A panel id that starts resolving to two elements must
    // FAIL here rather than silently hand a test author the first one.
    it('gives each panel on one page its own container, and scopes the rows through it', async () => {
      const el = await mountHost('group', 'activity')

      // `testid()` throws unless EXACTLY ONE element carries the id, so these two calls
      // ARE the uniqueness assertion.
      const groups = testid(el, 'group-panel')
      const activities = testid(el, 'activity-panel')

      // What a test author writes: the row reached THROUGH its panel.
      expect(testid(groups, `group-row-${SECOND_ID}`).textContent).toContain('Klass 7A')
      // And the row that belongs to the other panel is not in this one.
      expect(groups.querySelector('[data-testid^="activity-row-"]')).toBeNull()
      expect(activities.querySelector('[data-testid^="group-row-"]')).toBeNull()

      // The row links are bare and repeated INSIDE a panel, exactly like DataTable's
      // `select-<entity>`: position is a property of the query, so the test states it.
      expect(groups.querySelectorAll('[data-testid="open-group"]')).toHaveLength(2)
      expect(activities.querySelectorAll('[data-testid="open-activity"]')).toHaveLength(1)
    })

    it('reports two panels that claim the same word instead of papering over them', async () => {
      // The one way this scheme can go wrong: a call site reusing a word another panel
      // on the same screen already took. The failure has to be LOUD, because every
      // selector written against `group-panel` would otherwise depend on document order.
      const el = await mountHost('group', 'group')

      expect(() => testid(el, 'group-panel')).toThrow(/found 2/)
      expect(el.querySelectorAll('[data-testid="group-panel"]')).toHaveLength(2)
    })
  })

  it('has every relations string in both catalogs', async () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const key of [
        'relations.scope',
        'relations.failed',
        'relations.dutyActivities.title',
        'relations.dutyActivities.empty',
        'relations.organisationGroups.title',
        'relations.organisationGroups.empty',
        'relations.organisationDuties.title',
        'relations.organisationDuties.empty',
        'relations.organisationActivities.title',
        'relations.organisationActivities.empty',
      ]) {
        const label = t(key, { count: LIMIT })
        expect(label).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })
})

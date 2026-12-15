import { Component } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, Router, type Routes } from '@angular/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogEntry } from '@/api'
import { useToast } from '@/components/kit/useToast'
import { ERROR_POLL_INTERVAL_MS, ERROR_POLL_LIMIT } from '@/composables'
import { i18n, t } from '@/i18n'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { ErrorInboxBadge } from './error-inbox-badge'

// This spec mocks `fetch`, NOT `log.list`: `/log`'s wire key is a contract quirk (the array
// property is `logs`, not `data`), and mocking the client would mock away the exact
// `body.logs` binding the poll depends on. It also means every paging assertion below
// inspects the REAL query string, which is what UC-MON-05's "no new query parameter" is about.
const fetchMock = vi.fn()

/** A gateway 200 whose body is the `/log` envelope, verbatim. */
function logEnvelope(logs: LogEntry[], pageToken: string | null): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ logs, pageToken })),
  } as unknown as Response
}

/** Serve one `/log` page to every poll. `pageToken` non-null means older pages exist. */
function servePage(logs: LogEntry[], pageToken: string | null = null) {
  fetchMock.mockImplementation(() => Promise.resolve(logEnvelope(logs, pageToken)))
}

/** A minimal LogEntry: no resource and no timestamp, which must still appear in the inbox. */
function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return { message: 'Provisionering klar', severityLevel: 'Info', ...overrides }
}

function errorEntry(overrides: Partial<LogEntry> = {}): LogEntry {
  return entry({ severityLevel: 'Error', message: 'Kunde inte mappa kurskod', ...overrides })
}

@Component({ template: '' })
class Stub {}

/** The badge's routing dependencies: the five detail routes it deep-links to, and Monitoring. */
const routes: Routes = [
  { path: 'monitoring', component: Stub },
  { path: 'organisations/:id', component: Stub },
  { path: 'persons/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  { path: 'duties/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
]

/** Every badge mounted in a test, so the singleton is released before the next one. */
const mounted: ComponentFixture<ErrorInboxBadge>[] = []
let configured = false

/**
 * `instance` is REQUIRED (D23 / UC-INF-74): the shell renders the sidebar twice. Mounted
 * standalone there is only one, and this file asserts the `sidebar-*` form throughout; the
 * DUPLICATION itself is pinned in app-shell.spec.ts.
 */
const INSTANCE = 'sidebar'

/** Mount a badge on a router at /monitoring. Several badges may be mounted in one test. */
async function mountBadge() {
  if (!configured) {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] })
    configured = true
    await TestBed.inject(Router).navigateByUrl('/monitoring')
  }
  const fixture = TestBed.createComponent(ErrorInboxBadge)
  fixture.componentRef.setInput('instance', INSTANCE)
  mounted.push(fixture)
  await settle(fixture)
  await settle(fixture)
  return fixture
}

/** Release every mounted badge: the last one drops the singleton's observer count to zero. */
function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.destroy()
}

/** Render every mounted badge after time moved (Vue re-rendered reactively on its own). */
async function settleAll() {
  for (const fixture of mounted) await settle(fixture)
}

/** The drawer renders in place, inside the fixture, which TestBed attaches to <body>. */
const body = () => document.body

function trigger(fixture: ComponentFixture<ErrorInboxBadge>) {
  return (fixture.nativeElement as HTMLElement).querySelector('.error-inbox__trigger')
}

function countOf(fixture: ComponentFixture<ErrorInboxBadge>) {
  return trigger(fixture)?.querySelector('.error-inbox__count')?.textContent?.trim()
}

/**
 * Open the inbox the way the user does — through the badge. The drawer is in a @defer block,
 * so the first open loads it before anything renders; the extra settles let that resolve.
 */
async function openInbox(fixture: ComponentFixture<ErrorInboxBadge>) {
  ;(trigger(fixture) as HTMLElement).click()
  // The first load in a file is a real chunk import, which no fake-timer advance completes.
  await vi.waitFor(() => {
    fixture.detectChanges()
    expect(body().querySelector('dialog[open]')).not.toBeNull()
  })
  await settle(fixture)
}

/** Close the inbox the way the user does — through the drawer's own close control. */
async function closeInbox() {
  const close = [...body().querySelectorAll('button')].find(
    (candidate) => candidate.getAttribute('aria-label') === 'Stäng',
  )
  if (!close) throw new Error('The drawer close button is not rendered')
  close.click()
  await settleAll()
}

function inboxRowTexts(): string[] {
  return [...body().querySelectorAll('.error-inbox__message')].map(
    (message) => message.textContent?.trim() ?? '',
  )
}

/** Every query param of every fetch in the run, flattened. */
function allParams(): Record<string, string>[] {
  return fetchMock.mock.calls.map(([url]) =>
    Object.fromEntries(new URLSearchParams((url as string).split('?')[1] ?? '')),
  )
}

/** Advance exactly one poll interval and let the request settle. */
async function tick(intervals = 1) {
  await vi.advanceTimersByTimeAsync(ERROR_POLL_INTERVAL_MS * intervals)
  await settleAll()
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
}

function fireVisibilityChange() {
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  configured = false
  fetchMock.mockReset()
  servePage([])
  vi.stubGlobal('fetch', fetchMock)
  setHidden(false)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  unmountAll()
  document.body.innerHTML = ''
  Reflect.deleteProperty(document, 'hidden')
})

describe('UC-MON-05 — error inbox badge', () => {
  // The count, and its absence. An empty badge is noise (REQ-UX-06), so zero renders no
  // badge at all — not a badge showing "0".
  it('shows the unseen Error count as text with an accessible name that says what it means', async () => {
    servePage([
      errorEntry({ message: 'fel a' }),
      entry({ message: 'info' }),
      errorEntry({ message: 'fel b' }),
      errorEntry({ message: 'fel c' }),
    ])
    const fixture = await mountBadge()

    const badge = trigger(fixture)!
    expect(badge).not.toBeNull()
    // The count is a WORD-accompanied number, never a bare coloured dot (REQ-UX-17).
    expect(countOf(fixture)).toBe('3')
    expect(badge.textContent).toContain('nya fel')
    // The accessible name states what the 3 counts, and contains the visible text.
    expect(badge.getAttribute('aria-label')).toBe('3 nya fel i provisioneringsloggen')
    expect(badge.getAttribute('aria-label')).toContain(countOf(fixture))
    // The badge itself is an icon + number + word; the icon is decorative only.
    expect(badge.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('renders no badge at all when there are no unseen Errors', async () => {
    servePage([entry({ message: 'info' }), entry({ severityLevel: 'Warning', message: 'varning' })])
    const fixture = await mountBadge()

    expect(trigger(fixture)).toBeNull()
    // And it takes no space in the sidebar's flex column either, while staying mounted
    // so the poll it owns keeps running.
    const el = fixture.nativeElement as HTMLElement
    expect(el.querySelector('.error-inbox')?.classList).toContain('error-inbox--quiet')
    expect(el.textContent).not.toContain('0')
  })

  it('never counts Warning or Info entries, at any position in the page', async () => {
    servePage([
      entry({ severityLevel: 'Warning', message: 'w1' }),
      entry({ severityLevel: 'Info', message: 'i1' }),
      errorEntry({ message: 'det enda felet' }),
      entry({ severityLevel: 'Warning', message: 'w2' }),
      entry({ severityLevel: 'Info', message: 'i2' }),
    ])
    const fixture = await mountBadge()

    expect(countOf(fixture)).toBe('1')
    await openInbox(fixture)
    expect(inboxRowTexts()).toEqual(['det enda felet'])
    // Only the Error severity label can appear — there is no Warning/Info row to label.
    expect([...body().querySelectorAll('.app-badge')].map((b) => b.textContent?.trim())).toEqual([
      'Fel',
    ])
  })

  // REQ-API-00 / UC-MON-05: `/log` declares ONLY `limit` and `pageToken`.
  it('sends only `limit` on every poll and never a severityLevel param', async () => {
    servePage([errorEntry()], 'CURSOR-2')
    await mountBadge()
    await tick(3)

    expect(fetchMock.mock.calls.length).toBeGreaterThan(1)
    expect(fetchMock.mock.calls[0][0]).toContain('/log?')
    // The whole param SET of every call, not named absences: nothing else may be there.
    for (const params of allParams()) {
      expect(params).toEqual({ limit: String(ERROR_POLL_LIMIT) })
    }
    // The literal the spec forbids, checked across the entire run.
    for (const [url] of fetchMock.mock.calls) {
      expect(url as string).not.toContain('severityLevel')
      expect(url as string).not.toContain('severity')
      expect(url as string).not.toContain('sortkey')
    }
  })

  it('polls once on start and then once per interval, always one bounded page', async () => {
    // A `pageToken` in the response is an INVITATION to keep paging; the poll must decline it.
    servePage([errorEntry()], 'CURSOR-2')
    await mountBadge()

    // The timer is the REFRESH; the first read is immediate.
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await tick()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await tick()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Nothing fires between ticks.
    await vi.advanceTimersByTimeAsync(ERROR_POLL_INTERVAL_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Every call was the bounded first page, and no call carried the offered cursor.
    expect(allParams().every((params) => params['limit'] === String(ERROR_POLL_LIMIT))).toBe(true)
    expect(allParams().some((params) => 'pageToken' in params)).toBe(false)
  })

  it('discloses the bounded window inside the inbox, and drops the notice at the end of the log', async () => {
    servePage([errorEntry()], 'CURSOR-2')
    const bounded = await mountBadge()
    await openInbox(bounded)
    expect(document.body.textContent).toContain(
      `Bevakar bara de ${ERROR_POLL_LIMIT} senaste loggposterna`,
    )
    expect(document.body.textContent).toContain('/log har inget filter för allvarlighetsgrad')

    // pageToken null → the poll reached the end of the log, so there is no caveat.
    unmountAll()
    document.body.innerHTML = ''
    servePage([errorEntry()], null)
    const complete = await mountBadge()
    await openInbox(complete)
    expect(document.body.textContent).not.toContain('Bevakar bara de')
  })

  // A failed poll never toasts at all: this read repeats on a timer.
  it('holds the last known count on a failed poll, toasts nothing, and recovers on a later tick', async () => {
    servePage([errorEntry({ message: 'fel a' }), errorEntry({ message: 'fel b' })])
    const fixture = await mountBadge()
    expect(countOf(fixture)).toBe('2')

    fetchMock.mockRejectedValue(new Error('network down'))
    await tick(3)

    // Three consecutive failures.
    expect(fetchMock).toHaveBeenCalledTimes(4)
    // The count does not blink to zero: one bad poll is not evidence the errors went.
    expect(countOf(fixture)).toBe('2')
    // Not one toast, let alone three.
    expect(useToast().toasts()).toHaveLength(0)
    // The inbox says why the count may be stale, quietly and inline (REQ-UX-06).
    await openInbox(fixture)
    expect(document.body.textContent).toContain('Loggposterna kunde inte hämtas')
    await closeInbox()

    // Polling never stopped, so a later tick recovers on its own.
    servePage([
      errorEntry({ message: 'fel a' }),
      errorEntry({ message: 'fel b' }),
      errorEntry({ message: 'fel c' }),
    ])
    await tick()
    expect(countOf(fixture)).toBe('1')
    expect(useToast().toasts()).toHaveLength(0)
  })

  // DECISION (b): a hidden tab issues NO request, and the skip is remembered.
  it('issues no request while the tab is hidden, and catches up once it is visible again', async () => {
    servePage([errorEntry({ message: 'fel a' })])
    const fixture = await mountBadge()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    setHidden(true)
    fireVisibilityChange()
    await tick(3)
    // Three intervals passed in a background tab and cost the gateway nothing.
    expect(fetchMock).toHaveBeenCalledTimes(1)

    servePage([errorEntry({ message: 'fel a' }), errorEntry({ message: 'fel b' })])
    setHidden(false)
    fireVisibilityChange()
    await settleAll()

    // Exactly ONE catch-up read for the ticks that were skipped, not one per tick.
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(countOf(fixture)).toBe('2')

    // Returning to a tab whose window is already fresh buys nothing.
    fireVisibilityChange()
    fireVisibilityChange()
    await settleAll()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  // The inbox lists what the poll already holds — opening it is free.
  it('lists the held entries with no extra request, deep-linking only where both resource halves exist', async () => {
    servePage([
      errorEntry({ message: 'aktivitetsfel', resourceType: 'Activity', resourceId: 'a-1' }),
      errorEntry({ message: 'personfel', resourceType: 'Person', resourceId: 'p-1' }),
      // Both halves absent — the MINIMAL valid entry. It must still be listed.
      errorEntry({ message: 'ingen resurs' }),
      // Half an address: an id with no type cannot be addressed, so it renders as text.
      errorEntry({ message: 'bara id', resourceId: 'x-1' }),
    ])
    const fixture = await mountBadge()
    const callsBefore = fetchMock.mock.calls.length

    await openInbox(fixture)

    expect(fetchMock.mock.calls.length).toBe(callsBefore)
    expect(inboxRowTexts()).toEqual(['aktivitetsfel', 'personfel', 'ingen resurs', 'bara id'])

    // Two addressable entries → two record links, each at its own detail route.
    const records = [...body().querySelectorAll('.error-inbox__record')]
    expect(records.map((link) => link.getAttribute('href'))).toEqual([
      '/activities/a-1',
      '/persons/p-1',
    ])
    // The localised EndPointsEnum label plus the id — not a bare UUID.
    expect(records[0].textContent?.trim()).toBe('Aktivitet a-1')
    expect(records[1].textContent?.trim()).toBe('Person p-1')

    // The two unaddressable entries link NOWHERE, and say so without "undefined".
    const plain = [...body().querySelectorAll('.error-inbox__record-text')]
    expect(plain.map((cell) => cell.textContent?.trim())).toEqual(['—', 'x-1'])
    expect(document.body.textContent).not.toContain('undefined')

    // The acceptance criterion's second deep link: Monitoring, with NO ?tab=.
    const viewAll = body().querySelector('.error-inbox__view-all')!
    expect(viewAll.getAttribute('href')).toBe('/monitoring')
    expect(viewAll.textContent?.trim()).toBe('Visa alla loggposter i Övervakning')
  })

  // UC-INF-58 — an unlisted `resourceType` must not take out the whole inbox.
  it('lists an entry whose resourceType is unroutable as text, still linking the listed one (UC-INF-58)', async () => {
    const UNROUTABLE = 'Subscription'
    servePage([
      errorEntry({ message: 'okänd typ', resourceType: UNROUTABLE, resourceId: 'sub-1' }),
      errorEntry({ message: 'känd typ', resourceType: 'Group', resourceId: 'g-1' }),
    ])
    const fixture = await mountBadge()
    // Opening is itself the crash assertion.
    await openInbox(fixture)

    // BOTH entries are listed, and the count the badge showed still matches the panel.
    expect(inboxRowTexts()).toEqual(['okänd typ', 'känd typ'])
    expect(countOf(fixture)).toBe('2')

    // The unroutable resource renders as TEXT: the raw wire type beside its id.
    const plain = [...body().querySelectorAll('.error-inbox__record-text')]
    expect(plain.map((cell) => cell.textContent?.trim())).toEqual(['Subscription sub-1'])

    // THE PRECONDITION: the listed type in the same window still deep-links.
    const records = [...body().querySelectorAll('.error-inbox__record')]
    expect(records.map((link) => link.getAttribute('href'))).toEqual(['/groups/g-1'])
    expect(records[0].textContent?.trim()).toBe('Grupp g-1')

    expect(document.body.textContent).not.toContain('undefined')
    expect(document.body.innerHTML).not.toContain('enums.resourceType')
  })

  it('renders the em dash for a missing or unreadable timestamp', async () => {
    servePage([
      errorEntry({ message: 'utan tid' }),
      errorEntry({ message: 'oläsbar tid', timeOfOccurance: 'inte-ett-datum' }),
      errorEntry({ message: 'med tid', timeOfOccurance: '2026-07-01T08:15:00Z' }),
    ])
    const fixture = await mountBadge()
    await openInbox(fixture)

    const times = [...body().querySelectorAll('.error-inbox__time')].map((cell) =>
      cell.textContent?.trim(),
    )
    expect(times[0]).toBe('—')
    expect(times[1]).toBe('—')
    expect(times[2]).not.toBe('—')
    expect(times[2]).not.toContain('2026-07-01T08:15:00Z')
    expect(document.body.textContent).not.toContain('NaN')
  })

  it('gives byte-identical entries their own rows, so two real log lines count as two', async () => {
    // A LogEntry has no id and no unique field combination, so identical entries are two
    // REAL log lines — a bare content fingerprint would collapse them and undercount.
    // (Angular reports a duplicate @for track key as console.warn NG0955, as Vue did.)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const identical = (): LogEntry =>
      errorEntry({
        resourceType: 'Group',
        resourceId: 'g-1',
        timeOfOccurance: '2026-07-01T08:15:00Z',
      })
    servePage([identical(), identical()])
    const fixture = await mountBadge()

    expect(countOf(fixture)).toBe('2')
    await openInbox(fixture)
    expect(body().querySelectorAll('.error-inbox__row')).toHaveLength(2)
    const duplicates = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((message) => /Duplicate keys|NG0955/.test(message))
    expect(duplicates).toEqual([])
  })

  // DECISION: entries become "seen" when the inbox CLOSES.
  it('marks the listed entries seen on close, and counts only what arrives afterwards', async () => {
    const first = errorEntry({ message: 'fel a' })
    const second = errorEntry({ message: 'fel b' })
    servePage([first, second])
    const fixture = await mountBadge()
    expect(countOf(fixture)).toBe('2')

    // Opening does NOT mark: the panel's own list is the unseen rows.
    await openInbox(fixture)
    expect(inboxRowTexts()).toEqual(['fel a', 'fel b'])
    expect(trigger(fixture)).not.toBeNull()

    await closeInbox()
    // Closing is the act that says "read": the badge is gone entirely, not showing 0.
    expect(trigger(fixture)).toBeNull()

    // A later poll re-serving the SAME entries must not resurrect them...
    await tick()
    expect(trigger(fixture)).toBeNull()

    // ...but a genuinely new entry counts, and only that one.
    servePage([errorEntry({ message: 'fel c' }), first, second])
    await tick()
    expect(countOf(fixture)).toBe('1')
    await openInbox(fixture)
    expect(inboxRowTexts()).toEqual(['fel c'])
  })

  it('closes and marks seen when a deep link is followed out of the inbox', async () => {
    // The badge lives in the shell, so a drawer left open would sit on top of the record
    // the user just opened — and following the link IS having read the entry.
    servePage([errorEntry({ message: 'fel a', resourceType: 'Group', resourceId: 'g-1' })])
    const fixture = await mountBadge()
    await openInbox(fixture)
    ;(body().querySelector('.error-inbox__record') as HTMLElement).click()
    await settleAll()

    expect(trigger(fixture)).toBeNull()
    // Still gone after a poll that re-serves the same entry.
    await tick()
    expect(trigger(fixture)).toBeNull()
  })

  it('forgets nothing while the badge is merely re-rendered, and never marks an unopened inbox seen', async () => {
    servePage([errorEntry({ message: 'fel a' })])
    const fixture = await mountBadge()
    // Several polls with the inbox never opened: the entry stays unseen throughout.
    await tick(3)
    expect(countOf(fixture)).toBe('1')
  })

  // DECISION (a): "seen" is PER SESSION and is not persisted.
  it('re-counts the whole window as new after a reload, since "seen" is per session', async () => {
    servePage([errorEntry({ message: 'fel a' }), errorEntry({ message: 'fel b' })])
    const fixture = await mountBadge()
    await openInbox(fixture)
    await closeInbox()
    expect(trigger(fixture)).toBeNull()

    // The teardown that drops the last observer is exactly what a reload does to this state.
    unmountAll()
    document.body.innerHTML = ''

    const reloaded = await mountBadge()
    // Both entries are announced again: the accepted cost, bounded by the page.
    expect(countOf(reloaded)).toBe('2')
  })

  // DECISION (c): the poll is a reference-counted singleton, inert until started.
  it('runs exactly one timer and one poll for two badges, and tears down only on the last unmount', async () => {
    servePage([errorEntry({ message: 'fel a' })])
    const first = await mountBadge()
    const second = await mountBadge()

    // ONE interval, not two — the count is over ALL pending fake timers.
    expect(vi.getTimerCount()).toBe(1)
    // ONE request, not two: the second badge shares the window already held.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Both badges nonetheless show the count.
    expect(countOf(first)).toBe('1')
    expect(countOf(second)).toBe('1')

    await tick()
    // One tick, one request — still not doubled.
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // The first unmount must NOT stop the poll: the other badge is still watching.
    mounted.pop()?.destroy()
    expect(vi.getTimerCount()).toBe(1)
    await tick()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // The last one does.
    mounted.pop()?.destroy()
    expect(vi.getTimerCount()).toBe(0)
    await tick()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('starts no timer and issues no request until a badge mounts', async () => {
    // Importing the composable must have no side effect.
    const { useErrorInbox } = await import('@/composables')
    const inbox = useErrorInbox()

    expect(vi.getTimerCount()).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(inbox.unseenCount()).toBe(0)
  })

  // REQ-UX-18: a badge is not a button in the primary sense.
  it('adds no primary button, with a count and with the inbox open', async () => {
    servePage([errorEntry({ message: 'fel a', resourceType: 'Duty', resourceId: 'd-1' })])
    const fixture = await mountBadge()

    // The trigger is quiet chrome, not the kit's filled button.
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.app-button')).toHaveLength(0)
    expect(trigger(fixture)?.classList).not.toContain('app-button--primary')

    await openInbox(fixture)
    // The open inbox contributes links and the drawer's own ghost close control only.
    expect(body().querySelectorAll('.app-button--primary')).toHaveLength(0)
    expect(body().querySelectorAll('.app-button')).toHaveLength(0)
  })

  /**
   * D23 / UC-INF-74 — the inbox ids, all of them `{instance}-…`. Re-expressed: Vue's drawer
   * was teleported to <body>, out of the badge's subtree; here it is a native modal <dialog>
   * rendered in place (the top layer does what the teleport did), so what is pinned instead
   * is that no drawer id exists while closed and that the open drawer IS that <dialog>.
   */
  it('names the trigger, the drawer and every inbox control (D23)', async () => {
    servePage([
      errorEntry({ message: 'aktivitetsfel', resourceType: 'Activity', resourceId: 'a-1' }),
      errorEntry({ message: 'ingen resurs' }),
    ])
    const fixture = await mountBadge()

    expect(testid(fixture.nativeElement, 'sidebar-error-inbox-trigger').tagName).toBe('BUTTON')
    // Closed: nothing is rendered, so no drawer id exists yet.
    expect(body().querySelectorAll('[data-testid="sidebar-error-inbox-drawer"]')).toHaveLength(0)

    await openInbox(fixture)

    const drawer = testid<HTMLDialogElement>(body(), 'sidebar-error-inbox-drawer')
    expect(drawer.tagName).toBe('DIALOG')
    expect(drawer.open).toBe(true)
    expect(drawer.classList).toContain('app-drawer__content')
    // Derived by AppDrawer from the name above — the opt-in input's whole contract.
    expect(testid(body(), 'sidebar-error-inbox-drawer-close').getAttribute('aria-label')).toBe(
      'Stäng',
    )

    // The rows repeat PER ENTRY inside one inbox, so they are counted and indexed.
    const rows = body().querySelectorAll<HTMLElement>('[data-testid="sidebar-error-inbox-row"]')
    expect(rows).toHaveLength(2)

    // One id over two mutually exclusive branches, singular within its row either way.
    const linked = testid(rows[0], 'sidebar-error-inbox-record')
    expect(linked.getAttribute('href')).toBe('/activities/a-1')
    const unlinked = testid(rows[1], 'sidebar-error-inbox-record')
    expect(unlinked.getAttribute('href')).toBeNull()
    expect(unlinked.textContent?.trim()).toBe('—')

    expect(testid(body(), 'sidebar-error-inbox-view-all').getAttribute('href')).toBe('/monitoring')

    // The close button really closes, so the id names a working control.
    testid(body(), 'sidebar-error-inbox-drawer-close').click()
    await settleAll()
    expect(body().querySelectorAll('[data-testid="sidebar-error-inbox-drawer"]')).toHaveLength(0)
  })

  /** The two notices and the empty state are separate ids: they can appear together. */
  it('names the empty state and both degraded-read notices distinctly (D23)', async () => {
    // A truncated window (pageToken non-null) so the scan-scope notice renders.
    servePage([errorEntry({ message: 'fel' })], 'more')
    const fixture = await mountBadge()
    await openInbox(fixture)

    expect(testid(body(), 'sidebar-error-inbox-scan-scope').textContent).toContain(
      String(ERROR_POLL_LIMIT),
    )
    // Rows present, so the empty state must NOT be.
    expect(body().querySelectorAll('[data-testid="sidebar-error-inbox-empty"]')).toHaveLength(0)
    expect(body().querySelectorAll('[data-testid="sidebar-error-inbox-row"]')).toHaveLength(1)
  })

  it('has every inbox string in both catalogs', async () => {
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const key of [
        'logs.inbox.badge',
        'logs.inbox.badgeLabel',
        'logs.inbox.title',
        'logs.inbox.empty',
        'logs.inbox.scanScope',
        'logs.inbox.failed',
        'logs.inbox.viewAll',
      ]) {
        const label = t(key, { count: ERROR_POLL_LIMIT })
        expect(label).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })
})

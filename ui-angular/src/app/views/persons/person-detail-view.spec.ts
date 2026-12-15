import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, log, persons } from '@/api'
import type {
  Activity,
  Duty,
  EmailType,
  Group,
  ListResponse,
  LogEntry,
  Organisation,
  Person,
} from '@/api'
import { useToast } from '@/components/kit'
import { dynamicBreadcrumbLabel } from '@/composables'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { PersonDetailView } from './person-detail-view'
import { userActions } from '../../../testing/helpers'

// `persons` and `log` are spied per method (05 §3: `vi.mock('@/api')` is ignored), so no
// real HTTP is issued for them. `presentError`/`performWrite` stay real (they push toasts).
// `log.list` backs the UC-MON-04 Related-logs panel (REQ-REL-03).
//
// `duties`, `groups`, `activities` and `organisations` are deliberately NOT spied:
// UC-PER-09's three panels are DEFINED by what they put on the wire — one declared filter
// for the duties panel, and NOTHING but the bound for the two client-side scans (correction
// C4 / decision D2). So this spec keeps the real clients and stubs `fetch`, which is the
// only way to assert the actual query strings (correction C3).
let getMock: MockInstance<typeof persons.get>
let updateMock: MockInstance<typeof persons.update>
let removeMock: MockInstance<typeof persons.remove>
let logListMock: MockInstance<typeof log.list>

/** One `/log` page, as the client exposes it (`{data, pageToken}`). */
function logPage(logs: LogEntry[], pageToken: string | null = null): ListResponse<LogEntry> {
  return { data: logs, pageToken }
}

// --- UC-PER-09: the three relation panels, served over a stubbed `fetch`. ---
const fetchMock = vi.fn()

/** What one endpoint answers: a page, or a failed read. */
type Served<T> = { data: T[]; pageToken?: string | null } | 'fail'

let served: {
  /** ONE page of /groups — the memberships scan, shared by two panels. */
  groups: Served<Group>
  duties: Served<Duty>
  /** ONE page of /activities — scanned only when the person turned out to have groups. */
  activities: Served<Activity>
  /** The duties panel's ONE batch lookup (REQ-REL-02) — a Duty has no displayName. */
  organisations: Served<Organisation>
}

/** Every endpoint answers an empty page unless a test overrides it. */
function serveRelations(overrides: Partial<typeof served> = {}) {
  served = {
    groups: { data: [] },
    duties: { data: [] },
    activities: { data: [] },
    organisations: { data: [] },
    ...overrides,
  }
}

function group(
  id: string,
  displayName: string,
  memberIds: string[] = [],
  groupType: Group['groupType'] = 'Klass',
): Group {
  return {
    id,
    displayName,
    groupType,
    organisation: { id: 'org-1' },
    // Left ABSENT (not []) for a group with no members: `groupMemberships` is optional.
    groupMemberships: memberIds.length
      ? memberIds.map((personId) => ({ person: { id: personId } }))
      : undefined,
  }
}

function activity(id: string, displayName: string, groupIds: string[]): Activity {
  return {
    id,
    displayName,
    groups: groupIds.map((groupId) => ({ id: groupId })),
    organisation: { id: 'org-1' },
  }
}

function duty(id: string, dutyAt: string, dutyRole: Duty['dutyRole'] = 'Lärare'): Duty {
  return { id, person: { id: 'p1' }, dutyAt: { id: dutyAt }, dutyRole }
}

function organisation(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}

/** Route a request to its fixture. Anything unexpected fails loudly, not silently. */
function relationFetch(url: string): Promise<Response> {
  const entry = url.includes('/organisations')
    ? served.organisations
    : url.includes('/groups')
      ? served.groups
      : url.includes('/duties')
        ? served.duties
        : url.includes('/activities')
          ? served.activities
          : undefined
  if (!entry) return Promise.reject(new Error(`unexpected fetch: ${url}`))
  if (entry === 'fail') return Promise.reject(new Error('network down'))
  return Promise.resolve({
    ok: true,
    status: 200,
    text: () =>
      Promise.resolve(JSON.stringify({ data: entry.data, pageToken: entry.pageToken ?? null })),
  } as unknown as Response)
}

/** Every URL fetched in this run — the surface REQ-API-00 is asserted against. */
function fetchUrls(): string[] {
  return fetchMock.mock.calls.map(([url]) => url as string)
}

/** The query params of the one call to `path`, as a set (fails if it was not made once). */
function paramsFor(path: string): Record<string, string> {
  const matches = fetchUrls().filter((url) => url.includes(`${path}?`))
  expect(matches).toHaveLength(1)
  return Object.fromEntries(new URLSearchParams(matches[0].split('?')[1] ?? ''))
}

// Native <dialog> renders IN PLACE (05 §3); document.body is what Vue's teleport reached.
const body = document.body

/** `el.textContent`, trimmed like VTU's `text()`. */
const text = (el: Element) => (el.textContent ?? '').trim()

// VTU's `wrapper` never contained the teleported dialogs; here they render inside the view.
// These helpers read the PAGE without its open dialogs, which is what `wrapper` saw.
function pageClone(root: Element): Element {
  const clone = root.cloneNode(true) as Element
  for (const dialog of clone.querySelectorAll('dialog')) dialog.remove()
  return clone
}
const pageText = (root: Element) => pageClone(root).textContent ?? ''
const pageHtml = (root: Element) => pageClone(root).innerHTML
function pageAll<E extends Element = HTMLElement>(root: ParentNode, selector: string): E[] {
  return [...root.querySelectorAll<E>(selector)].filter((el) => !el.closest('dialog'))
}

const FULL_CIVIC = '197508121234'

function person(overrides: Partial<Person> & { id: string }): Person {
  return {
    givenName: 'Anna',
    familyName: 'Andersson',
    eduPersonPrincipalNames: ['anna@skola.se'],
    civicNo: { value: FULL_CIVIC },
    ...overrides,
  }
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'persons', component: Stub },
  { path: 'persons/:id', component: PersonDetailView },
  { path: 'persons/:id/edit', component: Stub },
  { path: 'organisations/:id', component: Stub },
  // UC-MON-04 / REQ-REL-03: the Related-logs panel's "view all in Monitoring" link target.
  { path: 'monitoring', component: Stub },
  // UC-PER-09: where the three relation panels' rows deep-link.
  { path: 'duties/:id', component: Stub },
  { path: 'groups/:id', component: Stub },
  { path: 'activities/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

/**
 * VTU `flushPromises()`. Settled twice: a render here STARTS new reads (the panels after
 * the record, the duties name lookup after the panel's `loaded`), and an Angular render
 * happens inside `whenStable`, not as a microtask (06 trap 3).
 */
async function flushPromises() {
  await settle(harness.fixture)
  await settle(harness.fixture)
}

async function mountAt(id: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/persons/${id}`)
  router = TestBed.inject(Router)
  await flushPromises()
  return { root: harness.fixture.nativeElement as HTMLElement }
}

/** `router.push` of a free navigation (no guard on this route). */
async function goTo(url: string) {
  await router.navigateByUrl(url)
  await flushPromises()
}

/** VTU `trigger('click')`. */
const { click, setValue } = userActions(() => harness.fixture)

/** The page's "Visa" (reveal) button. */
const revealButton = (root: Element) =>
  pageAll<HTMLButtonElement>(root, 'button').find((b) => text(b).includes('Visa'))

/** Assert the full civicNo appears nowhere in any console call args (REQ-UX-09). */
function assertCivicNeverLogged(spy: MockInstance<(...args: unknown[]) => void>) {
  for (const call of spy.mock.calls) {
    for (const arg of call) {
      expect(String(arg)).not.toContain(FULL_CIVIC)
    }
  }
}

let infoSpy: MockInstance<(...args: unknown[]) => void>
let logSpy: MockInstance<(...args: unknown[]) => void>
let errorSpy: MockInstance<(...args: unknown[]) => void>
let warnSpy: MockInstance<(...args: unknown[]) => void>

beforeEach(() => {
  getMock = vi.spyOn(persons, 'get')
  updateMock = vi.spyOn(persons, 'update')
  removeMock = vi.spyOn(persons, 'remove')
  // Default: the Related-logs panel finds an empty log and says so.
  logListMock = vi.spyOn(log, 'list').mockResolvedValue(logPage([]))
  // Default: UC-PER-09's three panels each find nothing. Stubbed for EVERY test, so no test
  // in this file can reach the network.
  fetchMock.mockReset()
  serveRelations()
  fetchMock.mockImplementation((url: string) => relationFetch(url))
  vi.stubGlobal('fetch', fetchMock)
  infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('PersonDetailView (UC-PER-02 detail)', () => {
  it('renders identity, EPPN, emails, enrolments (org link + cancelled badge) and external identifiers', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        givenName: 'Anna',
        middleName: 'Karin',
        familyName: 'Andersson',
        securityMarking: 'Ingen',
        eduPersonPrincipalNames: ['anna@skola.se', 'anna@edu.se'],
        emails: [{ value: 'anna@skola.se', type: 'Skola elev' }],
        enrolments: [
          {
            enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
            schoolType: 'GR',
            schoolYear: 7,
          },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY', cancelled: true },
        ],
        externalIdentifiers: [{ context: 'system-x', value: 'ext-42', globallyUnique: true }],
      }),
    )

    const { root } = await mountAt('p1')

    expect(getMock).toHaveBeenCalledWith('p1')
    // Identity: given + middle + family.
    expect(text(root.querySelector('h1')!)).toBe('Anna Karin Andersson')
    // EPPN list.
    expect(pageText(root)).toContain('anna@skola.se')
    expect(pageText(root)).toContain('anna@edu.se')
    // Email value + localised type label.
    expect(pageText(root)).toContain('Skola elev')
    // Enrolment: org link uses displayName when present, else id.
    const hrefs = pageAll(root, 'a').map((l) => l.getAttribute('href'))
    expect(hrefs).toContain('/organisations/org-1')
    expect(hrefs).toContain('/organisations/org-2')
    expect(pageText(root)).toContain('Vasa skola')
    expect(pageText(root)).toContain('org-2')
    // schoolType passthrough (exact enum literal) + schoolYear.
    expect(pageText(root)).toContain('GR')
    expect(pageText(root)).toContain('Årskurs 7')
    // Cancelled badge.
    expect(pageText(root)).toContain('Avbruten')
    // External identifiers.
    expect(pageText(root)).toContain('system-x')
    expect(pageText(root)).toContain('ext-42')
  })

  // UC-INF-57 — the two labels on this screen that UC-INF-45 left on a bare `t()`, in
  // DIFFERENT reachability categories.
  describe('wire values the catalogs do not list (UC-INF-57)', () => {
    /** Reachable today: email.schema.json puts no enum on `type`, and clients write it. */
    const UNKNOWN_EMAIL_TYPE = 'Skola' as EmailType

    /**
     * Defence in depth: the schema enum rejects this on WRITE, but a READ is unvalidated. It
     * must be a marking other than 'Ingen', or the notice does not render at all.
     */
    const UNKNOWN_MARKING = 'Kvarskrivning' as Person['securityMarking']

    // Asserted separately so a catalog edit that adds either key fails HERE, naming the reason.
    it('is asserting over values the catalogs really do not list', () => {
      for (const catalog of [svSE, en]) {
        expect(hasCatalogKey(catalog, `persons.emailType.${UNKNOWN_EMAIL_TYPE}`)).toBe(false)
        expect(hasCatalogKey(catalog, `persons.securityMarking.${UNKNOWN_MARKING}`)).toBe(false)
      }
    })

    it('renders an UNKNOWN email type as the raw wire value in the chip', async () => {
      getMock.mockResolvedValue(
        person({
          id: 'p1',
          securityMarking: 'Ingen',
          emails: [{ value: 'anna@skola.se', type: UNKNOWN_EMAIL_TYPE }],
        }),
      )
      const { root } = await mountAt('p1')

      // PRECONDITION: the email itself rendered.
      expect(pageText(root)).toContain('anna@skola.se')
      // What the record actually holds, reported honestly (precedent C7 / UC-ACT-03).
      const chips = pageAll(root, '.person-detail__email .app-badge')
      expect(chips.map((chip) => text(chip))).toEqual(['Skola'])
      expect(pageHtml(root)).not.toContain('persons.emailType')
    })

    it('renders an UNKNOWN securityMarking as the raw wire value in the notice', async () => {
      getMock.mockResolvedValue(person({ id: 'p1', securityMarking: UNKNOWN_MARKING }))
      const { root } = await mountAt('p1')

      // PRECONDITION: a protected identity, so the notice renders and the reveal is absent.
      const notice = root.querySelector('.person-detail__notice')!
      expect(notice).not.toBeNull()
      expect(root.querySelector('.person-detail__reveal')).toBeNull()
      expect(text(notice)).toContain('Kvarskrivning')
      expect(pageHtml(root)).not.toContain('persons.securityMarking')
    })
  })

  // UC-INF-59 — NO VALUE AT ALL: email.schema.json allows `"type": null` and does not
  // require it, so the chip shows a neutral word instead of an empty pill.
  describe('an email with NO type (UC-INF-59)', () => {
    const NO_TYPE_LABEL = 'Okänd typ'

    it('labels the absent case from OUTSIDE the persons.emailType namespace', () => {
      for (const catalog of [svSE, en]) {
        expect(hasCatalogKey(catalog, 'persons.detail.emails.typeUnknown')).toBe(true)
        for (const absence of ['null', 'undefined', '']) {
          expect(hasCatalogKey(catalog, `persons.emailType.${absence}`)).toBe(false)
        }
      }
    })

    it('renders the neutral label for a null, absent or empty type', async () => {
      getMock.mockResolvedValue(
        person({
          id: 'p1',
          securityMarking: 'Ingen',
          emails: [
            { value: 'nullvalue@skola.se', type: null },
            { value: 'absent@skola.se' },
            // '' is a legal `"type": "string"` per the schema.
            { value: 'empty@skola.se', type: '' },
          ],
        }),
      )
      const { root } = await mountAt('p1')

      expect(pageText(root)).toContain('nullvalue@skola.se')
      expect(pageText(root)).toContain('absent@skola.se')
      expect(pageText(root)).toContain('empty@skola.se')

      const chips = pageAll(root, '.person-detail__email .app-badge')
      expect(chips.map((chip) => text(chip))).toEqual([NO_TYPE_LABEL, NO_TYPE_LABEL, NO_TYPE_LABEL])
    })

    it('leaves a real type alone when a typeless email sits beside it', async () => {
      getMock.mockResolvedValue(
        person({
          id: 'p1',
          securityMarking: 'Ingen',
          emails: [
            { value: 'anna@skola.se', type: 'Skola elev' },
            { value: 'anna@privat.se', type: null },
          ],
        }),
      )
      const { root } = await mountAt('p1')

      const chips = pageAll(root, '.person-detail__email .app-badge')
      expect(chips.map((chip) => text(chip))).toEqual(['Skola elev', NO_TYPE_LABEL])
    })
  })

  it('renders Redigera as the one primary action, routing to the edit page (UC-PER-04)', async () => {
    getMock.mockResolvedValue(person({ id: 'p1', securityMarking: 'Ingen' }))
    const { root } = await mountAt('p1')

    // Exactly one primary button on the screen (REQ-UX-18).
    const primaries = pageAll(root, '.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')

    await click(primaries[0])
    expect(router.url).toBe('/persons/p1/edit')
  })

  it('sets the breadcrumb label to the person full name', async () => {
    getMock.mockResolvedValue(
      person({ id: 'p1', givenName: 'Anna', middleName: 'Karin', familyName: 'Andersson' }),
    )
    await mountAt('p1')
    expect(dynamicBreadcrumbLabel()()).toBe('Anna Karin Andersson')
  })

  it('renders the fallback with a back link on fetch failure and navigates back to the list', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(pageText(root)).toContain('Personen kunde inte hämtas')
    const back = pageAll(root, 'button').find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()
    await click(back!)
    expect(router.url).toBe('/persons')
  })

  it('renders empty-section texts when the arrays are empty', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        eduPersonPrincipalNames: [],
        emails: [],
        enrolments: [],
        externalIdentifiers: [],
      }),
    )
    const { root } = await mountAt('p1')
    const all = pageText(root)
    expect(all).toContain('Inga EPPN')
    expect(all).toContain('Inga e-postadresser')
    expect(all).toContain('Inga inskrivningar')
    expect(all).toContain('Inga externa identifierare')
  })
})

describe('PersonDetailView — civicNo POLICY: protected identity (rule 1)', () => {
  it('renders NO reveal control, never shows the full value, and shows the marking notice', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        civicNo: { value: FULL_CIVIC },
        securityMarking: 'Skyddad folkbokföring',
      }),
    )
    const { root } = await mountAt('p1')

    // No reveal control anywhere (absent from the DOM, not merely disabled).
    expect(pageAll(root, 'button').some((b) => text(b).includes('Visa'))).toBe(false)
    expect(root.querySelector('.person-detail__reveal')).toBeNull()
    // Full civicNo NEVER in the DOM; fully-masked value shown.
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
    expect(pageHtml(root)).not.toContain('19750812')
    expect(pageText(root)).toContain('••••••••-••••')
    // Prominent notice naming the marking value.
    expect(pageText(root)).toContain('Skyddad identitet')
    expect(pageText(root)).toContain('Skyddad folkbokföring')
    // Nothing logged.
    assertCivicNeverLogged(infoSpy)
  })
})

describe('PersonDetailView — civicNo POLICY: Ingen (rules 2, 4)', () => {
  const INGEN = () => person({ id: 'p1', civicNo: { value: FULL_CIVIC }, securityMarking: 'Ingen' })

  it('masks by default; reveal shows the full value and never logs it to any console call', async () => {
    getMock.mockResolvedValue(INGEN())
    const { root } = await mountAt('p1')

    // Masked by default: full value absent.
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
    expect(pageText(root)).toContain('19750812-••••')

    const reveal = revealButton(root)
    expect(reveal).toBeTruthy()
    await click(reveal!)
    await flushPromises()

    // Full value now visible.
    expect(pageText(root)).toContain(FULL_CIVIC)
    // The civicNo value appears in NO console call args (REQ-UX-09).
    assertCivicNeverLogged(infoSpy)
    assertCivicNeverLogged(logSpy)
    assertCivicNeverLogged(errorSpy)
    assertCivicNeverLogged(warnSpy)
  })

  it('re-masks on window blur; a fresh click reveals again', async () => {
    getMock.mockResolvedValue(INGEN())
    const { root } = await mountAt('p1')

    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)

    // Window blur re-masks.
    window.dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
    expect(pageText(root)).toContain('19750812-••••')

    // Revealing again requires a fresh click.
    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)
  })

  it('re-masks on unmount/navigation — a fresh mount starts masked', async () => {
    getMock.mockResolvedValue(INGEN())
    const { root } = await mountAt('p1')

    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)

    // Unmount (navigation away): the view is destroyed.
    await goTo('/persons')
    expect(root.querySelector('.person-detail')).toBeNull()

    // A fresh mount starts masked (reveal never survives).
    await goTo('/persons/p1')
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
    expect(pageText(root)).toContain('19750812-••••')
  })
})

describe('PersonDetailView — cancel an enrolment (UC-PER-08)', () => {
  // Two enrolments: the FIRST carries a programme (must survive untouched); the
  // SECOND is the cancel target. Both start active (non-cancelled).
  const TWO_ENROLMENTS = () =>
    person({
      id: 'p1',
      securityMarking: 'Ingen',
      enrolments: [
        {
          enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
          schoolType: 'GR',
          schoolYear: 7,
          programme: { id: 'prog-1', displayName: 'Naturvetenskap' },
        },
        { enroledAt: { id: 'org-2', displayName: 'Nordic skola' }, schoolType: 'GY' },
      ],
    })

  // The row-level cancel actions (secondary buttons in the enrolments section).
  function rowCancelActions(root: Element) {
    return pageAll(root, 'button').filter((b) => text(b) === 'Avbryt inskrivning')
  }
  // The dialog's danger confirm (distinct from the quiet row actions that share the label).
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Avbryt inskrivning'),
    )
  }

  it('shows the cancel action on active enrolments only (cancelled rows get none)', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [
          { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR' },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY', cancelled: true },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    // One active + one cancelled → exactly one cancel action.
    expect(rowCancelActions(root)).toHaveLength(1)
    // The cancelled row still shows its "Avbruten" badge.
    expect(pageText(root)).toContain('Avbruten')
    // The action is quiet/secondary, never primary (REQ-UX-18).
    expect(rowCancelActions(root)[0].classList).toContain('app-button--secondary')
    expect(rowCancelActions(root)[0].classList).not.toContain('app-button--primary')
  })

  it('confirm → persons.update once with the full person: target cancelled, others intact, meta absent, id unchanged', async () => {
    getMock.mockResolvedValue(TWO_ENROLMENTS())
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    // Open the confirm for the SECOND (target) enrolment.
    await click(rowCancelActions(root)[1])
    await flushPromises()
    // The confirm body names the target school unit.
    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    expect(document.body.textContent).toContain('Nordic skola')

    await click(dangerConfirm()!)
    await flushPromises()

    expect(updateMock).toHaveBeenCalledTimes(1)
    const [sent] = updateMock.mock.calls[0]
    expect(sent).toHaveLength(1)
    const payload = sent[0]
    // id unchanged; meta stripped from the wire body.
    expect(payload.id).toBe('p1')
    expect('meta' in payload).toBe(false)
    // Target (index 1) cancelled; the other enrolment byte-identical incl. programme.
    expect(payload.enrolments![1].cancelled).toBe(true)
    expect(payload.enrolments![0].cancelled).toBeUndefined()
    expect(payload.enrolments![0].programme).toEqual({
      id: 'prog-1',
      displayName: 'Naturvetenskap',
    })
    expect(payload.enrolments![0].schoolType).toBe('GR')
    expect(payload.enrolments![0].schoolYear).toBe(7)
  })

  it('success → row shows "Avbruten", its action is gone, dialog closes, success toast', async () => {
    // FIXTURE (UC-INF-37): calls 1-2 are the load and the pre-save check; call 3 is the
    // confirming read, answering with what the gateway then holds.
    const loaded = TWO_ENROLMENTS()
    const stored: Person = {
      ...loaded,
      enrolments: loaded.enrolments!.map((e, i) => (i === 1 ? { ...e, cancelled: true } : e)),
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' },
    }
    getMock.mockResolvedValueOnce(loaded).mockResolvedValueOnce(loaded).mockResolvedValue(stored)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    expect(rowCancelActions(root)).toHaveLength(2)
    await click(rowCancelActions(root)[1])
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()

    // THREE GETs: the initial load, UC-INF-37's pre-save check, and the confirming read
    // AFTER the write (holding what we PUT would make the next check lie).
    expect(getMock).toHaveBeenCalledTimes(3)
    // The confirming read is the LAST call and it FOLLOWS the write...
    expect(getMock.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(
      updateMock.mock.invocationCallOrder[0],
    )
    // ...while the staleness CHECK still precedes it.
    expect(getMock.mock.invocationCallOrder[1]).toBeLessThan(updateMock.mock.invocationCallOrder[0])
    expect(rowCancelActions(root)).toHaveLength(1)
    expect(pageText(root)).toContain('Avbruten')
    // Dialog closed.
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    // Success toast via performWrite.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'success'),
    ).toBe(true)
  })

  it('dialog cancel → no API call and the dialog closes', async () => {
    getMock.mockResolvedValue(TWO_ENROLMENTS())
    const { root } = await mountAt('p1')

    await click(rowCancelActions(root)[1])
    await flushPromises()
    const keep = [...body.querySelectorAll('button')].find((b) => text(b) === 'Behåll')
    await click(keep!)
    await flushPromises()

    expect(updateMock).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    // Person state untouched: both actions still present.
    expect(rowCancelActions(root)).toHaveLength(2)
  })

  it('failure (ApiError) → dialog stays open, error toast, person state unchanged', async () => {
    getMock.mockResolvedValue(TWO_ENROLMENTS())
    updateMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('p1')

    await click(rowCancelActions(root)[1])
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()

    // Error surfaced; dialog still open for retry.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    // Person state unchanged: both actions still present, no new "Avbruten".
    expect(rowCancelActions(root)).toHaveLength(2)
  })

  it('Redigera remains the page’s only primary button', async () => {
    getMock.mockResolvedValue(TWO_ENROLMENTS())
    const { root } = await mountAt('p1')

    const primaries = pageAll(root, '.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
  })
})

// ---------------------------------------------------------------------------
describe('PersonDetailView — delete an enrolment (danger sibling of UC-PER-08)', () => {
  const TWO_ENROLMENTS = () =>
    person({
      id: 'p1',
      securityMarking: 'Ingen',
      enrolments: [
        {
          enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
          schoolType: 'GR',
          schoolYear: 7,
          programme: { id: 'prog-1', displayName: 'Naturvetenskap' },
        },
        { enroledAt: { id: 'org-2', displayName: 'Nordic skola' }, schoolType: 'GY' },
      ],
    })

  // The row-level delete actions (danger buttons inside the enrolment rows).
  function rowDeleteActions(root: Element) {
    return pageAll(root, '[data-testid="enrolment-row"]').map((row) =>
      testid<HTMLButtonElement>(row, 'delete-enrolment'),
    )
  }
  // The dialog's own confirm, by the id AppDialog derives from its `testid`.
  function dialogConfirm() {
    return body.querySelector<HTMLButtonElement>('[data-testid="delete-enrolment-dialog-confirm"]')!
  }

  it('shows a red delete action on EVERY row — beside cancel on active rows, alone on cancelled ones', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [
          { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR' },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY', cancelled: true },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    const deletes = rowDeleteActions(root)
    expect(deletes).toHaveLength(2)
    for (const button of deletes) {
      expect(text(button)).toBe('Ta bort inskrivning')
      expect(button.classList).toContain('app-button--danger')
    }
    // The tooltips carry the difference between the two verbs.
    expect(deletes[0].getAttribute('title')).toBe('Inskrivningen tas bort helt från personen.')
    expect(
      pageAll(root, '[data-testid="cancel-enrolment"]').map((b) => b.getAttribute('title')),
    ).toEqual(['Inskrivningen ligger kvar på personen, markerad som avbruten.'])
  })

  it('confirm → persons.update once with the target REMOVED, others intact, meta absent', async () => {
    getMock.mockResolvedValue(TWO_ENROLMENTS())
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(rowDeleteActions(root)[1])
    await flushPromises()
    // The confirm names the target and explains the alternative.
    expect(body.textContent).toContain('Ta bort inskrivning?')
    expect(body.textContent).toContain('ta bort inskrivningen vid Nordic skola helt från personen')
    expect(body.textContent).toContain('Välj Avbryt inskrivning i stället')

    await click(dialogConfirm())
    await flushPromises()

    expect(updateMock).toHaveBeenCalledTimes(1)
    const [sent] = updateMock.mock.calls[0]
    expect(sent).toHaveLength(1)
    const payload = sent[0]
    expect(payload.id).toBe('p1')
    expect('meta' in payload).toBe(false)
    // Only the first enrolment remains, byte-identical incl. programme.
    expect(payload.enrolments).toHaveLength(1)
    expect(payload.enrolments![0]).toEqual({
      enroledAt: { id: 'org-1', displayName: 'Vasa skola' },
      schoolType: 'GR',
      schoolYear: 7,
      programme: { id: 'prog-1', displayName: 'Naturvetenskap' },
    })
  })

  it('deleting the LAST enrolment omits the key, as the edit form does', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [{ enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR' }],
      }),
    )
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(rowDeleteActions(root)[0])
    await flushPromises()
    await click(dialogConfirm())
    await flushPromises()

    const payload = updateMock.mock.calls[0][0][0]
    expect('enrolments' in payload).toBe(false)
  })

  it('success → the row is gone, the dialog closes, success toast', async () => {
    const loaded = TWO_ENROLMENTS()
    const stored: Person = {
      ...loaded,
      enrolments: [loaded.enrolments![0]],
      meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' },
    }
    // Load, UC-INF-37's pre-save check, then the confirming read AFTER the write.
    getMock.mockResolvedValueOnce(loaded).mockResolvedValueOnce(loaded).mockResolvedValue(stored)
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    expect(rowDeleteActions(root)).toHaveLength(2)
    await click(rowDeleteActions(root)[1])
    await flushPromises()
    await click(dialogConfirm())
    await flushPromises()

    expect(getMock).toHaveBeenCalledTimes(3)
    expect(rowDeleteActions(root)).toHaveLength(1)
    expect(pageText(root)).not.toContain('Nordic skola')
    expect(body.querySelector('[data-testid="delete-enrolment-dialog"]')).toBeNull()
    expect(
      useToast()
        .toasts()
        .some(
          (toast) => toast.variant === 'success' && toast.message === 'Inskrivningen togs bort',
        ),
    ).toBe(true)
  })
})

// UC-INF-37 — the UC-PER-08 enrolment-cancel PUT gets the pre-save concurrency check, through
// the SAME shared guard. What these pin is the WIRING on this screen: the "form" is a DIALOG
// (the warning stacks on top of one), the confirm owns a `cancelling` spinner that must not
// swallow the check, and the target is an ARRAY INDEX into the record a reload replaces.
// ---------------------------------------------------------------------------
describe('PersonDetailView — UC-INF-37 stale check on the enrolment cancel', () => {
  /** The version the page loaded, and the server's LATER one: same `created`, moved `modified`. */
  const V1 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' }
  const V2 = { created: '2024-01-01T08:00:00Z', modified: '2024-06-02T11:00:00Z' }

  /** Two ACTIVE enrolments, so there is still a second one to cancel after the first. */
  function loadedPerson(overrides: Partial<Person> = {}): Person {
    return person({
      id: 'p1',
      securityMarking: 'Ingen',
      enrolments: [
        { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR', schoolYear: 7 },
        { enroledAt: { id: 'org-2', displayName: 'Nordic skola' }, schoolType: 'GY' },
      ],
      meta: V1,
      ...overrides,
    })
  }

  /** FIXTURE: what the gateway HOLDS once enrolment `index` has been cancelled. */
  function storedAfterCancel(index: number, modified = V2.modified): Person {
    const base = loadedPerson()
    return {
      ...base,
      enrolments: base.enrolments!.map((e, i) => (i === index ? { ...e, cancelled: true } : e)),
      meta: { created: V1.created, modified },
    }
  }

  function rowCancelActions(root: Element) {
    return pageAll(root, 'button').filter((b) => text(b) === 'Avbryt inskrivning')
  }

  /** The UC-PER-08 confirm's danger button (never the warning's "Spara ändå"). */
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Avbryt inskrivning'),
    )
  }

  /** A button in the STALE warning, found by its unique label rather than by container. */
  function warningButton(label: string) {
    return [...body.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label)
  }

  /** Open the confirm for enrolment `index` and press its danger confirm. */
  async function cancelEnrolment(root: Element, index: number) {
    await click(rowCancelActions(root)[index])
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()
  }

  it('re-GETs the person before the PUT and saves when meta.modified is unchanged', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValue(storedAfterCancel(1))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    // The check is a SECOND GET of the same record; the THIRD is the confirming read.
    expect(getMock).toHaveBeenCalledTimes(3)
    expect(getMock).toHaveBeenLastCalledWith('p1')
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(1)
    // The CHECK is a precondition, so it precedes the write.
    expect(getMock.mock.invocationCallOrder[1]).toBeLessThan(updateMock.mock.invocationCallOrder[0])
  })

  it('checks only on confirm: opening the dialog costs no GET', async () => {
    getMock.mockResolvedValue(loadedPerson())
    const { root } = await mountAt('p1')
    expect(getMock).toHaveBeenCalledTimes(1)

    await click(rowCancelActions(root)[1])
    await flushPromises()

    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    expect(getMock).toHaveBeenCalledTimes(1)
  })

  it('WARNS instead of PUTting when meta.modified moved, keeping the pending target', async () => {
    getMock.mockResolvedValueOnce(loadedPerson()).mockResolvedValue(loadedPerson({ meta: V2 }))
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
    // The UC-PER-08 confirm stays open UNDERNEATH, still naming the target school unit.
    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    expect(document.body.textContent).toContain('Nordic skola')
    // Nothing is cancelled by the warning itself: both rows still offer the action.
    expect(rowCancelActions(root)).toHaveLength(2)
    expect(pageText(root)).not.toContain('Avbruten')
  })

  // REQ-UX-18 (per UC-INF-20): the invariant holds with two dialogs stacked; the count is
  // taken over the whole document.
  it('still has exactly ONE primary button while the warning is open (REQ-UX-18)', async () => {
    getMock.mockResolvedValueOnce(loadedPerson()).mockResolvedValue(loadedPerson({ meta: V2 }))
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)
    expect(document.body.textContent).toContain('Posten har ändrats')

    const primaries = document.body.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(primaries[0].textContent?.trim()).toBe('Redigera')
  })

  // ⚠ THE TRAP: `cancelling` raised before the CHECK is never lowered on the stale path.
  it('leaves the confirm idle — not spinning, not disabled — once the warning opens', async () => {
    getMock.mockResolvedValueOnce(loadedPerson()).mockResolvedValue(loadedPerson({ meta: V2 }))
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    const confirm = dangerConfirm()!
    expect(confirm.disabled).toBe(false)
    expect(confirm.getAttribute('aria-busy')).toBeNull()
    expect(confirm.querySelector('.app-button__spinner')).toBeNull()
    // "Behåll" is live again too — the user can still back out of the whole thing.
    expect(warningButton('Behåll')!.disabled).toBe(false)

    // And the confirm is still LIVE: keep editing, press it again, a second check runs.
    await click(warningButton('Fortsätt redigera')!)
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()

    expect(getMock).toHaveBeenCalledTimes(3)
    expect(document.body.textContent).toContain('Posten har ändrats')
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('spins the confirm for the check itself and freezes "Behåll" for that window', async () => {
    let releaseCheck: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    let calls = 0
    getMock.mockImplementation(async () => {
      calls += 1
      if (calls === 1) return loadedPerson()
      // Call 2 is the pre-save check, held open; call 3 is the confirming read.
      if (calls === 2) {
        await held
        return loadedPerson()
      }
      return storedAfterCancel(1)
    })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(rowCancelActions(root)[1])
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()

    // `checking` reaches the dialog's `loading`.
    const confirm = dangerConfirm()!
    expect(confirm.getAttribute('aria-busy')).toBe('true')
    expect(confirm.disabled).toBe(true)
    // "Behåll" is frozen with it.
    expect(warningButton('Behåll')!.disabled).toBe(true)
    expect(updateMock).not.toHaveBeenCalled()

    releaseCheck!()
    await flushPromises()

    // Settled: the PUT went out and the dialog closed — no stuck spinner.
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    expect(rowCancelActions(root)).toHaveLength(1)
  })

  it('"Spara ändå" PUTs the cancellation over the STALE record, meta rule intact', async () => {
    // The other editor renamed the person (call 2, the check). Call 3 is the confirming read.
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson({ givenName: 'Annika', meta: V2 }))
      .mockResolvedValue(storedAfterCancel(1, '2024-06-02T12:00:00Z'))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)
    await click(warningButton('Spara ändå')!)
    await flushPromises()

    expect(updateMock).toHaveBeenCalledTimes(1)
    const payload = updateMock.mock.calls[0][0][0]
    // The INDEX was applied to the record the check COMPARED.
    expect(payload.enrolments![1].cancelled).toBe(true)
    expect(payload.enrolments![0].cancelled).toBeUndefined()
    // ⚠ THE DOCUMENTED COST of "save anyway": the other editor's rename IS overwritten.
    expect(payload.givenName).toBe('Anna')
    // The meta rule is untouched by the check: still stripped from the wire.
    expect('meta' in payload).toBe(false)
    // The cancel committed and both dialogs are gone.
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    expect(rowCancelActions(root)).toHaveLength(1)
  })

  // The second trap: `onReload` must leave the DIALOG coherent, not just the record.
  it('"Läs in serverns version" sends no PUT and closes the confirm on the FRESH record', async () => {
    getMock.mockResolvedValueOnce(loadedPerson()).mockResolvedValue(
      loadedPerson({
        givenName: 'Annika',
        meta: V2,
        // The other editor also REORDERED the enrolments, so index 1 now means another unit.
        enrolments: [
          { enroledAt: { id: 'org-2', displayName: 'Nordic skola' }, schoolType: 'GY' },
          { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR' },
        ],
      }),
    )
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)
    expect(document.body.textContent).toContain('Posten har ändrats')

    await click(warningButton('Läs in serverns version')!)
    await flushPromises()

    expect(updateMock).not.toHaveBeenCalled()
    // DECISION: reload CLOSES the confirm instead of leaving it open on the fresh record.
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    // The whole record is the server's now.
    expect(text(root.querySelector('h1')!)).toBe('Annika Andersson')
    // Nothing is left cancelled, and the fresh rows are both actionable again.
    expect(rowCancelActions(root)).toHaveLength(2)
    expect(pageText(root)).not.toContain('Avbruten')
  })

  // THE FIX FOR THE DEFECT THE CHECK ITSELF INTRODUCES: the gateway stamps `meta.modified`
  // itself, so without the confirming read cancel #2 would warn about nobody.
  it('two consecutive cancels in one visit warn NOT ONCE and send TWO PUTs', async () => {
    // A fake gateway that stores what it is sent, but stamps `meta.modified` ITSELF.
    let stored = loadedPerson()
    let saves = 0
    getMock.mockImplementation(async () => stored)
    updateMock.mockImplementation(async (items: Person[]) => {
      saves += 1
      stored = {
        ...items[0],
        meta: { created: '2024-01-01T08:00:00Z', modified: `2024-06-0${1 + saves}T10:00:00Z` },
      }
    })
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1) // cancel #1 — Nordic skola
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('Posten har ändrats')

    // Cancel #2 in the SAME visit. Only one active row is left, so index 0 is Vasa skola.
    await cancelEnrolment(root, 0)

    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(updateMock).toHaveBeenCalledTimes(2)
    // Cancel #2 was built on the record the server stored after cancel #1.
    const second = updateMock.mock.calls[1][0][0]
    expect(second.enrolments!.map((e) => e.cancelled)).toEqual([true, true])
    expect('meta' in second).toBe(false)
    // Both committed: no active row is left and both show the badge.
    expect(rowCancelActions(root)).toHaveLength(0)
    expect(pageAll(root, '.app-badge').filter((b) => text(b) === 'Avbruten')).toHaveLength(2)
  })

  it('adopts the STORED record after the write, not the locally assembled one', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValue({ ...storedAfterCancel(1), familyName: 'Andersson-Lund' })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson-Lund')
    expect(dynamicBreadcrumbLabel()()).toBe('Anna Andersson-Lund')
  })

  it('keeps the cancellation on screen with a SINGLE success toast when the confirming read fails', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson())
      .mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    // The write LANDED, so the screen shows the cancellation that was saved.
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(rowCancelActions(root)).toHaveLength(1)
    expect(pageText(root)).toContain('Avbruten')
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
    // ONE toast, and it is the success.
    const toasts = useToast().toasts()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].variant).toBe('success')
  })

  it('discards a confirming read that lands after the user navigated to another person', async () => {
    // UC-INF-06's rule applied to the post-write read.
    let releaseConfirm: (() => void) | undefined
    let calls = 0
    getMock.mockImplementation(async (id: string) => {
      if (id !== 'p1') return person({ id: 'b-2', givenName: 'Berit', familyName: 'Berg' })
      calls += 1
      if (calls <= 2) return loadedPerson() // load + pre-save check
      await new Promise<void>((resolve) => {
        releaseConfirm = resolve
      })
      return { ...storedAfterCancel(1), givenName: 'Försenad' }
    })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(rowCancelActions(root)[1])
    await flushPromises()
    await click(dangerConfirm()!)
    await flushPromises()

    // The PUT is done; the confirming read is still in flight.
    expect(updateMock).toHaveBeenCalledTimes(1)
    await goTo('/persons/b-2')
    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')

    releaseConfirm!()
    await flushPromises()

    // p1's late record is DISCARDED: B's page keeps its own identity...
    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')
    expect(pageText(root)).not.toContain('Försenad')
    // ...and nothing is left stuck open on it.
    expect(document.body.textContent).not.toContain('Avbryt inskrivning?')
  })

  it('a FAILED check aborts the write, toasts, and leaves the dialog usable', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('p1')

    await cancelEnrolment(root, 1)

    // A failed check never falls through to the PUT.
    expect(updateMock).not.toHaveBeenCalled()
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    // No warning either; the confirm stays open and live for a retry.
    expect(document.body.textContent).not.toContain('Posten har ändrats')
    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    expect(dangerConfirm()!.disabled).toBe(false)
    expect(rowCancelActions(root)).toHaveLength(2)
  })

  // REQ-UX-09 — the adoption is a record swap on a screen that masks a personnummer.
  it('adopting the stored record does not drop an active reveal', async () => {
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValue(storedAfterCancel(1))
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)

    await cancelEnrolment(root, 1)

    // The adopted record is the SAME person, so the reveal survives.
    expect(pageText(root)).toContain(FULL_CIVIC)
    assertCivicNeverLogged(infoSpy)
    assertCivicNeverLogged(errorSpy)
  })

  it('re-masks when the stored record turns out to be a protected identity', async () => {
    // Adoption can only ever TIGHTEN the masking.
    getMock
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValueOnce(loadedPerson())
      .mockResolvedValue({ ...storedAfterCancel(1), securityMarking: 'Skyddad folkbokföring' })
    updateMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)

    await cancelEnrolment(root, 1)

    // Fully masked, the reveal control is gone and the marking notice is up.
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
    expect(pageText(root)).toContain('••••••••-••••')
    expect(root.querySelector('.person-detail__reveal')).toBeNull()
    expect(pageText(root)).toContain('Skyddad identitet')
    assertCivicNeverLogged(infoSpy)
  })
})

describe('PersonDetailView — delete (UC-PER-06, typed confirmation)', () => {
  // given + middle + family so matchText tests the full displayed name.
  const DETAIL = () =>
    person({
      id: 'p1',
      givenName: 'Anna',
      middleName: 'Karin',
      familyName: 'Andersson',
      securityMarking: 'Ingen',
    })
  const FULL_NAME = 'Anna Karin Andersson'

  // The header's quiet delete button (distinct from the dialog's danger confirm).
  function headerDelete(root: Element) {
    return pageAll(root, 'button').find((b) => text(b) === 'Ta bort')
  }
  // The dialog's danger confirm.
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Ta bort'),
    )
  }
  const dialogInput = () => body.querySelector('input')!

  it('renders a quiet (non-primary) "Ta bort" button that opens the dialog with the dangling-references warning', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('p1')

    const del = headerDelete(root)
    expect(del).toBeTruthy()
    // Not primary-styled — the destructive emphasis lives inside the dialog.
    expect(del!.classList).not.toContain('app-button--primary')
    expect(del!.classList).toContain('app-button--secondary')

    await click(del!)
    await flushPromises()

    expect(document.body.textContent).toContain('Ta bort personen?')
    // Warns about dangling references for duties and group memberships.
    expect(document.body.textContent).toContain('hängande referenser')
    expect(document.body.textContent).toContain('gruppmedlemskap')
  })

  it('keeps the confirm disabled until the exact full name is typed', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('p1')

    await click(headerDelete(root)!)
    await flushPromises()

    const confirm = () => dangerConfirm()!

    // Initially disabled (empty input).
    expect(confirm().disabled).toBe(true)
    // Wrong text keeps it disabled (case-sensitive).
    await setValue(dialogInput(), 'anna karin andersson')
    expect(confirm().disabled).toBe(true)
    // Exact (case-sensitive) match enables it.
    await setValue(dialogInput(), FULL_NAME)
    expect(confirm().disabled).toBe(false)
  })

  it('confirms → remove([{id}]) with an ObjectReference only, then navigates to the list', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('p1')

    await click(headerDelete(root)!)
    await flushPromises()
    await setValue(dialogInput(), FULL_NAME)
    await click(dangerConfirm()!)
    await flushPromises()

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'p1' }])
    // ObjectReference only — no other fields.
    expect(Object.keys(removeMock.mock.calls[0][0][0])).toEqual(['id'])
    expect(router.url).toBe('/persons')
    // Success toast via performWrite.
    expect(
      useToast()
        .toasts()
        .some((tItem) => tItem.variant === 'success'),
    ).toBe(true)
  })

  it('surfaces a failure, keeps the dialog open with the typed text, and does not navigate', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('p1')

    await click(headerDelete(root)!)
    await flushPromises()
    await setValue(dialogInput(), FULL_NAME)
    await click(dangerConfirm()!)
    await flushPromises()

    // Error surfaced via performWrite/presentError toast.
    expect(
      useToast()
        .toasts()
        .some((tItem) => tItem.variant === 'error'),
    ).toBe(true)
    // Dialog still open, typed text preserved so the user can retry.
    expect(document.body.textContent).toContain('Ta bort personen?')
    expect(dialogInput().value).toBe(FULL_NAME)
    // No navigation on failure.
    expect(router.url).toBe('/persons/p1')
  })

  it('cancel makes no API call; reopening starts with an empty input', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('p1')

    await click(headerDelete(root)!)
    await flushPromises()
    await setValue(dialogInput(), FULL_NAME)
    // Exact match to avoid the enrolment row's "Avbryt inskrivning" label.
    await click([...body.querySelectorAll('button')].find((b) => text(b) === 'Avbryt')!)
    await flushPromises()

    expect(removeMock).not.toHaveBeenCalled()

    // Reopen: input is empty again (nothing destructive persisted).
    await click(headerDelete(root)!)
    await flushPromises()
    expect(dialogInput().value).toBe('')
  })

  it('still has exactly one primary button (Redigera) with the delete affordance present', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('p1')

    const primaries = pageAll(root, '.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
    expect(headerDelete(root)).toBeTruthy()
  })
})

// The mandatory Related-logs panel (UC-MON-04 / REQ-REL-03) — the per-page contract.
describe('PersonDetailView — Related logs panel (UC-MON-04 / REQ-REL-03)', () => {
  it('is present and shows only the entries matching this person', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    logListMock.mockResolvedValue(
      logPage([
        {
          message: 'Personnummer avvisades',
          severityLevel: 'Warning',
          resourceType: 'Person',
          resourceId: 'p1',
        },
        {
          message: 'annan person',
          severityLevel: 'Info',
          resourceType: 'Person',
          resourceId: 'p2',
        },
        // A Duty entry sharing this id: right id, wrong type.
        { message: 'fel typ', severityLevel: 'Info', resourceType: 'Duty', resourceId: 'p1' },
      ]),
    )
    const { root } = await mountAt('p1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(pageText(root)).toContain('Personnummer avvisades')
    // Severity as icon + WORD, never colour alone (REQ-UX-17).
    expect(text(root.querySelector('.related-logs .app-badge')!)).toBe('Varning')
    expect(pageText(root)).not.toContain('annan person')
    expect(pageText(root)).not.toContain('fel typ')
  })

  it('shows the explicit empty state when this person has no entries', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    const { root } = await mountAt('p1')

    expect(pageText(root)).toContain('Inga relaterade loggposter')
  })

  it('keeps exactly one primary button with the panel present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    logListMock.mockResolvedValue(
      logPage([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Person', resourceId: 'p1' },
      ]),
    )
    const { root } = await mountAt('p1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = pageAll(root, '.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
  })

  it('leaves the record fully rendered with a quiet notice and NO toast when /log fails', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    logListMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('p1')

    // The record is the page: identity, the masked civicNo and the edit action all still work.
    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson')
    expect(pageText(root)).toContain('19750812-••••')
    expect(pageAll(root, '.app-button--primary')).toHaveLength(1)
    expect(pageText(root)).toContain('Loggposterna kunde inte hämtas')
    expect(pageText(root)).not.toContain('Inga relaterade loggposter')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('offers the REQ-REL-03 "view all in Monitoring" link without adding a button', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    const { root } = await mountAt('p1')

    const link = root.querySelector('.related-logs__link')
    expect(link).not.toBeNull()
    // No ?tab= — the log tab is MonitoringView's default and carries no param.
    expect(link!.getAttribute('href')).toBe('/monitoring')
    // An <a>, not a button: the primary count is still one, and the panel holds no button.
    expect(pageAll(root, '.app-button--primary')).toHaveLength(1)
    expect(root.querySelector('.related-logs button')).toBeNull()
  })
})

// UC-PER-09 / REQ-REL-01 — this screen's contribution: three WIRES (only ONE a server
// filter), their independence, the real dependency between two of them, and honesty.
describe('PersonDetailView — relation panels (UC-PER-09 / REQ-REL-01)', () => {
  /** The three panels, in render order: duties, group memberships, activities. */
  function panels(root: Element) {
    return pageAll(root, '.related-entities')
  }

  function panelLinks(root: Element, index: number) {
    return [...panels(root)[index].querySelectorAll('.related-entities__link')].map((link) => ({
      text: text(link),
      href: link.getAttribute('href'),
    }))
  }

  it('issues ONE /duties call whose whole param set is {person, limit} — the only server filter here', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({ duties: { data: [duty('d1', 'org-1')] }, organisations: { data: [] } })
    await mountAt('p1')

    // The WHOLE param set: `person` is declared on /duties; the other is the panel's bound.
    expect(paramsFor('/duties')).toEqual({ person: 'p1', limit: '25' })
    // The scanned collections get the bound and NOTHING else (correction C4).
    expect(paramsFor('/groups')).toEqual({ limit: '25' })
  })

  it('sends no undeclared param anywhere in the run', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    // Every read is offered a next page; none of them takes it.
    serveRelations({
      duties: { data: [duty('d1', 'org-1')], pageToken: 'CURSOR-2' },
      groups: { data: [group('g1', 'Klass 7A', ['p1'])], pageToken: 'CURSOR-2' },
      activities: { data: [activity('a1', 'Matematik 7A', ['g1'])], pageToken: 'CURSOR-2' },
      organisations: { data: [organisation('org-1', 'Vasa skola')] },
    })
    await mountAt('p1')

    expect(fetchUrls().length).toBeGreaterThan(0)
    for (const url of fetchUrls()) {
      // `member` does not exist in the ingest spec (correction C4).
      expect(url).not.toContain('member')
      // No query params on /persons/{id}; also covers `expandReferenceNames` (REQ-BE-02).
      expect(url).not.toContain('expand')
      // Inert server-side (correction C2).
      expect(url).not.toContain('sortkey')
      // Correction C1: no panel ever asks for a second page.
      expect(url).not.toContain('pageToken')
    }
  })

  it('filters the memberships panel to groups that actually list this person', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      groups: {
        data: [
          group('g1', 'Klass 7A', ['p1', 'p2']),
          // Someone else's group…
          group('g2', 'Klass 7B', ['p2']),
          // …and a group with no `groupMemberships` field at all (it is optional).
          group('g3', 'Klass 7C'),
        ],
      },
    })
    const { root } = await mountAt('p1')

    expect(panelLinks(root, 1)).toEqual([{ text: 'Klass 7A', href: '/groups/g1' }])
    // The excluded groups are not on the page in any form.
    expect(panels(root)[1].textContent).not.toContain('Klass 7B')
    expect(panels(root)[1].textContent).not.toContain('Klass 7C')
  })

  it('filters the activities panel to activities in the groups this person belongs to', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', ['p1']), group('g2', 'Klass 7B', ['p2'])] },
      activities: {
        data: [
          activity('a1', 'Matematik 7A', ['g1']),
          // Multi-group activity: one of them is this person's, so it belongs.
          activity('a2', 'Idrott', ['g9', 'g1']),
          // Only in the group this person is NOT a member of.
          activity('a3', 'Matematik 7B', ['g2']),
          activity('a4', 'Slöjd', ['g9']),
        ],
      },
    })
    const { root } = await mountAt('p1')

    expect(panelLinks(root, 2)).toEqual([
      { text: 'Matematik 7A', href: '/activities/a1' },
      { text: 'Idrott', href: '/activities/a2' },
    ])
    expect(panels(root)[2].textContent).not.toContain('Matematik 7B')
    expect(panels(root)[2].textContent).not.toContain('Slöjd')
  })

  it('scans /groups ONCE for both scanned panels, and scans /activities only AFTER it', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', ['p1'])] },
      activities: { data: [activity('a1', 'Matematik 7A', ['g1'])] },
    })
    await mountAt('p1')

    // The dependency is real: /activities is issued strictly after /groups.
    const groupsAt = fetchUrls().findIndex((url) => url.includes('/groups?'))
    const activitiesAt = fetchUrls().findIndex((url) => url.includes('/activities?'))
    expect(groupsAt).toBeGreaterThanOrEqual(0)
    expect(activitiesAt).toBeGreaterThan(groupsAt)
    // ONE /groups page serves BOTH panels.
    expect(fetchUrls().filter((url) => url.includes('/groups?'))).toHaveLength(1)
    expect(fetchUrls().filter((url) => url.includes('/activities?'))).toHaveLength(1)
  })

  it('SHORT-CIRCUITS the activities scan when the person is in no group — no request at all', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    // A COMPLETE scan of /groups (no token) that found no membership.
    serveRelations({ groups: { data: [group('g1', 'Klass 7A', ['p2'])] } })
    const { root } = await mountAt('p1')

    expect(fetchUrls().some((url) => url.includes('/activities'))).toBe(false)
    // The group scan WAS complete, so "no groups" is a fact.
    expect(panels(root)[1].textContent).toContain('Inga gruppmedlemskap för den här personen')
    expect(panels(root)[2].textContent).toContain('Inga aktiviteter i personens grupper')
    expect(pageAll(root, '.related-entities__notice')).toHaveLength(0)
  })

  it('short-circuits a BOUNDED empty group scan too, but then claims only what it looked at', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    // Same maths (∅ intersects nothing), different CLAIM: groups we never saw exist.
    serveRelations({
      groups: { data: [group('g1', 'Klass 7A', ['p2'])], pageToken: 'CURSOR-2' },
    })
    const { root } = await mountAt('p1')

    expect(fetchUrls().some((url) => url.includes('/activities'))).toBe(false)
    // The bounded wording REPLACES the plain one.
    expect(panels(root)[1].textContent).toContain('Inga gruppmedlemskap bland de 1 grupper')
    expect(panels(root)[1].textContent).not.toContain('Inga gruppmedlemskap för den här personen')
    // The activities panel inherits the bound: 0 activities examined.
    expect(panels(root)[2].textContent).toContain('sökningen omfattade 0 hämtade aktiviteter')
    expect(panels(root)[2].textContent).not.toContain('Inga aktiviteter i personens grupper')
  })

  it('states each scanned panel’s partial view with the number of records EXAMINED', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      // 3 groups examined → 1 row rendered.
      groups: {
        data: [
          group('g1', 'Klass 7A', ['p1']),
          group('g2', 'Klass 7B', ['p2']),
          group('g3', 'Klass 7C', ['p3']),
        ],
        pageToken: 'CURSOR-2',
      },
      // 4 activities examined → 1 row rendered.
      activities: {
        data: [
          activity('a1', 'Matematik 7A', ['g1']),
          activity('a2', 'Matematik 7B', ['g2']),
          activity('a3', 'Slöjd', ['g9']),
          activity('a4', 'Idrott', ['g8']),
        ],
        pageToken: 'CURSOR-2',
      },
    })
    const { root } = await mountAt('p1')

    // Each panel renders exactly ONE row, so a notice quoting 3 / 4 counts records EXAMINED.
    expect(panelLinks(root, 1)).toHaveLength(1)
    expect(panelLinks(root, 2)).toHaveLength(1)

    const memberships = text(panels(root)[1].querySelector('.related-entities__notice')!)
    expect(memberships).toContain('Söker bara bland de 3 grupper som hämtades')
    expect(memberships).toContain('/groups har inget filter för person')

    const activityScope = text(panels(root)[2].querySelector('.related-entities__notice')!)
    expect(activityScope).toContain('bland 4 hämtade aktiviteter')
    expect(activityScope).toContain('/activities har inget filter för person')
    // Not the server-filtered wording, which counts rows rendered.
    expect(memberships).not.toContain('Visar de')
    expect(activityScope).not.toContain('Visar de')
  })

  it('gives the SERVER-FILTERED duties panel the plain bound notice and NO scan caveat', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      duties: { data: [duty('d1', 'org-1'), duty('d2', 'org-2', 'Rektor')], pageToken: 'CURSOR-2' },
      organisations: {
        data: [organisation('org-1', 'Vasa skola'), organisation('org-2', 'Nordic skola')],
      },
      // Both scans complete, so only the duties panel can carry a notice at all.
      groups: { data: [group('g1', 'Klass 7A', ['p1'])] },
      activities: { data: [] },
    })
    const { root } = await mountAt('p1')

    const notice = text(panels(root)[0].querySelector('.related-entities__notice')!)
    // The shared bound wording, counting rows RENDERED — correct for a server filter.
    expect(notice).toContain('Visar de 2 första posterna')
    // NOT a scan caveat: /duties HAS a person filter.
    expect(notice).not.toContain('Söker bara')
    expect(notice).not.toContain('inget filter')
    expect(pageAll(root, '.related-entities__notice')).toHaveLength(1)
  })

  it('labels a duty row by its ORGANISATION and role, never by the person whose page this is', async () => {
    getMock.mockResolvedValue(
      person({ id: 'p1', givenName: 'Anna', familyName: 'Andersson', securityMarking: 'Ingen' }),
    )
    serveRelations({
      duties: { data: [duty('d1', 'org-1'), duty('d2', 'org-2', 'Rektor')] },
      organisations: {
        data: [organisation('org-1', 'Vasa skola'), organisation('org-2', 'Nordic skola')],
      },
    })
    const { root } = await mountAt('p1')

    // The person IS the <h1>; the useful label is where the duty is held.
    expect(panelLinks(root, 0)).toEqual([
      { text: 'Vasa skola', href: '/duties/d1' },
      { text: 'Nordic skola', href: '/duties/d2' },
    ])
    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson')
    expect(panels(root)[0].textContent).not.toContain('Anna Andersson')
    // The role is the quiet qualifier.
    expect(panels(root)[0].textContent).toContain('Lärare')
    expect(panels(root)[0].textContent).toContain('Rektor')
    // ONE batch lookup for the whole panel, never a per-row GET (REQ-REL-02).
    const lookups = fetchMock.mock.calls.filter(([url]) =>
      (url as string).includes('/organisations/lookup'),
    )
    expect(lookups).toHaveLength(1)
    expect(JSON.parse((lookups[0][1] as RequestInit).body as string)).toEqual({
      ids: ['org-1', 'org-2'],
    })
    // And the persons half of that composable is never touched.
    expect(fetchUrls().some((url) => url.includes('/persons'))).toBe(false)
  })

  it('marks a dangling organisation reference on a duty row instead of passing it off as a name', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    // The lookup was asked about org-gone and silently omitted it: the record is gone.
    serveRelations({ duties: { data: [duty('d1', 'org-gone')] }, organisations: { data: [] } })
    const { root } = await mountAt('p1')

    const link = panels(root)[0].querySelector('.related-entities__link')!
    expect(text(link)).toContain('hittades inte')
    expect(link.getAttribute('href')).toBe('/duties/d1')
  })

  it('keeps duty rows and a quiet notice, with NO toast, when the organisation lookup fails', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({ duties: { data: [duty('d1', 'org-1')] }, organisations: 'fail' })
    const { root } = await mountAt('p1')

    // The rows are already on screen; only the NAMES are degraded.
    expect(panels(root)[0].querySelector('.related-entities__link')!.getAttribute('href')).toBe(
      '/duties/d1',
    )
    expect(pageText(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(pageText(root)).not.toContain('hittades inte')
  })

  it('loads the panels INDEPENDENTLY — /duties failing leaves both scanned panels rendered', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      duties: 'fail',
      groups: { data: [group('g1', 'Klass 7A', ['p1'])] },
      activities: { data: [activity('a1', 'Matematik 7A', ['g1'])] },
    })
    const { root } = await mountAt('p1')

    expect(panels(root)).toHaveLength(3)
    expect(panels(root)[1].textContent).toContain('Klass 7A')
    expect(panels(root)[2].textContent).toContain('Matematik 7A')
    // Exactly ONE panel reports the degraded read.
    expect(pageAll(root, '.related-entities__notice')).toHaveLength(1)
    expect(pageText(root)).toContain('Posterna kunde inte hämtas')
    // The failed panel does NOT claim the person holds no duties…
    expect(pageText(root)).not.toContain('Inga tjänstgöringar för den här personen')
    // …and the record itself is untouched, with no toast.
    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('propagates a FAILED group scan to the activities panel rather than letting it claim "none"', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({ duties: { data: [duty('d1', 'org-1')] }, groups: 'fail' })
    const { root } = await mountAt('p1')

    // The duties panel is unaffected.
    expect(panels(root)[0].querySelector('.related-entities__link')!.getAttribute('href')).toBe(
      '/duties/d1',
    )
    // Both scanned panels degrade.
    expect(pageAll(root, '.related-entities__notice')).toHaveLength(2)
    expect(pageText(root)).not.toContain('Inga gruppmedlemskap')
    expect(pageText(root)).not.toContain('Inga aktiviteter')
    // One failed read, no second request, and no toast.
    expect(fetchUrls().filter((url) => url.includes('/groups?'))).toHaveLength(1)
    expect(fetchUrls().some((url) => url.includes('/activities'))).toBe(false)
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('keeps exactly ONE primary button with all four panels present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue(person({ id: 'p1', securityMarking: 'Ingen' }))
    serveRelations({
      duties: { data: [duty('d1', 'org-1')] },
      organisations: { data: [organisation('org-1', 'Vasa skola')] },
      groups: { data: [group('g1', 'Klass 7A', ['p1'])] },
      activities: { data: [activity('a1', 'Matematik 7A', ['g1'])] },
    })
    logListMock.mockResolvedValue(
      logPage([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Person', resourceId: 'p1' },
      ]),
    )
    const { root } = await mountAt('p1')

    expect(panels(root)).toHaveLength(3)
    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = pageAll(root, '.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
    // None of the three relation panels holds a button of any kind.
    expect(root.querySelector('.related-entities button')).toBeNull()
  })
})

// UC-INF-06 / REQ-UX-05 — the stale-response guard on the ENTITY fetch. On THIS screen a
// stale response is also a REVEAL-POLICY breach — see the last test.
describe('PersonDetailView — stale response guard (UC-INF-06 / REQ-UX-05)', () => {
  /** A's civicNo, distinct from B's `FULL_CIVIC` so the two can never be confused. */
  const A_CIVIC = '196412052345'
  const A = () =>
    person({
      id: 'a-1',
      givenName: 'Alfons',
      familyName: 'Alm',
      civicNo: { value: A_CIVIC },
      securityMarking: 'Ingen',
    })
  const B = () =>
    person({
      id: 'b-2',
      givenName: 'Berit',
      familyName: 'Berg',
      civicNo: { value: FULL_CIVIC },
      securityMarking: 'Ingen',
    })

  /** Deferred answer per id: the test decides the order responses ARRIVE in. */
  function deferGet(answers: Record<string, Person | Error>) {
    const open: Record<string, () => void> = {}
    const held: Record<string, Promise<void>> = {}
    for (const id of Object.keys(answers)) {
      held[id] = new Promise<void>((resolve) => {
        open[id] = resolve
      })
    }
    getMock.mockImplementation(async (id: string) => {
      await held[id]
      const answer = answers[id]
      if (answer instanceof Error) throw answer
      return answer
    })
    return (id: string) => open[id]()
  }

  it('applies person B and B’s breadcrumb when A’s response resolves LAST', async () => {
    const release = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/persons/b-2')
    release('b-2')
    await flushPromises()
    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')

    release('a-1')
    await flushPromises()

    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')
    expect(pageText(root)).not.toContain('Alfons')
    expect(dynamicBreadcrumbLabel()()).toBe('Berit Berg')
    // The guard changes WHICH response is applied, never how many requests are issued.
    expect(getMock).toHaveBeenCalledTimes(2)
  })

  it('a superseded REJECTION sets no failure and raises no toast', async () => {
    const release = deferGet({
      'a-1': new ApiError(500, { code: 'X', message: 'Serverfel.' }),
      'b-2': B(),
    })
    const { root } = await mountAt('a-1')

    await goTo('/persons/b-2')
    release('b-2')
    await flushPromises()

    release('a-1')
    await flushPromises()

    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')
    expect(pageText(root)).not.toContain('Personen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('a superseded response does not clear the spinner while B is still in flight', async () => {
    const release = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/persons/b-2')

    release('a-1')
    await flushPromises()

    expect(pageAll(root, '.app-skeleton').length).toBeGreaterThan(0)
    expect(pageText(root)).not.toContain('Personen kunde inte hämtas')

    release('b-2')
    await flushPromises()
    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')
  })

  it('never renders A’s civicNo through B’s reveal (the POLICY rules stay applied to the person they were decided for)', async () => {
    const release = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/persons/b-2')
    release('b-2')
    await flushPromises()

    // The reveal is consented to for the person ON SCREEN: B.
    await click(revealButton(root)!)
    await flushPromises()
    expect(pageText(root)).toContain(FULL_CIVIC)

    // Now A's superseded record lands while `revealed` is true.
    release('a-1')
    await flushPromises()

    expect(pageHtml(root)).not.toContain(A_CIVIC)
    expect(text(root.querySelector('h1')!)).toBe('Berit Berg')
    // B's own reveal is untouched: the guard drops A, it does not re-mask B.
    expect(pageText(root)).toContain(FULL_CIVIC)
    // REQ-UX-09: neither civicNo reached any console call.
    assertCivicNeverLogged(infoSpy)
    assertCivicNeverLogged(errorSpy)
  })
})

// ---------------------------------------------------------------------------
// UC-INF-48 — the enrolments' school units are NAMED by ONE batch lookup carrying EVERY id,
// never one per enrolment (REQ-API-01/03). Asserted over the stubbed `fetch`.
// ---------------------------------------------------------------------------
describe('PersonDetailView — enrolment name resolution (UC-INF-48)', () => {
  /** Every `POST /organisations/lookup` issued in this run, with its parsed body. */
  function organisationLookups(): { ids: string[] }[] {
    return fetchMock.mock.calls
      .filter(([url]) => (url as string).includes('/organisations/lookup'))
      .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { ids: string[] })
  }

  /** The enrolment rows' organisation links, in order. */
  function enrolmentLinks(root: Element) {
    return pageAll(root, '.person-detail__enrolment').map((row) => text(row.querySelector('a')!))
  }

  /** Three enrolments, two of them bare `{ id }` — the realistic ingest record. */
  function enroledPerson(): Person {
    return person({
      id: 'p1',
      securityMarking: 'Ingen',
      enrolments: [
        { enroledAt: { id: 'org-1' }, schoolType: 'GR', schoolYear: 7 },
        { enroledAt: { id: 'org-2' }, schoolType: 'GY' },
        { enroledAt: { id: 'org-3', displayName: 'Gammalt namn' }, schoolType: 'GY' },
      ],
    })
  }

  it('names EVERY enrolment from ONE lookup carrying every enroledAt id', async () => {
    getMock.mockResolvedValue(enroledPerson())
    serveRelations({
      organisations: {
        data: [
          organisation('org-1', 'Lindgrenskolan'),
          organisation('org-2', 'Vasa skola'),
          organisation('org-3', 'Nytt namn'),
        ],
      },
    })
    const { root } = await mountAt('p1')

    // The lookup result BEATS the displayName the server embedded.
    expect(enrolmentLinks(root)).toEqual(['Lindgrenskolan', 'Vasa skola', 'Nytt namn'])
    expect(pageText(root)).not.toContain('Gammalt namn')
    // ONE call for three enrolments.
    expect(organisationLookups()).toEqual([{ ids: ['org-1', 'org-2', 'org-3'] }])
    // And no per-reference GET /organisations/{id} anywhere.
    for (const url of fetchUrls()) {
      expect(url).not.toMatch(/\/organisations\/(?!lookup)/)
    }
  })

  it('keeps the embedded displayName, then the raw id, as the lookup answers less', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [
          { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GR' },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY' },
        ],
      }),
    )
    serveRelations({ organisations: { data: [] } })
    const { root } = await mountAt('p1')

    expect(enrolmentLinks(root)).toEqual(['Vasa skola', 'org-2'])
  })

  it('falls back to the id when the lookup FAILS, quietly — no toast, page intact', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        givenName: 'Anna',
        familyName: 'Andersson',
        securityMarking: 'Ingen',
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }],
      }),
    )
    serveRelations({ organisations: 'fail' })
    const { root } = await mountAt('p1')

    expect(enrolmentLinks(root)).toEqual(['org-1'])
    // Secondary enrichment: no toast, and the record itself is intact.
    expect(useToast().toasts()).toHaveLength(0)
    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson')
  })

  it('names the school unit in the UC-PER-08 cancel confirm with the SAME resolved name', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }],
      }),
    )
    serveRelations({ organisations: { data: [organisation('org-1', 'Lindgrenskolan')] } })
    const { root } = await mountAt('p1')

    await click(pageAll(root, 'button').find((b) => text(b) === 'Avbryt inskrivning')!)
    await flushPromises()

    const dialog = body.querySelector('.app-dialog__body')!
    expect(document.body.textContent).toContain('Avbryt inskrivning?')
    expect(dialog.textContent).toContain('Lindgrenskolan')
    // Not the UUID it used to name: the confirm and the row now say the same thing.
    expect(dialog.textContent).not.toContain('org-1')
  })

  it('issues NO lookup for a person with no enrolments', async () => {
    getMock.mockResolvedValue(person({ id: 'p1', securityMarking: 'Ingen' }))
    const { root } = await mountAt('p1')

    expect(pageText(root)).toContain('Inga inskrivningar')
    expect(organisationLookups()).toEqual([])
  })

  // D27: the two degraded states — a failed call (a section notice) and an answered-but-
  // omitted id (a per-row marker) — say different things and stay separate.
  it('marks the ROW whose school unit the lookup answered about but omitted', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [
          { enroledAt: { id: 'org-1' }, schoolType: 'GR' },
          { enroledAt: { id: 'org-gone' }, schoolType: 'GY' },
        ],
      }),
    )
    serveRelations({ organisations: { data: [organisation('org-1', 'Lindgrenskolan')] } })
    const { root } = await mountAt('p1')

    const rows = pageAll(root, '.person-detail__enrolment')
    expect(enrolmentLinks(root)).toEqual(['Lindgrenskolan', 'org-gone'])
    expect(rows[0].textContent).not.toContain('Skolenheten hittades inte')
    expect(rows[1].textContent).toContain('Skolenheten hittades inte')
    // The lookup ANSWERED, so the section notice must stay away.
    expect(pageText(root)).not.toContain('Skolenheternas namn kunde inte hämtas')
  })

  it('explains a FAILED lookup with one section notice, and marks no row as gone', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        givenName: 'Anna',
        familyName: 'Andersson',
        securityMarking: 'Ingen',
        enrolments: [
          { enroledAt: { id: 'org-1' }, schoolType: 'GR' },
          { enroledAt: { id: 'org-2' }, schoolType: 'GY' },
        ],
      }),
    )
    serveRelations({ organisations: 'fail' })
    const { root } = await mountAt('p1')

    expect(enrolmentLinks(root)).toEqual(['org-1', 'org-2'])
    // ONE notice for the section, not one marker per row.
    expect(pageText(root)).toContain('Skolenheternas namn kunde inte hämtas')
    expect(pageText(root)).not.toContain('Skolenheten hittades inte')
    expect(useToast().toasts()).toHaveLength(0)
    expect(text(root.querySelector('h1')!)).toBe('Anna Andersson')
  })

  it('says nothing at all when every enrolment resolves', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        securityMarking: 'Ingen',
        enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }],
      }),
    )
    serveRelations({ organisations: { data: [organisation('org-1', 'Lindgrenskolan')] } })
    const { root } = await mountAt('p1')

    expect(enrolmentLinks(root)).toEqual(['Lindgrenskolan'])
    expect(pageText(root)).not.toContain('Skolenheten hittades inte')
    expect(pageText(root)).not.toContain('Skolenheternas namn kunde inte hämtas')
  })
})

// D23 / UC-INF-74 phase 4b-ii — this screen's OWN id surface. The describe title keeps the
// Vue spec's mis-encoded dash byte-for-byte: the title is the regression contract (D12).
describe('PersonDetailView â€” data-testid (D23 / UC-INF-74 phase 4b-ii)', () => {
  const DUTY = '55555555-5555-4555-8555-555555555555'
  const GROUP = '44444444-4444-4444-8444-000000000001'
  const ACTIVITY = '66666666-6666-4666-8666-666666666666'

  /** A record with all four repeated lists populated, two rows each where it matters. */
  function populated() {
    return person({
      id: 'p1',
      eduPersonPrincipalNames: ['greta@skola.se', 'greta.andersson@skola.se'],
      emails: [
        { value: 'greta@skola.se', type: 'Privat' },
        { value: 'greta.andersson@skola.se', type: 'Skola' },
      ],
      enrolments: [
        // The SAME school unit twice — an active enrolment beside the cancelled one.
        { enroledAt: { id: 'org-1', displayName: 'Vasa skola' }, schoolType: 'GY' },
        { enroledAt: { id: 'org-1' }, schoolType: 'GY', cancelled: true },
      ],
      externalIdentifiers: [
        { context: 'system-x', value: 'ext-42', globallyUnique: true },
        { context: 'system-x', value: 'ext-43', globallyUnique: false },
      ],
    })
  }

  it('names the whole loaded screen, in document order', async () => {
    getMock.mockResolvedValue(populated())
    serveRelations({
      duties: { data: [duty(DUTY, 'org-1')] },
      groups: { data: [group(GROUP, 'Matematik NA21', ['p1'])] },
      activities: { data: [activity(ACTIVITY, 'Matematik NA21 HT26', [GROUP])] },
      organisations: { data: [organisation('org-1', 'Vasa skola')] },
    })
    logListMock.mockResolvedValue(
      logPage([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Person', resourceId: 'p1' },
      ]),
    )
    const { root } = await mountAt('p1')

    // The ordered inventory is the tripwire.
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      // `civic-no` names the FIELD and `reveal-civic-no` the CONTROL; neither is derived
      // from the record.
      'civic-no',
      'reveal-civic-no',
      'eppn-row',
      'eppn-row',
      'email-row',
      'email-row',
      'enrolment-row',
      'cancel-enrolment',
      'delete-enrolment',
      'enrolment-row',
      'delete-enrolment',
      'external-identifier-row',
      'external-identifier-row',
      'duty-panel',
      `duty-row-${DUTY}`,
      'open-duty',
      'group-panel',
      `group-row-${GROUP}`,
      'open-group',
      'activity-panel',
      `activity-row-${ACTIVITY}`,
      'open-activity',
      'related-logs',
      'log-row',
      'related-logs-view-all',
    ])
    // Nothing is addressed by its SLOT.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    expect(testids(root)).toContain(`group-row-${GROUP}`)
  })

  // UC-INF-80 item 2 — name the CONTROL and the FIELD, never the VALUE.
  it('drives the reveal through its id and reads the value through the field id', async () => {
    getMock.mockResolvedValue(
      person({ id: 'p1', civicNo: { value: FULL_CIVIC }, securityMarking: 'Ingen' }),
    )
    const { root } = await mountAt('p1')

    // Masked by default (POLICY rule 2), asserted through the FIELD.
    expect(text(testid(root, 'civic-no'))).toBe('19750812-••••')

    await click(testid(root, 'reveal-civic-no'))
    await flushPromises()

    expect(text(testid(root, 'civic-no'))).toBe(FULL_CIVIC)
    // The personnummer appears in no id on the screen in either state.
    expect(testids(root)).toContain('civic-no')
    expect(testids(root).some((id) => id.includes(FULL_CIVIC))).toBe(false)
    expect(testids(root).some((id) => id.includes('19750812'))).toBe(false)
    // The CONTROL is gone once revealed.
    expect(root.querySelectorAll('[data-testid="reveal-civic-no"]')).toHaveLength(0)
    assertCivicNeverLogged(infoSpy)
    assertCivicNeverLogged(logSpy)
    assertCivicNeverLogged(errorSpy)
    assertCivicNeverLogged(warnSpy)
  })

  // ⚠ THE ABSENCE IS THE SECURITY PROPERTY (POLICY rule 1), pinned BY ID.
  it('renders NO reveal id for a protected identity — and still names the field', async () => {
    getMock.mockResolvedValue(
      person({
        id: 'p1',
        civicNo: { value: FULL_CIVIC },
        securityMarking: 'Skyddad folkbokföring',
      }),
    )
    const { root } = await mountAt('p1')

    expect(testids(root)).not.toContain('reveal-civic-no')
    expect(root.querySelectorAll('[data-testid="reveal-civic-no"]')).toHaveLength(0)
    // The FIELD is still named and shows the fully-masked value.
    expect(text(testid(root, 'civic-no'))).toBe('••••••••-••••')
    expect(pageHtml(root)).not.toContain(FULL_CIVIC)
  })

  it('reaches a repeated read-only row by position, and its control through the row', async () => {
    getMock.mockResolvedValue(populated())
    const { root } = await mountAt('p1')

    // `testid()` refuses an ambiguous id — the guard rail against silently receiving row 0.
    expect(() => testid(root, 'enrolment-row')).toThrow(
      'expected exactly one element with data-testid="enrolment-row", found 2',
    )

    const rows = pageAll(root, '[data-testid="enrolment-row"]')
    expect(rows).toHaveLength(2)
    // Row 0 is live (cancel + delete); row 1 is cancelled (delete only, keeps the badge).
    expect(testids(rows[0])).toEqual(['cancel-enrolment', 'delete-enrolment'])
    expect(testids(rows[1])).toEqual(['delete-enrolment'])
    expect(rows[1].textContent).toContain('Avbruten')

    // Document order is the order the record came off the wire.
    expect(pageAll(root, '[data-testid="eppn-row"]').map((r) => text(r))).toEqual([
      'greta@skola.se',
      'greta.andersson@skola.se',
    ])
    expect(pageAll(root, '[data-testid="external-identifier-row"]')[1].textContent).toContain(
      'ext-43',
    )
  })

  it('opens the UC-PER-08 cancel confirm through the row it belongs to', async () => {
    getMock.mockResolvedValue(populated())
    const { root } = await mountAt('p1')

    const row = pageAll(root, '[data-testid="enrolment-row"]')[0]
    await click(testid(row, 'cancel-enrolment'))
    await flushPromises()

    // The confirm names the row's OWN school unit.
    expect(body.textContent).toContain('Du håller på att avbryta inskrivningen vid Vasa skola.')
  })

  it('scopes each of the three panels, which is the whole reason the word is per-call-site', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    serveRelations({
      duties: { data: [duty(DUTY, 'org-1')] },
      groups: { data: [group(GROUP, 'Matematik NA21', ['p1'])] },
      activities: { data: [activity(ACTIVITY, 'Matematik NA21 HT26', [GROUP])] },
      organisations: { data: [organisation('org-1', 'Vasa skola')] },
    })
    const { root } = await mountAt('p1')

    // `testid()` throws unless exactly one element answers: each IS a uniqueness assertion.
    const dutiesPanel = testid(root, 'duty-panel')
    expect(testids(dutiesPanel)).toEqual([`duty-row-${DUTY}`, 'open-duty'])
    expect(testid(dutiesPanel, 'open-duty').getAttribute('href')).toBe(`/duties/${DUTY}`)

    const groupsPanel = testid(root, 'group-panel')
    expect(testids(groupsPanel)).toEqual([`group-row-${GROUP}`, 'open-group'])
    expect(testid(groupsPanel, 'open-group').getAttribute('href')).toBe(`/groups/${GROUP}`)

    const activitiesPanel = testid(root, 'activity-panel')
    expect(testids(activitiesPanel)).toEqual([`activity-row-${ACTIVITY}`, 'open-activity'])
    expect(testid(activitiesPanel, 'open-activity').getAttribute('href')).toBe(
      `/activities/${ACTIVITY}`,
    )

    // The row id is the RECORD's.
    expect(testid(groupsPanel, `group-row-${GROUP}`).textContent).toContain('Matematik NA21')
  })

  it('names the back action, and only it, in the not-found state', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    // `back` lives in a branch the loaded header can never share.
    expect(testids(root)).toEqual(['back'])
    await click(testid(root, 'back'))
    expect(router.url).toBe('/persons')
  })

  it('drives the edit action through its id', async () => {
    getMock.mockResolvedValue(person({ id: 'p1' }))
    const { root } = await mountAt('p1')

    expect(testid(root, 'edit').classList).toContain('app-button--primary')
    await click(testid(root, 'edit'))
    expect(router.url).toBe('/persons/p1/edit')
  })

  it('keeps the trigger unambiguous with the dialog it opened on screen', async () => {
    getMock.mockResolvedValue(person({ id: 'p1', givenName: 'Greta', familyName: 'Andersson' }))
    const { root } = await mountAt('p1')

    await click(testid(root, 'delete'))
    await flushPromises()

    // The trigger is `delete`; the gate's own buttons are `delete-dialog-confirm/-cancel`.
    expect(testid(root, 'delete').classList).toContain('app-button--secondary')

    const dialog = testid(body, 'delete-dialog')
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(true)
    await setValue(testid(dialog, 'delete-confirmation'), 'Greta Andersson')
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(false)
  })
})

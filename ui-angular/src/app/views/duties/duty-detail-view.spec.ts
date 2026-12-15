import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, duties, log, organisations, persons } from '@/api'
import type { Activity, Duty, ListResponse, LogEntry, Organisation, Person } from '@/api'
import { useToast } from '@/components/kit'
import { dynamicBreadcrumbLabel } from '@/composables'
import { hasCatalogKey, settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { DutyDetailView } from './duty-detail-view'
import { userActions } from '../../../testing/helpers'

// `duties.get` is the record fetch; `persons.lookup` / `organisations.lookup` are the same
// batch lookups the list uses; `duties.remove` is the UC-DUT-04 delete; `log.list` is the
// Related-logs panel's single bounded `/log` scan. All spied per method (05 §3:
// `vi.mock('@/api')` is ignored).
//
// `activities` is deliberately NOT spied: UC-DUT-05's panel is defined by its QUERY
// (REQ-API-04), so this spec keeps the real client and stubs `fetch` — for anything the
// gateway reads off the wire, assert the WIRE (correction C3).
let getMock: MockInstance<typeof duties.get>
let removeMock: MockInstance<typeof duties.remove>
let personLookupMock: MockInstance<typeof persons.lookup>
let orgLookupMock: MockInstance<typeof organisations.lookup>
let logListMock: MockInstance<typeof log.list>

// Native <dialog> renders IN PLACE (05 §3); document.body is what Vue's teleport reached.
const body = document.body

/** The ingest shape: references carrying NOTHING but the id (REQ-BE-02). */
function duty(overrides: Partial<Duty> & { id: string }): Duty {
  return {
    person: { id: 'p1' },
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
    meta: { created: '2024-01-01T08:00:00Z', modified: '2024-06-01T09:30:00Z' },
    ...overrides,
  }
}

function person(id: string, givenName: string, familyName: string, civicNo?: string): Person {
  return {
    id,
    givenName,
    familyName,
    civicNo: { value: civicNo ?? '20120101-2380', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}

function organisation(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}

function page<T>(data: T[]): ListResponse<T> {
  return { data, pageToken: null }
}

// --- UC-DUT-05: the taught-activities panel goes over a stubbed `fetch`. ---
const fetchMock = vi.fn()

function activity(
  id: string,
  displayName: string,
  activityType?: Activity['activityType'],
): Activity {
  return { id, displayName, activityType, groups: [{ id: 'g1' }], organisation: { id: 'org-1' } }
}

/** A gateway 200 whose body is the `{data, pageToken}` list envelope, verbatim. */
function serveActivities(data: Activity[], pageToken: string | null = null) {
  fetchMock.mockImplementation(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ data, pageToken })),
    } as unknown as Response),
  )
}

/** Every URL fetched in this run — the surface REQ-API-00 is asserted against. */
function fetchUrls(): string[] {
  return fetchMock.mock.calls.map(([url]) => url as string)
}

/** Every query param of every fetch, flattened, so the whole SET can be asserted. */
function allParams(): Record<string, string>[] {
  return fetchUrls().map((url) => Object.fromEntries(new URLSearchParams(url.split('?')[1] ?? '')))
}

@Component({ template: '' })
class Stub {}

const routes: Routes = [
  { path: 'duties', component: Stub },
  { path: 'duties/:id', component: DutyDetailView },
  // UC-DUT-03 — the target of the Redigera action (stub).
  { path: 'duties/:id/edit', component: Stub },
  { path: 'persons/:id', component: Stub },
  { path: 'organisations/:id', component: Stub },
  // The Related-logs panel's "view all in Monitoring" link target.
  { path: 'monitoring', component: Stub },
  // UC-DUT-05: where a taught-activity row deep-links.
  { path: 'activities/:id', component: Stub },
]

let harness: RouterTestingHarness
let router: Router

async function mountAt(id: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create(`/duties/${id}`)
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement }
}

/** VTU's `text()` trims. */
const text = (el: Element) => (el.textContent ?? '').trim()
const h1 = (root: Element) => text(root.querySelector('h1')!)
const hrefs = (root: Element) => [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))

const { click, setValue } = userActions(() => harness.fixture)

beforeEach(() => {
  getMock = vi.spyOn(duties, 'get')
  removeMock = vi.spyOn(duties, 'remove')
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page([]))
  orgLookupMock = vi.spyOn(organisations, 'lookup').mockResolvedValue(page([]))
  // Default: the Related-logs panel finds an empty log and says so.
  logListMock = vi.spyOn(log, 'list').mockResolvedValue(page<LogEntry>([]))
  // Default: UC-DUT-05's panel finds no taught activities. Stubbed for EVERY test, so no
  // test in this file can reach the network.
  fetchMock.mockReset()
  serveActivities([])
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('DutyDetailView (UC-DUT-01 detail)', () => {
  it('fetches by route param and renders the dutyRole plus person and organisation chips', async () => {
    getMock.mockResolvedValue(
      duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Rektor' }),
    )
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountAt('d1')

    expect(getMock).toHaveBeenCalledWith('d1')
    // The identity a duty has of its own: the localised dutyRole label.
    expect(h1(root)).toBe('Rektor')
    // Both references are named by the lookups and deep-link to their own detail.
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Vasa skola')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/organisations/org-1')
    // The quiet metadata block.
    expect(text(root)).toContain('d1')
  })

  it('resolves the whole page with exactly ONE lookup per entity type', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' } }))
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    await mountAt('d1')

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1'] })
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-1'] })
  })

  it('says so explicitly when the duty has no person, and skips the persons lookup', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', person: undefined }))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Ingen person')
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(hrefs(root)).not.toContain('/persons/p1')
  })

  it('renders the MASKED civicNo as the disambiguator and never the raw one (REQ-UX-09)', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', person: { id: 'p1' } }))
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson', '19750812-9876')]))
    const { root } = await mountAt('d1')

    // Angular's style-scope attributes (`_ngcontent-…`) are hashes, not data: stripped so a
    // hash that happens to contain the digits cannot fail the check.
    const html = root.innerHTML.replace(/ _ng(content|host)-[\w-]+=""/g, '')
    expect(html).toContain('19750812-••••')
    // The raw personnummer NEVER reaches the DOM — not even its last four digits.
    expect(html).not.toContain('19750812-9876')
    expect(html).not.toContain('9876')
  })

  it('falls back to the embedded displayName, then to the id, and marks an omitted reference', async () => {
    getMock.mockResolvedValue(
      duty({
        id: 'd1',
        person: { id: 'p1', displayName: 'Anna Andersson' },
        dutyAt: { id: 'org-bare' },
      }),
    )
    // Both lookups resolve NOTHING (the beforeEach default): the references were asked
    // about and omitted, so they are marked — while still rendering and still linking.
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Personen hittades inte')
    expect(text(root)).toContain('org-bare')
    expect(text(root)).toContain('Skolenheten hittades inte')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/organisations/org-bare')
  })

  it('keeps the chips rendered when both lookups fail, with a quiet notice and no toast', async () => {
    getMock.mockResolvedValue(
      duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Rektor' }),
    )
    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('d1')

    // The duty's own fields are all still on screen, links intact (id labels).
    expect(h1(root)).toBe('Rektor')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/organisations/org-1')

    // A quiet inline notice, NOT a blocking error and NOT a toast.
    expect(text(root)).toContain('Namnen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
    // Nothing is marked "missing": a failed batch says nothing about any single id.
    expect(text(root)).not.toContain('hittades inte')
  })

  it('renders the not-found fallback with a back link on fetch failure and navigates back to the list', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')

    expect(text(root)).toContain('Tjänstgöringen kunde inte hämtas')
    const back = [...root.querySelectorAll('button')].find((b) => text(b).includes('Tillbaka'))
    expect(back).toBeTruthy()
    await click(back!)
    expect(router.url).toBe('/duties')

    // A duty that never loaded has no references to resolve → ZERO lookups.
    expect(personLookupMock).not.toHaveBeenCalled()
    expect(orgLookupMock).not.toHaveBeenCalled()
  })

  it('sets the breadcrumb label to the dutyRole label (a duty has no name)', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', dutyRole: 'Förskollärare' }))
    await mountAt('d1')
    expect(dynamicBreadcrumbLabel()()).toBe('Förskollärare')
  })

  // --- UC-INF-45: the dutyRole the catalogs do NOT list. ---
  // `dutyRole` is a plain `"type": "string"` with NO `enum` in duty.schema.json, so any
  // ingest client may store any string; the cast records that `Duty['dutyRole']` (a closed
  // union in src/api/types.ts) promises more than the contract does.
  const UNKNOWN_ROLE = 'Teacher' as Duty['dutyRole']

  // Asserted separately so an edit that adds `duties.dutyRole.Teacher` to the catalogs
  // fails HERE, naming the reason, instead of turning the two tests below into tautologies.
  it('is asserting over a dutyRole the catalogs really do not list', async () => {
    const svSE = (await import('@/i18n/locales/sv-SE')).default
    const en = (await import('@/i18n/locales/en')).default
    expect(hasCatalogKey(svSE, `duties.dutyRole.${UNKNOWN_ROLE}`)).toBe(false)
    expect(hasCatalogKey(en, `duties.dutyRole.${UNKNOWN_ROLE}`)).toBe(false)
  })

  it('renders an UNKNOWN dutyRole as the raw wire value in the h1, never the key path', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', dutyRole: UNKNOWN_ROLE }))
    const { root } = await mountAt('d1')

    // What the record actually holds — reported honestly (precedent C7 / UC-ACT-03).
    expect(h1(root)).toBe('Teacher')
    // And the key path reaches NO part of the page.
    expect(root.innerHTML).not.toContain('duties.dutyRole')
  })

  it('sets the breadcrumb to the raw wire value for an UNKNOWN dutyRole', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', dutyRole: UNKNOWN_ROLE }))
    await mountAt('d1')
    expect(dynamicBreadcrumbLabel()()).toBe('Teacher')
    expect(dynamicBreadcrumbLabel()()).not.toContain('duties.dutyRole')
  })

  // REQ-UX-18: exactly ONE filled button per screen — "Redigera" (UC-DUT-03).
  it('renders exactly ONE primary button, the edit action, and navigates to duty-edit', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    const { root } = await mountAt('d1')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')

    await click(primaries[0])
    expect(router.url).toBe('/duties/d1/edit')
  })

  it('shows NO primary button while loading or when the duty could not be loaded', async () => {
    getMock.mockRejectedValue(new Error('boom'))
    const { root } = await mountAt('missing')
    // The not-found fallback's only button is the secondary "back".
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })
})

describe('DutyDetailView — delete (UC-DUT-04, typed confirmation)', () => {
  // ⚠ THE contract point of this suite: a Duty has NO displayName, so the gate matches the
  // ROLE LABEL — the h1's own text, derived from the REQUIRED `dutyRole`.
  const ROLE = 'Lärare'
  const DETAIL = () => duty({ id: 'd1', dutyRole: 'Lärare' })

  /** The header's quiet delete button (exact label; the dialog's confirm also says "Ta bort"). */
  function headerDelete(root: Element) {
    return [...root.querySelectorAll('button')].find((b) => text(b) === 'Ta bort')
  }
  /** The dialog's danger confirm. */
  function dangerConfirm() {
    return [...body.querySelectorAll<HTMLButtonElement>('button.app-button--danger')].find((b) =>
      text(b).includes('Ta bort'),
    )
  }
  /** Text of the dialog ONLY — scoped so page copy can never satisfy an assertion. */
  function dialogText() {
    return text(body.querySelector('.app-dialog__content')!)
  }
  const dialogInput = () => body.querySelector<HTMLInputElement>('.app-dialog__content input')!
  async function openDialog(root: Element) {
    await click(headerDelete(root)!)
  }

  it('opens from a quiet (non-primary) "Ta bort", identifying the duty and warning about dangling activities', async () => {
    getMock.mockResolvedValue(DETAIL())
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    const { root } = await mountAt('d1')

    const del = headerDelete(root)
    expect(del).toBeTruthy()
    // Not primary-styled — the destructive emphasis lives inside the dialog.
    expect(del!.classList).not.toContain('app-button--primary')
    expect(del!.classList).toContain('app-button--secondary')

    await openDialog(root)

    expect(dialogText()).toContain('Ta bort tjänstgöringen?')
    // The BODY identifies the record — role plus the person/organisation as resolved.
    expect(dialogText()).toContain(ROLE)
    expect(dialogText()).toContain('Anna Andersson')
    expect(dialogText()).toContain('Vasa skola')
    // Warns that the delete propagates AND that teaching activities may dangle.
    expect(dialogText()).toContain('DeletedEntities')
    expect(dialogText()).toContain('prenumeranter')
    expect(dialogText()).toContain('Aktiviteter')
    expect(dialogText()).toContain('lärare')
    expect(dialogText()).toContain('hängande referenser')
  })

  it('keeps the confirm disabled until the exact role label is typed', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('d1')
    await openDialog(root)

    const confirm = () => dangerConfirm()!

    // Initially disabled (empty input).
    expect(confirm().disabled).toBe(true)
    // A different role never arms it.
    await setValue(dialogInput(), 'Rektor')
    expect(confirm().disabled).toBe(true)
    // Neither does the id — the gate is deliberately NOT a UUID-typing exercise.
    await setValue(dialogInput(), 'd1')
    expect(confirm().disabled).toBe(true)
    // A prefix is not a match either.
    await setValue(dialogInput(), 'Lär')
    expect(confirm().disabled).toBe(true)
    // The exact role label arms it.
    await setValue(dialogInput(), ROLE)
    expect(confirm().disabled).toBe(false)
  })

  it('matches case-sensitively, like every other typed-delete gate', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('d1')
    await openDialog(root)

    const confirm = () => dangerConfirm()!

    await setValue(dialogInput(), 'lärare')
    expect(confirm().disabled).toBe(true)
    await setValue(dialogInput(), 'LÄRARE')
    expect(confirm().disabled).toBe(true)
    await setValue(dialogInput(), ROLE)
    expect(confirm().disabled).toBe(false)
  })

  it('confirms → ONE remove([{id}]) carrying an ObjectReference only', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await openDialog(root)
    await setValue(dialogInput(), ROLE)
    await click(dangerConfirm()!)

    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'd1' }])
    // ObjectReference only — no dutyRole, no person, no dutyAt, no meta.
    expect(Object.keys(removeMock.mock.calls[0][0][0])).toEqual(['id'])
  })

  it('navigates to the duties list on 202, with a success toast', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await openDialog(root)
    await setValue(dialogInput(), ROLE)
    await click(dangerConfirm()!)

    expect(router.url).toBe('/duties')
    const toasts = useToast().toasts()
    expect(toasts.some((toast) => toast.variant === 'success')).toBe(true)
    expect(toasts.some((toast) => toast.message === 'Tjänstgöringen togs bort')).toBe(true)
  })

  it('surfaces a failure, keeps the dialog open with the typed text, and does not navigate', async () => {
    getMock.mockResolvedValue(DETAIL())
    removeMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('d1')

    await openDialog(root)
    await setValue(dialogInput(), ROLE)
    await click(dangerConfirm()!)

    // Error surfaced via performWrite/presentError toast.
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)
    // Dialog still open, typed text preserved so the user can retry immediately.
    expect(dialogText()).toContain('Ta bort tjänstgöringen?')
    expect(dialogInput().value).toBe(ROLE)
    expect(dangerConfirm()!.getAttribute('disabled')).toBeNull()
    // No navigation on failure (and no optimistic removal).
    expect(router.url).toBe('/duties/d1')
  })

  it('cancel makes no API call; reopening starts with an empty input', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('d1')

    await openDialog(root)
    await setValue(dialogInput(), ROLE)
    await click([...body.querySelectorAll('button')].find((b) => text(b) === 'Avbryt')!)

    expect(removeMock).not.toHaveBeenCalled()

    // Reopen: input is empty again (nothing destructive persisted).
    await openDialog(root)
    expect(dialogInput().value).toBe('')
  })

  it('is armable for a duty with NO person (a role with no holder is a legal record)', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', person: undefined, dutyRole: 'Lärare' }))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await openDialog(root)
    // The body says "no holder" rather than leaving a gap where a name would go.
    expect(dialogText()).toContain('utan innehavare')
    expect(dialogText()).toContain('Vasa skola')

    await setValue(dialogInput(), ROLE)
    expect(dangerConfirm()!.disabled).toBe(false)
    await click(dangerConfirm()!)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'd1' }])
  })

  it('is armable when the reference lookups FAILED — the gate never depends on a resolved name', async () => {
    getMock.mockResolvedValue(DETAIL())
    personLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    orgLookupMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    removeMock.mockResolvedValue(undefined)
    const { root } = await mountAt('d1')

    await openDialog(root)
    // Degraded identification: the body falls back to the same ids the chips show.
    expect(dialogText()).toContain('p1')
    expect(dialogText()).toContain('org-1')

    // The role label is still typeable, because it comes from the duty itself.
    await setValue(dialogInput(), ROLE)
    expect(dangerConfirm()!.disabled).toBe(false)
    await click(dangerConfirm()!)
    expect(removeMock).toHaveBeenCalledWith([{ id: 'd1' }])
  })

  it('still renders exactly ONE primary button (Redigera) with the delete affordance present', async () => {
    getMock.mockResolvedValue(DETAIL())
    const { root } = await mountAt('d1')

    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
    expect(headerDelete(root)).toBeTruthy()

    // …and with the dialog open the count is STILL one: the gate adds NO filled button
    // (its confirm is a `danger` variant, its cancel a secondary).
    await openDialog(root)
    const dialog = body.querySelector('.app-dialog__content')!
    expect(dialog.querySelectorAll('.app-button--primary')).toHaveLength(0)
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })
})

// The mandatory Related-logs panel (UC-MON-04 / REQ-REL-03): the per-page contract.
describe('DutyDetailView — Related logs panel (UC-MON-04 / REQ-REL-03)', () => {
  it('is present and shows only the entries matching this duty', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    logListMock.mockResolvedValue(
      page<LogEntry>([
        {
          message: 'Tjänstgöringen saknar innehavare',
          severityLevel: 'Error',
          resourceType: 'Duty',
          resourceId: 'd1',
        },
        { message: 'annan tjänst', severityLevel: 'Info', resourceType: 'Duty', resourceId: 'd2' },
        // A Person entry sharing this id: right id, wrong type.
        { message: 'fel typ', severityLevel: 'Info', resourceType: 'Person', resourceId: 'd1' },
      ]),
    )
    const { root } = await mountAt('d1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    expect(text(root)).toContain('Tjänstgöringen saknar innehavare')
    // Severity as icon + WORD, never colour alone (REQ-UX-17).
    expect(text(root.querySelector('.related-logs .app-badge')!)).toBe('Fel')
    expect(text(root)).not.toContain('annan tjänst')
    expect(text(root)).not.toContain('fel typ')
  })

  it('shows the explicit empty state when this duty has no entries', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Inga relaterade loggposter')
  })

  it('keeps exactly one primary button with the panel present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    logListMock.mockResolvedValue(
      page<LogEntry>([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Duty', resourceId: 'd1' },
      ]),
    )
    const { root } = await mountAt('d1')

    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
  })

  it('leaves the record fully rendered with a quiet notice and NO toast when /log fails', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    logListMock.mockRejectedValue(new ApiError(500, { code: 'X', message: 'Serverfel.' }))
    const { root } = await mountAt('d1')

    // The record is the page: the role identity, both reference chips and the edit action.
    expect(h1(root)).toBe('Lärare')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/organisations/org-1')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(text(root)).toContain('Loggposterna kunde inte hämtas')
    expect(text(root)).not.toContain('Inga relaterade loggposter')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('offers the REQ-REL-03 "view all in Monitoring" link without adding a button', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    const { root } = await mountAt('d1')

    const link = root.querySelector('.related-logs__link')
    expect(link).not.toBeNull()
    // No ?tab= — the log tab is MonitoringView's default and carries no param.
    expect(link!.getAttribute('href')).toBe('/monitoring')
    // An <a>, not a button: the primary count is still exactly one, and the panel holds no button.
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(root.querySelector('.related-logs button')).toBeNull()
  })
})

// UC-DUT-05 / REQ-REL-01 — the activities this duty teaches, via ONE
// `GET /activities?teacher={dutyId}`. What belongs HERE is this screen's contribution:
// the WIRE, and that the panel costs the page nothing.
describe('DutyDetailView — taught activities panel (UC-DUT-05 / REQ-REL-01)', () => {
  it('issues exactly ONE GET /activities carrying teacher={dutyId} and nothing but the bound', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity('a1', 'Matematik 7A', 'Undervisning')])
    await mountAt('d1')

    // ONE request, and it is the relational filter the use case names.
    expect(fetchUrls()).toHaveLength(1)
    expect(fetchUrls()[0]).toContain('/activities?')
    // The whole param SET: `teacher` is the duty's id, plus the panel's bound, nothing else.
    expect(allParams()).toEqual([{ teacher: 'd1', limit: '25' }])
  })

  it('sends no undeclared param anywhere in the run', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    // A token in the response is an invitation to page; the panel declines it.
    serveActivities([activity('a1', 'Matematik 7A')], 'CURSOR-2')
    await mountAt('d1')

    for (const url of fetchUrls()) {
      expect(url).not.toContain('member')
      expect(url).not.toContain('sortkey')
      expect(url).not.toContain('pageToken')
      expect(url).not.toContain('group=')
      expect(url).not.toContain('organisation=')
    }
    expect(fetchUrls()).toHaveLength(1)
  })

  it('renders each taught activity as a row deep-linking to its detail page', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity('a1', 'Matematik 7A', 'Undervisning'), activity('a2', 'Prov v42')])
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Aktiviteter som undervisas')
    // An Activity HAS a displayName, so a row names itself — no lookup involved.
    const links = [...root.querySelectorAll('.related-entities__link')]
    expect(links.map((row) => text(row))).toEqual(['Matematik 7A', 'Prov v42'])
    expect(hrefs(root)).toContain('/activities/a1')
    expect(hrefs(root)).toContain('/activities/a2')
    // The quiet qualifier is the localised activityType, present only where the field is.
    expect([...root.querySelectorAll('.related-entities__meta')].map((m) => text(m))).toEqual([
      'Undervisning',
    ])
  })

  it('states the bound in the UI when more taught activities exist', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity('a1', 'Matematik 7A')], 'CURSOR-2')
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Visar de 1 första posterna')
    expect(text(root)).toContain('panelen hämtar bara en sida')
  })

  it('shows the explicit empty state when this duty teaches nothing', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([])
    const { root } = await mountAt('d1')

    expect(text(root)).toContain('Inga aktiviteter undervisas av den här tjänstgöringen')
    expect(text(root)).not.toContain('Visar de')
  })

  it('still renders the UC-DUT-01 person and dutyAt chips with the panel present', async () => {
    getMock.mockResolvedValue(
      duty({ id: 'd1', person: { id: 'p1' }, dutyAt: { id: 'org-1' }, dutyRole: 'Rektor' }),
    )
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    serveActivities([activity('a1', 'Matematik 7A')])
    const { root } = await mountAt('d1')

    expect(h1(root)).toBe('Rektor')
    expect(text(root)).toContain('Anna Andersson')
    expect(text(root)).toContain('Vasa skola')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(hrefs(root)).toContain('/organisations/org-1')
    // Still ONE lookup per entity type — the panel added no per-row fetch (REQ-API-01/03).
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
  })

  it('leaves the duty fully rendered with a quiet notice and NO toast when /activities fails', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    fetchMock.mockRejectedValue(new Error('network down'))
    const { root } = await mountAt('d1')

    // The record IS the page: identity, both chips and the edit action all still work.
    expect(h1(root)).toBe('Lärare')
    expect(text(root)).toContain('Anna Andersson')
    expect(hrefs(root)).toContain('/persons/p1')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
    // A quiet inline notice, and it does NOT claim the duty teaches nothing.
    expect(text(root)).toContain('Posterna kunde inte hämtas')
    expect(text(root)).not.toContain('Inga aktiviteter undervisas')
    // Secondary enrichment never toasts.
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('keeps exactly ONE primary button with both panels present (REQ-UX-18)', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity('a1', 'Matematik 7A')])
    logListMock.mockResolvedValue(
      page<LogEntry>([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Duty', resourceId: 'd1' },
      ]),
    )
    const { root } = await mountAt('d1')

    expect(root.querySelector('.related-entities')).not.toBeNull()
    expect(root.querySelector('.related-logs')).not.toBeNull()
    const primaries = root.querySelectorAll('.app-button--primary')
    expect(primaries).toHaveLength(1)
    expect(text(primaries[0])).toBe('Redigera')
    // The relation panel holds no button of any kind, not even a secondary.
    expect(root.querySelector('.related-entities button')).toBeNull()
  })
})

// UC-INF-06 / REQ-UX-05 — the stale-response guard on the DUTY fetch. The race needs a
// SAME-COMPONENT detail → detail navigation (the `id` input changes in place). This screen's
// own hazard is the SECOND read: a superseded fetch must not spend the two batch lookups.
describe('DutyDetailView — stale response guard (UC-INF-06 / REQ-UX-05)', () => {
  const A = () => duty({ id: 'a-1', person: { id: 'p-a' }, dutyAt: { id: 'org-a' } })
  const B = () =>
    duty({ id: 'b-2', person: { id: 'p-b' }, dutyAt: { id: 'org-b' }, dutyRole: 'Rektor' })

  /** Deferred answer per id: the test decides the order responses ARRIVE in. */
  function deferGet(answers: Record<string, Duty | Error>) {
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

  async function goTo(url: string) {
    await router.navigateByUrl(url)
    await settle(harness.fixture)
  }

  /**
   * Two settles: the record renders on the first, and only THEN do the lookups and panels
   * it starts answer. Vue's `flushPromises` covered both because a Vue render is a microtask.
   */
  async function release(fn: (id: string) => void, id: string) {
    fn(id)
    await settle(harness.fixture)
    await settle(harness.fixture)
  }

  it('applies duty B and B’s breadcrumb when A’s response resolves LAST, and looks up only B’s references', async () => {
    const answer = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/duties/b-2')
    await release(answer, 'b-2')
    expect(h1(root)).toBe('Rektor')

    await release(answer, 'a-1')

    expect(h1(root)).toBe('Rektor')
    expect(text(root)).not.toContain('a-1')
    // A Duty has no displayName, so the crumb is its dutyRole label — B's, not A's.
    expect(dynamicBreadcrumbLabel()()).toBe('Rektor')
    // Only B's references were ever asked about: a superseded record starts no lookup.
    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p-b'] })
    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(orgLookupMock).toHaveBeenCalledWith({ ids: ['org-b'] })
    // The guard changes WHICH response is applied, never how many requests are issued.
    expect(getMock).toHaveBeenCalledTimes(2)
  })

  it('a superseded REJECTION sets no failure and raises no toast', async () => {
    const answer = deferGet({
      'a-1': new ApiError(500, { code: 'X', message: 'Serverfel.' }),
      'b-2': B(),
    })
    const { root } = await mountAt('a-1')

    await goTo('/duties/b-2')
    await release(answer, 'b-2')

    await release(answer, 'a-1')

    expect(h1(root)).toBe('Rektor')
    expect(text(root)).not.toContain('Tjänstgöringen kunde inte hämtas')
    expect(useToast().toasts()).toHaveLength(0)
  })

  it('a superseded response does not clear the spinner while B is still in flight', async () => {
    const answer = deferGet({ 'a-1': A(), 'b-2': B() })
    const { root } = await mountAt('a-1')

    await goTo('/duties/b-2')

    // A answers while B is STILL pending — the stale `finally`.
    await release(answer, 'a-1')

    expect(root.querySelectorAll('.app-skeleton').length).toBeGreaterThan(0)
    expect(text(root)).not.toContain('Tjänstgöringen kunde inte hämtas')

    await release(answer, 'b-2')
    expect(h1(root)).toBe('Rektor')
  })
})

// D23 / UC-INF-74 phase 4b-i — this screen's OWN id surface: the control triad
// (`back` / `delete` / `edit`, the same on the organisation, duty and activity detail
// screens) and the single relation panel's word, `activity`.
describe('DutyDetailView — data-testid (D23 / UC-INF-74 phase 4b-i)', () => {
  // A UUID, as a taught-activity row id really is (the seeded Matematik NA21 HT26).
  const ACTIVITY_ID = '66666666-6666-4666-8666-666666666666'

  it('names the whole loaded screen, in document order', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity(ACTIVITY_ID, 'Matematik NA21 HT26', 'Undervisning')])
    logListMock.mockResolvedValue(
      page<LogEntry>([
        { message: 'ett fel', severityLevel: 'Error', resourceType: 'Duty', resourceId: 'd1' },
      ]),
    )
    const { root } = await mountAt('d1')

    // The ordered inventory is the tripwire: an id that moves, vanishes or appears shows here.
    expect(testids(root)).toEqual([
      'delete',
      'edit',
      'activity-panel',
      `activity-row-${ACTIVITY_ID}`,
      'open-activity',
      'related-logs',
      'log-row',
      'related-logs-view-all',
    ])
    // Nothing is addressed by its SLOT.
    expect(testids(root).filter((id) => /-row-\d+$/.test(id))).toEqual([])
  })

  it('scopes the taught-activity row through its panel, deep-linking to the activity', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    serveActivities([activity(ACTIVITY_ID, 'Matematik NA21 HT26')])
    const { root } = await mountAt('d1')

    // `testid()` throws unless exactly one element answers: the uniqueness assertion.
    const activities = testid(root, 'activity-panel')
    expect(testids(activities)).toEqual([`activity-row-${ACTIVITY_ID}`, 'open-activity'])
    expect(testid(activities, 'open-activity').getAttribute('href')).toBe(
      `/activities/${ACTIVITY_ID}`,
    )
    expect(text(testid(activities, `activity-row-${ACTIVITY_ID}`))).toContain('Matematik NA21 HT26')
  })

  it('drives the edit action through its id', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1' }))
    const { root } = await mountAt('d1')

    // The id names the screen's ONE primary.
    expect(testid(root, 'edit').classList).toContain('app-button--primary')
    await click(testid(root, 'edit'))
    expect(router.url).toBe('/duties/d1/edit')
  })

  it('names the back action, and only it, in the not-found state', async () => {
    getMock.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: 'Saknas.' }))
    const { root } = await mountAt('missing')

    // `back` lives in a branch the loaded header can never share.
    expect(testids(root)).toEqual(['back'])
    await click(testid(root, 'back'))
    expect(router.url).toBe('/duties')
  })

  it('keeps the trigger unambiguous with the dialog it opened on screen', async () => {
    getMock.mockResolvedValue(duty({ id: 'd1', dutyRole: 'Lärare' }))
    const { root } = await mountAt('d1')

    await click(testid(root, 'delete'))

    // The trigger is `delete` and the gate's own buttons `delete-dialog-confirm` /
    // `delete-dialog-cancel`, so both are addressable at once.
    expect(testid(root, 'delete').classList).toContain('app-button--secondary')

    // Reached through <body>, then scoped to the dialog's own content element.
    const dialog = testid(body, 'delete-dialog')
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    // The typed gate is armed by id.
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(true)
    await setValue(testid(dialog, 'delete-confirmation'), 'Lärare')
    expect(testid<HTMLButtonElement>(dialog, 'delete-dialog-confirm').disabled).toBe(false)
  })
})

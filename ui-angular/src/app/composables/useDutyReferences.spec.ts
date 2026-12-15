import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest'
import { ApiError, organisations, persons } from '@/api'
import type { Duty, ListResponse, Organisation, Person } from '@/api'
import { useDutyReferences } from '@/composables'

// Only the two lookup endpoints matter here — this composable never fetches duties
// itself, it only enriches the rows a caller already holds. Spied on the exported
// clients (`vi.mock('@/api')` is ignored by the Angular test builder); each spy starts
// out returning `undefined`, as the Vue spec's bare `vi.fn()` did.
let personLookupMock: MockInstance<typeof persons.lookup>
let orgLookupMock: MockInstance<typeof organisations.lookup>

/** `@vue/test-utils`' flushPromises: one macrotask hop drains pending microtasks. */
const flushPromises = () => new Promise<void>((resolve) => setTimeout(resolve))

function page<T>(data: T[]): ListResponse<T> {
  return { data, pageToken: null }
}

function person(id: string, givenName: string, familyName: string): Person {
  return {
    id,
    givenName,
    familyName,
    civicNo: { value: '20120101-2380', nationality: 'SE' },
    eduPersonPrincipalNames: [`${id}@skola.se`],
  }
}

function organisation(id: string, displayName: string): Organisation {
  return { id, displayName, schoolUnitCode: `SU-${id}` }
}

/** A duty referencing the given ids; `personId` omitted = an unassigned duty. */
function duty(id: string, personId: string | undefined, organisationId: string): Duty {
  return {
    id,
    ...(personId ? { person: { id: personId } } : {}),
    dutyAt: { id: organisationId },
    dutyRole: 'Lärare',
  }
}

/** A promise whose settlement this test controls, to hold a lookup in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function serverError() {
  return new ApiError(500, { code: 'X', message: 'Serverfel.' })
}

beforeEach(() => {
  personLookupMock = vi.spyOn(persons, 'lookup').mockReturnValue(undefined as never)
  orgLookupMock = vi.spyOn(organisations, 'lookup').mockReturnValue(undefined as never)
})

describe('useDutyReferences (UC-DUT-01 batch reference resolution)', () => {
  // REGRESSION. `loading` used to be a flag cleared on the far side of a monotonic
  // stale-request guard, so a superseded resolve returned BEFORE clearing it and the
  // flag stranded true for the lifetime of the composable — which, now that the
  // pending predicates actually drive the cells, would mean permanent placeholders.
  it('clears loading when a resolve that asked for nothing runs while another is in flight', async () => {
    const refs = useDutyReferences()

    // Step 0 — one successful resolve, so p1 / org-1 enter the asked registry.
    personLookupMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))
    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.loading()).toBe(false)

    // Step 1 — a resolve with NEW ids, held in flight.
    const personGate = deferred<ListResponse<Person>>()
    const orgGate = deferred<ListResponse<Organisation>>()
    personLookupMock.mockReturnValue(personGate.promise)
    orgLookupMock.mockReturnValue(orgGate.promise)
    const outstanding = refs.resolve([duty('d2', 'p2', 'org-2')])
    await flushPromises()
    expect(refs.loading()).toBe(true)

    // Step 2 — a resolve whose every id is ALREADY resolved. It issues no request and
    // returns immediately, while step 1 is still outstanding. This is the call that
    // used to bump the request counter and thereby orphan step 1.
    await refs.resolve([duty('d3', 'p1', 'org-1')])
    expect(personLookupMock).toHaveBeenCalledTimes(2)
    expect(orgLookupMock).toHaveBeenCalledTimes(2)

    // Step 3 — step 1 settles. It must clear the flag it set.
    personGate.resolve(page([person('p2', 'Bertil', 'Berg')]))
    orgGate.resolve(page([organisation('org-2', 'Ny skola')]))
    await outstanding
    await flushPromises()

    expect(refs.loading()).toBe(false)
    // …and its results were APPLIED, not discarded: the maps are keyed by entity id
    // and merged, so a late result is purely additive and cannot mislabel anything.
    expect(refs.personLabel({ id: 'p2' })).toBe('Bertil Berg')
    expect(refs.organisationLabel({ id: 'org-2' })).toBe('Ny skola')
  })

  it('counts overlapping lookups, staying loading until the LAST one settles', async () => {
    const refs = useDutyReferences()
    const firstPerson = deferred<ListResponse<Person>>()
    const secondPerson = deferred<ListResponse<Person>>()
    orgLookupMock.mockResolvedValue(page([]))

    personLookupMock.mockReturnValueOnce(firstPerson.promise)
    const a = refs.resolve([duty('d1', 'p1', 'org-1')])
    await flushPromises()
    personLookupMock.mockReturnValueOnce(secondPerson.promise)
    const b = refs.resolve([duty('d2', 'p2', 'org-2')])
    await flushPromises()
    expect(refs.loading()).toBe(true)

    firstPerson.resolve(page([person('p1', 'Anna', 'Andersson')]))
    await a
    await flushPromises()
    // One still outstanding — a shared flag would have been cleared here.
    expect(refs.loading()).toBe(true)

    secondPerson.resolve(page([person('p2', 'Bertil', 'Berg')]))
    await b
    await flushPromises()
    expect(refs.loading()).toBe(false)
  })

  // REGRESSION. `failed` used to be reset at the top of every resolve, including one
  // that then early-returned having learned nothing — silently clearing the notice
  // while those ids were still unresolved.
  it('keeps the failure notice when a later resolve finds nothing new to ask about', async () => {
    const refs = useDutyReferences()
    personLookupMock.mockRejectedValue(serverError())
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))

    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(true)

    // org-1 is in the asked registry now; p1 is NOT, because a failed lookup records
    // nothing. So an unassigned duty at org-1 asks for nothing at all.
    await refs.resolve([duty('d2', undefined, 'org-1')])
    expect(refs.failed()).toBe(true)
  })

  it('clears the failure notice once a retry of the same type succeeds', async () => {
    const refs = useDutyReferences()
    personLookupMock.mockRejectedValueOnce(serverError())
    orgLookupMock.mockResolvedValue(page([organisation('org-1', 'Vasa skola')]))

    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(true)
    // A failed lookup records no asked ids, so p1 is retried for free on the next
    // resolve — no bookkeeping needed to make that happen.
    expect(refs.isPersonMissing({ id: 'p1' })).toBe(false)

    personLookupMock.mockResolvedValueOnce(page([person('p1', 'Anna', 'Andersson')]))
    await refs.resolve([duty('d2', 'p1', 'org-1')])

    expect(refs.failed()).toBe(false)
    expect(refs.personLabel({ id: 'p1' })).toBe('Anna Andersson')
  })

  // REGRESSION (UC-INF-17). The clears used to be unconditional, so a batch that was
  // EMPTY cleared its type's notice: `lookupOrganisations([])` returns `[]` without
  // issuing a request, which `Promise.allSettled` reports as `fulfilled`. lookupBatches'
  // early return only covers the pass where BOTH batches are empty, so a MIXED pass ran
  // the fulfilled branch for a type it never looked up — retracting a notice that was
  // still true while those rows still rendered without a name.
  it('keeps a live organisation notice through a persons-only mixed pass', async () => {
    const refs = useDutyReferences()

    // Page 1 — both lookups succeed, so org-1 enters the asked registry.
    personLookupMock.mockResolvedValueOnce(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValueOnce(page([organisation('org-1', 'Vasa skola')]))
    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(false)

    // Page 2 — the organisation lookup FAILS for org-2. A failed lookup records no
    // asked ids, so org-2 stays unresolved and the notice is true.
    personLookupMock.mockResolvedValueOnce(page([person('p2', 'Bertil', 'Berg')]))
    orgLookupMock.mockRejectedValueOnce(serverError())
    await refs.resolve([duty('d2', 'p2', 'org-2')])
    expect(refs.failed()).toBe(true)

    // Page 3 — a NEW person, but its only dutyAt is the already-asked org-1: the
    // organisation batch is empty while the person batch is not.
    personLookupMock.mockResolvedValueOnce(page([person('p3', 'Cecilia', 'Ceder')]))
    await refs.resolve([duty('d3', 'p3', 'org-1')])

    // No third organisations/lookup was issued, so nothing disproved the notice…
    expect(orgLookupMock).toHaveBeenCalledTimes(2)
    expect(refs.failed()).toBe(true)
    // …and the row it speaks for is still nameless, which is what makes it true.
    expect(refs.organisationLabel({ id: 'org-2' })).toBe('org-2')
    // The person half of the same pass still landed.
    expect(refs.personLabel({ id: 'p3' })).toBe('Cecilia Ceder')
  })

  it('keeps a live person notice through an organisations-only mixed pass', async () => {
    const refs = useDutyReferences()

    personLookupMock.mockResolvedValueOnce(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockResolvedValueOnce(page([organisation('org-1', 'Vasa skola')]))
    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(false)

    personLookupMock.mockRejectedValueOnce(serverError())
    orgLookupMock.mockResolvedValueOnce(page([organisation('org-2', 'Ny skola')]))
    await refs.resolve([duty('d2', 'p2', 'org-2')])
    expect(refs.failed()).toBe(true)

    // p1 is already asked about, so the person batch is empty; org-3 is new.
    orgLookupMock.mockResolvedValueOnce(page([organisation('org-3', 'Tredje skolan')]))
    await refs.resolve([duty('d3', 'p1', 'org-3')])

    expect(personLookupMock).toHaveBeenCalledTimes(2)
    expect(refs.failed()).toBe(true)
    expect(refs.personLabel({ id: 'p2' })).toBe('p2')
    expect(refs.organisationLabel({ id: 'org-3' })).toBe('Tredje skolan')
  })

  // The two dedicated entry points are the always-empty-batch callers: every
  // resolvePersons pass has an empty organisation batch by construction, so an
  // unconditional clear fired on EVERY call, not just on an unlucky page boundary.
  it('does not let resolvePersons clear an organisation notice it never looked up', async () => {
    const refs = useDutyReferences()
    personLookupMock.mockResolvedValueOnce(page([person('p1', 'Anna', 'Andersson')]))
    orgLookupMock.mockRejectedValueOnce(serverError())
    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(true)

    personLookupMock.mockResolvedValueOnce(page([person('p2', 'Bertil', 'Berg')]))
    await refs.resolvePersons([duty('d2', 'p2', 'org-1')])

    expect(orgLookupMock).toHaveBeenCalledTimes(1)
    expect(refs.failed()).toBe(true)
  })

  it('does not let resolveOrganisations clear a person notice it never looked up', async () => {
    const refs = useDutyReferences()
    personLookupMock.mockRejectedValueOnce(serverError())
    orgLookupMock.mockResolvedValueOnce(page([organisation('org-1', 'Vasa skola')]))
    await refs.resolve([duty('d1', 'p1', 'org-1')])
    expect(refs.failed()).toBe(true)

    orgLookupMock.mockResolvedValueOnce(page([organisation('org-2', 'Ny skola')]))
    await refs.resolveOrganisations([duty('d2', 'p1', 'org-2')])

    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(refs.failed()).toBe(true)
  })

  it('reports a reference the lookup was asked about but omitted as missing', async () => {
    const refs = useDutyReferences()
    personLookupMock.mockResolvedValue(page([]))
    orgLookupMock.mockResolvedValue(page([]))

    await refs.resolve([duty('d1', 'p-gone', 'org-gone')])

    expect(refs.isPersonMissing({ id: 'p-gone' })).toBe(true)
    expect(refs.isOrganisationMissing({ id: 'org-gone' })).toBe(true)
    // The label still falls back to the id, so nothing renders blank.
    expect(refs.personLabel({ id: 'p-gone' })).toBe('p-gone')
    // An id never asked about is not "missing".
    expect(refs.isPersonMissing({ id: 'p-never' })).toBe(false)
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  useReadinessScan,
  clearReadinessSnapshot,
  READINESS_ISSUE_PREVIEW,
  READINESS_LOOKUP_BOUND,
  READINESS_LOOKUP_CHUNK,
  READINESS_MAX_PAGES,
  READINESS_MAX_REQUESTS,
  READINESS_PAGE_SIZE,
  READINESS_PROBE_REQUESTS,
  READINESS_SCAN_BOUND,
} from '@/composables'
import type { Activity, Duty, Group, Organisation, Person } from '@/api'

// UC-X-02 — the bounded readiness scan (decision D4).
//
// This spec stubs `fetch`, NOT the resource clients, and that is the whole point: what this
// feature can be trusted to say depends on the exact query strings it puts on the wire, and
// mocking `@/api` would mock those away. It is the rule correction C3 left behind — assert
// the WIRE at the call site, because two self-consistent layer tests can still compose into
// a request the gateway rejects, or worse, one it silently answers with the whole collection
// (`RequestHelper.parseQueryOptions`' `default:` branch ignores unrecognised params).
//
// The view's rendering lives in DashboardView.spec.ts; everything here is about the requests
// and the four verdicts.

const BASE = '/api'

type Collection = 'organisations' | 'persons' | 'groups' | 'duties' | 'activities'

const COLLECTIONS: Collection[] = ['organisations', 'persons', 'groups', 'duties', 'activities']

/** One collection's fixture: the pages it will serve, in cursor order. */
interface Feed {
  pages: unknown[][]
  /** Every read of this collection throws (a dead endpoint, not an empty one). */
  fail?: boolean
}

let feeds: Record<Collection, Feed>
/** Which ids `POST /persons/lookup` resolves. Anything else is genuinely missing. */
let existingPersonIds: Set<string>
let lookupFails: boolean
/**
 * What the staleness probe finds: which collections report a change.
 *
 * No `deleted` any more. UC-INF-33 removed the probe's sixth request — `/deletedEntities`
 * is expose-only and answers 404 on this gateway (UC-INF-28) — so there is no tombstone
 * question left to fixture. What that COSTS is asserted instead (see the probe describe).
 */
let probe: { changed: Collection[]; fail: boolean }

const fetchMock = vi.fn()

function respond(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response
}

/**
 * Route one request to its fixture. Anything unexpected REJECTS loudly rather than
 * answering an empty page — a silently-served surprise endpoint is how a request-count
 * assertion stops meaning anything.
 */
function handle(url: string, init?: RequestInit): Promise<Response> {
  const [path, query = ''] = url.split('?')
  const params = new URLSearchParams(query)

  // Checked BEFORE the collections: `/api/persons/lookup` also starts with `/api/persons`.
  if (path === `${BASE}/persons/lookup`) {
    if (lookupFails) return Promise.reject(new Error('lookup down'))
    const body = JSON.parse(String(init?.body ?? '{}')) as { ids?: string[] }
    const found = (body.ids ?? []).filter((id) => existingPersonIds.has(id))
    return Promise.resolve(respond({ data: found.map((id) => person(id)), pageToken: null }))
  }

  const name = path.slice(BASE.length + 1) as Collection
  const feed = feeds[name]
  if (!feed) return Promise.reject(new Error(`unexpected fetch: ${url}`))

  // The staleness probe is the only read that carries a date param, so its shape is what
  // distinguishes it from a scan page (see `runProbe`).
  if (params.has('meta.modified.after')) {
    if (probe.fail) return Promise.reject(new Error('probe down'))
    const changed = probe.changed.includes(name)
    return Promise.resolve(respond({ data: changed ? [{ id: 'changed' }] : [], pageToken: null }))
  }

  if (feed.fail) return Promise.reject(new Error(`${name} down`))
  const token = params.get('pageToken')
  const index = token === null ? 0 : Number(token.slice(token.lastIndexOf('-') + 1))
  const page = feed.pages[index] ?? []
  const more = index + 1 < feed.pages.length
  return Promise.resolve(
    respond({ data: page, pageToken: more ? `${name}-page-${index + 1}` : null }),
  )
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function organisation(id: string): Organisation {
  return { id, displayName: `Skola ${id}`, schoolUnitCode: `SU-${id}` }
}

function person(id: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    givenName: 'Anna',
    familyName: `Andersson ${id}`,
    eduPersonPrincipalNames: [`${id}@skola.se`],
    civicNo: { value: '197508121234' },
    ...overrides,
  }
}

function group(
  id: string,
  groupType: Group['groupType'] = 'Undervisning',
  memberIds: string[] = [],
): Group {
  return {
    id,
    displayName: `Grupp ${id}`,
    groupType,
    organisation: { id: 'org-1' },
    // ABSENT rather than [] for a group with no members: `groupMemberships` is optional on
    // a Group, so the scan must cope with the field simply not being there.
    groupMemberships: memberIds.length
      ? memberIds.map((personId) => ({ person: { id: personId } }))
      : undefined,
  }
}

function duty(id: string, personId?: string): Duty {
  return {
    id,
    // `person` is OPTIONAL on a Duty (§5) — a role with no holder is a real record and is
    // NOT a dangling reference.
    person: personId ? { id: personId } : undefined,
    dutyAt: { id: 'org-1' },
    dutyRole: 'Lärare',
  }
}

function activity(
  id: string,
  groupIds: string[],
  options: { parentActivity?: string; teacherDutyIds?: string[] } = {},
): Activity {
  return {
    id,
    displayName: `Aktivitet ${id}`,
    groups: groupIds.map((groupId) => ({ id: groupId })),
    organisation: { id: 'org-1' },
    parentActivity: options.parentActivity ? { id: options.parentActivity } : undefined,
    teachers: options.teacherDutyIds?.map((dutyId) => ({ duty: { id: dutyId } })),
  }
}

/** Serve exactly these single pages; every unnamed collection serves one empty page. */
function serve(overrides: Partial<Record<Collection, unknown[] | Feed>> = {}) {
  feeds = {
    organisations: { pages: [[]] },
    persons: { pages: [[]] },
    groups: { pages: [[]] },
    duties: { pages: [[]] },
    activities: { pages: [[]] },
  }
  for (const [name, value] of Object.entries(overrides)) {
    feeds[name as Collection] = Array.isArray(value) ? { pages: [value] } : (value as Feed)
  }
}

// ---------------------------------------------------------------------------
// Request inspection
// ---------------------------------------------------------------------------

function calls(): { url: string; method: string; body: string }[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: url as string,
    method: ((init as RequestInit | undefined)?.method ?? 'GET').toUpperCase(),
    body: String((init as RequestInit | undefined)?.body ?? ''),
  }))
}

function urls(): string[] {
  return calls().map((call) => call.url)
}

/** The query params of every GET to `path`, in call order, each as a whole param set. */
function paramSets(path: string): Record<string, string>[] {
  return urls()
    .filter((url) => url === `${BASE}${path}` || url.startsWith(`${BASE}${path}?`))
    .map((url) => Object.fromEntries(new URLSearchParams(url.split('?')[1] ?? '')))
}

function lookupBodies(): string[][] {
  return calls()
    .filter((call) => call.url === `${BASE}/persons/lookup`)
    .map((call) => (JSON.parse(call.body) as { ids: string[] }).ids)
}

async function scan() {
  const readiness = useReadinessScan()
  await readiness.ensureLoaded()
  return readiness
}

beforeEach(() => {
  clearReadinessSnapshot()
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string, init?: RequestInit) => handle(url, init))
  vi.stubGlobal('fetch', fetchMock)
  serve()
  existingPersonIds = new Set()
  lookupFails = false
  probe = { changed: [], fail: false }
})

afterEach(() => {
  clearReadinessSnapshot()
})

describe('useReadinessScan (UC-X-02) — the wire', () => {
  it("sends ONLY `limit` on each collection's first page — no sortkey, no member, no filter", async () => {
    await scan()

    for (const name of COLLECTIONS) {
      // A WHOLE param set, not a `toContain`: an extra param here is the failure mode, and
      // `sortkey` in particular is inert server-side (correction C2) so sending it would be
      // a request the gateway ignores while the code implies it sorted.
      expect(paramSets(`/${name}`)).toEqual([{ limit: String(READINESS_PAGE_SIZE) }])
    }
    // `member` appears NOWHERE in src/main/resources/openapi/ingest/openapi/openapi.yml
    // (correction C4) and would be silently ignored, returning every activity in the system.
    for (const url of urls()) {
      expect(url).not.toContain('sortkey')
      expect(url).not.toContain('member=')
      expect(url).not.toContain('organisation=')
    }
  })

  it('sends ONLY `{pageToken}` on a token-bearing page (correction C1)', async () => {
    serve({ groups: { pages: [[group('g1')], [group('g2')], [group('g3')]] } })

    await scan()

    // A filter or limit sent alongside a token does not 400 — `queryParamsValid` rejects a
    // token only alongside the DATE params — it silently OVERRIDES the token's own encoded
    // query in `parseQueryOptions`, corrupting pagination instead of erroring.
    expect(paramSets('/groups')).toEqual([
      { limit: String(READINESS_PAGE_SIZE) },
      { pageToken: 'groups-page-1' },
      { pageToken: 'groups-page-2' },
    ])
  })

  it('issues one POST /persons/lookup per batch, never one per reference (REQ-API-01/03)', async () => {
    // 3 duties and 2 memberships pointing at 5 DISTINCT persons the scan never saw.
    serve({
      duties: [duty('d1', 'x1'), duty('d2', 'x2'), duty('d3', 'x3')],
      groups: [group('g1', 'Klass', ['x4', 'x5'])],
    })
    existingPersonIds = new Set(['x1', 'x2', 'x3', 'x4', 'x5'])

    await scan()

    const bodies = lookupBodies()
    expect(bodies).toHaveLength(1)
    expect([...bodies[0]].sort()).toEqual(['x1', 'x2', 'x3', 'x4', 'x5'])
  })
})

describe('useReadinessScan (UC-X-02) — the bound and its cost', () => {
  it('stops after READINESS_MAX_PAGES and reports the collection as truncated', async () => {
    // Ten pages on offer; the scan must take four and say it did not finish.
    serve({ groups: { pages: Array.from({ length: 10 }, (_, i) => [group(`g${i}`)]) } })

    const { snapshot } = await scan()

    expect(paramSets('/groups')).toHaveLength(READINESS_MAX_PAGES)
    expect(snapshot()?.counts.groups.truncated).toBe(true)
    expect(snapshot()?.counts.groups.examined).toBe(READINESS_MAX_PAGES)
  })

  it('reports a collection it read to the end as NOT truncated', async () => {
    serve({ groups: { pages: [[group('g1')], [group('g2')]] } })

    const { snapshot } = await scan()

    expect(snapshot()?.counts.groups.truncated).toBe(false)
    expect(snapshot()?.counts.groups.examined).toBe(2)
  })

  it('costs at most READINESS_MAX_REQUESTS requests — the price of the DEFAULT route', async () => {
    // The worst case, built deliberately: every collection has more pages than the bound,
    // AND more distinct unverified person references than the lookup cap allows.
    const paged = (make: (page: number, index: number) => unknown, perPage: number) => ({
      pages: Array.from({ length: READINESS_MAX_PAGES + 1 }, (_, page) =>
        Array.from({ length: perPage }, (_, index) => make(page, index)),
      ),
    })
    serve({
      organisations: paged((p, i) => organisation(`o${p}-${i}`), 1),
      persons: paged((p, i) => person(`p${p}-${i}`), 1),
      // 4 × 100 duties → 400 references, and 4 × 100 groups × 2 members → 800 more.
      duties: paged((p, i) => duty(`d${p}-${i}`, `ghost-d${p}-${i}`), 100),
      groups: paged(
        (p, i) => group(`g${p}-${i}`, 'Klass', [`ghost-ga${p}-${i}`, `ghost-gb${p}-${i}`]),
        100,
      ),
      activities: paged((p, i) => activity(`a${p}-${i}`, ['g0-0']), 1),
    })

    const { snapshot } = await scan()

    // 5 collections × 4 pages = 20 GETs, plus the 5 lookup batches the cap allows.
    expect(READINESS_MAX_REQUESTS).toBe(25)
    expect(fetchMock).toHaveBeenCalledTimes(READINESS_MAX_REQUESTS)
    expect(lookupBodies()).toHaveLength(READINESS_MAX_REQUESTS - 5 * READINESS_MAX_PAGES)
    for (const ids of lookupBodies()) expect(ids).toHaveLength(READINESS_LOOKUP_CHUNK)
    // 1200 distinct candidates, 1000 asked about: the flag under-reports and says so.
    expect(READINESS_LOOKUP_BOUND).toBe(1000)
    expect(snapshot()?.danglingPersonReferences.partial).toBe(true)
    expect(snapshot()?.danglingPersonReferences.capped).toBe(true)
  })

  it('blames the id cap on the CAP, not on a collection it read to the end', async () => {
    // Everything is read to the end, and there are still more references than the cap. The
    // caveat must not say "the persons were not read to the end" — they were. (The stub is
    // not obliged to honour `limit`; only the reference count matters here.)
    serve({
      persons: [person('p1')],
      duties: Array.from({ length: READINESS_LOOKUP_BOUND + 1 }, (_, i) =>
        duty(`d${i}`, `ghost-${i}`),
      ),
    })

    const { snapshot } = await scan()

    const flag = snapshot()?.danglingPersonReferences
    expect(snapshot()?.counts.persons.truncated).toBe(false)
    expect(snapshot()?.counts.duties.truncated).toBe(false)
    expect(flag?.capped).toBe(true)
    // The collection-truncation caveat has NO cause to name, so it is not rendered at all.
    expect(flag?.causes).toEqual([])
  })

  it('spends ZERO lookup requests when the person scan already proved every reference', async () => {
    serve({
      persons: [person('p1'), person('p2')],
      duties: [duty('d1', 'p1')],
      groups: [group('g1', 'Klass', ['p2'])],
    })

    await scan()

    expect(lookupBodies()).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('exposes the bound as records, for the sentence the UI shows', () => {
    expect(READINESS_SCAN_BOUND).toBe(READINESS_PAGE_SIZE * READINESS_MAX_PAGES)
    expect(READINESS_SCAN_BOUND).toBe(400)
  })
})

describe('useReadinessScan (UC-X-02) — flag (a) teaching groups with no linked test activity', () => {
  it('flags only Undervisning groups, never class/test/staff/department/mentor/schedule/other', async () => {
    serve({
      groups: [
        group('provgrupp', 'Provgrupp'),
        group('undervisning', 'Undervisning'),
        group('klass', 'Klass'),
        group('mentor', 'Mentor'),
        group('schema', 'Schema'),
        group('avdelning', 'Avdelning'),
        group('personal', 'Personalgrupp'),
        group('ovrigt', 'Övrigt'),
      ],
    })

    const { snapshot } = await scan()

    // The population rule, asserted as the whole answer: seven of the eight types are NOISE
    // (a list of bogus issues is worse than no list), so they must not appear at all.
    expect(snapshot()?.groupsWithoutTestActivity.items.map((item) => item.id)).toEqual([
      'undervisning',
    ])
  })

  it('counts a group as covered when an activity referencing it carries a parentActivity', async () => {
    serve({
      groups: [group('linked', 'Undervisning'), group('unlinked', 'Undervisning')],
      activities: [
        activity('a1', ['linked'], { parentActivity: 'skolverket-uuid' }),
        // An activity WITHOUT a parentActivity does not cover its group: that field is the
        // whole of decision D3's test binding.
        activity('a2', ['unlinked']),
      ],
    })

    const { snapshot } = await scan()

    expect(snapshot()?.groupsWithoutTestActivity.items.map((item) => item.id)).toEqual(['unlinked'])
  })
})

describe('useReadinessScan (UC-X-02) — flag (b) activities with no teacher', () => {
  it('flags an activity with an absent or empty teachers[] only', async () => {
    serve({
      activities: [
        activity('absent', ['g1']),
        activity('empty', ['g1'], { teacherDutyIds: [] }),
        activity('taught', ['g1'], { teacherDutyIds: ['d1'] }),
      ],
    })

    const { snapshot } = await scan()

    expect(snapshot()?.activitiesWithoutTeacher.items.map((item) => item.id)).toEqual([
      'absent',
      'empty',
    ])
  })
})

describe('useReadinessScan (UC-X-02) — flag (c) no enrolment and no duty', () => {
  it('spares anyone with an active enrolment or a duty, and counts a cancelled enrolment as none', async () => {
    serve({
      persons: [
        person('enrolled', { enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR' }] }),
        person('cancelled', {
          enrolments: [{ enroledAt: { id: 'org-1' }, schoolType: 'GR', cancelled: true }],
        }),
        person('staff'),
        person('neither'),
      ],
      // A Person carries no student/staff distinction, so a held duty is what makes someone
      // staff — the rule that keeps this flag from listing the whole payroll.
      duties: [duty('d1', 'staff')],
    })

    const { snapshot } = await scan()

    expect(snapshot()?.personsWithoutEnrolmentOrDuty.items.map((item) => item.id)).toEqual([
      'cancelled',
      'neither',
    ])
  })
})

describe('useReadinessScan (UC-X-02) — flag (d) dangling person references', () => {
  it('stays exact when the PERSON scan was truncated: lookup decides, not the scan', async () => {
    // The person scan stops after its bound and never sees `unscanned-alive`. A set
    // difference against the scan would report it missing — the false-positive machine
    // decision D4 warns about. The lookup resolves it, so only the real ghost is flagged.
    serve({
      persons: {
        pages: Array.from({ length: READINESS_MAX_PAGES + 2 }, (_, i) => [person(`p${i}`)]),
      },
      duties: [duty('d-alive', 'unscanned-alive'), duty('d-ghost', 'ghost')],
      groups: [group('g1', 'Klass', ['unscanned-alive', 'ghost'])],
    })
    existingPersonIds = new Set(['unscanned-alive'])

    const { snapshot } = await scan()

    expect(snapshot()?.counts.persons.truncated).toBe(true)
    const flagged = snapshot()?.danglingPersonReferences.items ?? []
    expect(flagged.map((item) => item.personId)).toEqual(['ghost', 'ghost'])
    expect(flagged.map((item) => item.kind)).toEqual(['duty', 'group'])
    // The verdict is exact, so nothing is withheld and nothing under-reported.
    expect(snapshot()?.danglingPersonReferences.withheld).toBeNull()
    expect(snapshot()?.danglingPersonReferences.partial).toBe(false)
  })

  it('ignores a duty with no holder — an absent person is not a dangling reference', async () => {
    serve({ duties: [duty('d1')] })

    const { snapshot } = await scan()

    expect(lookupBodies()).toEqual([])
    expect(snapshot()?.danglingPersonReferences.items).toEqual([])
  })

  it('withholds the flag when the lookup fails — never treats unanswered as missing', async () => {
    serve({ duties: [duty('d1', 'ghost')] })
    lookupFails = true

    const { snapshot } = await scan()

    expect(snapshot()?.danglingPersonReferences.withheld).toBe('failed')
    expect(snapshot()?.danglingPersonReferences.items).toEqual([])
  })
})

describe('useReadinessScan (UC-X-02) — truncation and failure discipline', () => {
  it('SUPPRESSES flag (a) when /activities was truncated, because it would accuse covered groups', async () => {
    serve({
      groups: [group('g1', 'Undervisning')],
      activities: {
        pages: Array.from({ length: READINESS_MAX_PAGES + 1 }, (_, i) => [
          activity(`a${i}`, ['gx']),
        ]),
      },
    })

    const { snapshot } = await scan()

    expect(snapshot()?.groupsWithoutTestActivity.withheld).toBe('falsePositives')
    expect(snapshot()?.groupsWithoutTestActivity.items).toEqual([])
    expect(snapshot()?.groupsWithoutTestActivity.causes).toEqual(['activities'])
    // (b) reads the same truncated collection but can only UNDER-report, so it still shows.
    expect(snapshot()?.activitiesWithoutTeacher.withheld).toBeNull()
    expect(snapshot()?.activitiesWithoutTeacher.partial).toBe(true)
  })

  it('SUPPRESSES flag (c) when /duties was truncated, because it would list staff as pupils', async () => {
    serve({
      persons: [person('p1')],
      duties: {
        pages: Array.from({ length: READINESS_MAX_PAGES + 1 }, (_, i) => [duty(`d${i}`, 'p1')]),
      },
    })

    const { snapshot } = await scan()

    expect(snapshot()?.personsWithoutEnrolmentOrDuty.withheld).toBe('falsePositives')
    expect(snapshot()?.personsWithoutEnrolmentOrDuty.causes).toEqual(['duties'])
  })

  it('marks flag (a) partial — not suppressed — when only /groups was truncated', async () => {
    serve({
      groups: {
        pages: Array.from({ length: READINESS_MAX_PAGES + 1 }, (_, i) => [
          group(`g${i}`, 'Undervisning'),
        ]),
      },
    })

    const { snapshot } = await scan()

    expect(snapshot()?.groupsWithoutTestActivity.withheld).toBeNull()
    expect(snapshot()?.groupsWithoutTestActivity.partial).toBe(true)
    expect(snapshot()?.groupsWithoutTestActivity.items).toHaveLength(READINESS_MAX_PAGES)
  })

  it('degrades a failed collection to `failed` — never to zero issues', async () => {
    serve({
      groups: [group('g1', 'Undervisning')],
      persons: [person('p1')],
      activities: { pages: [], fail: true },
    })

    const { snapshot } = await scan()

    expect(snapshot()?.counts.activities.failed).toBe(true)
    expect(snapshot()?.counts.activities.examined).toBe(0)
    // Both flags that read /activities say "unknown", not "none".
    expect(snapshot()?.groupsWithoutTestActivity.withheld).toBe('failed')
    expect(snapshot()?.activitiesWithoutTeacher.withheld).toBe('failed')
    // The independent flags still work: one dead endpoint does not blank the page.
    expect(snapshot()?.personsWithoutEnrolmentOrDuty.withheld).toBeNull()
    expect(snapshot()?.personsWithoutEnrolmentOrDuty.items.map((item) => item.id)).toEqual(['p1'])
  })

  it('discards a partially-read collection rather than passing it off as a small one', async () => {
    // Page one succeeds, page two throws. Keeping page one would make a half-read
    // collection look complete to every flag consuming it.
    let served = 0
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith(`${BASE}/groups`)) {
        served += 1
        if (served > 1) return Promise.reject(new Error('groups died mid-scan'))
        return Promise.resolve(
          respond({ data: [group('g1', 'Klass')], pageToken: 'groups-page-1' }),
        )
      }
      return handle(url, init)
    })

    const { snapshot } = await scan()

    expect(snapshot()?.counts.groups.failed).toBe(true)
    expect(snapshot()?.counts.groups.examined).toBe(0)
    expect(snapshot()?.counts.groups.truncated).toBe(false)
  })
})

describe('useReadinessScan (UC-X-02) — the session cache and the staleness probe', () => {
  it('does not re-scan on a revisit: it asks 5 cheap questions instead', async () => {
    serve({ groups: [group('g1', 'Klass')] })
    const readiness = await scan()
    const first = readiness.snapshot()
    fetchMock.mockClear()

    await readiness.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(READINESS_PROBE_REQUESTS)
    // Was 6 until UC-INF-33 dropped the `/deletedEntities` question.
    expect(READINESS_PROBE_REQUESTS).toBe(5)
    // The cached snapshot is the SAME object — nothing was recomputed.
    expect(readiness.snapshot()).toBe(first)
  })

  it('probes with limit=1 + a FULL RFC 3339 instant, and asks nothing else', async () => {
    const readiness = await scan()
    const startedAt = readiness.snapshot()?.startedAt as Date
    fetchMock.mockClear()

    await readiness.ensureLoaded()

    // Correction C3: the four `meta.*` names are wire values
    // `RequestHelper.parseQueryOptions` runs `OffsetDateTime.parse` on — a bare
    // `YYYY-MM-DD` is a 400. Asserting the VALUE, not just that the param was sent.
    const expected = startedAt.toISOString()
    expect(expected).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    for (const name of COLLECTIONS) {
      expect(paramSets(`/${name}`)).toEqual([{ limit: '1', 'meta.modified.after': expected }])
    }
    // UC-INF-33: the five collection questions are now the WHOLE probe. `/deletedEntities`
    // used to be a sixth — it is expose-only and answers 404 here (UC-INF-28), so it was
    // costing a request to learn nothing. Asserted as an exhaustive URL set rather than a
    // count, because a re-added request is the regression this pins.
    const paths = new Set(urls().map((url) => url.split('?')[0]))
    expect([...paths].sort()).toEqual(COLLECTIONS.map((name) => `${BASE}/${name}`).sort())
  })

  it('reports `stale` when any collection reports a change', async () => {
    const readiness = await scan()
    expect(readiness.staleness()).toBe('fresh')

    probe.changed = ['persons']
    await readiness.ensureLoaded()

    expect(readiness.staleness()).toBe('stale')
  })

  // UC-INF-33 — the probe's blind spot, pinned. It used to answer `fresh` here, on the
  // strength of a sixth `/deletedEntities` request that no longer exists (and that this
  // gateway 404s anyway, UC-INF-28). Without it a probe finding no MODIFICATION cannot
  // conclude that nothing happened: a deletion never appears in a `meta.modified` query.
  // So the negative answer is its own weaker state, which the dashboard words explicitly.
  it('reports `unchanged` — never `fresh` — when the probe finds no modification', async () => {
    const readiness = await scan()
    // A completed scan IS the current state, and that is the only thing that earns `fresh`.
    expect(readiness.staleness()).toBe('fresh')

    await readiness.ensureLoaded()

    expect(readiness.staleness()).toBe('unchanged')
  })

  it('reports `unknown` — never `unchanged` — when the probe itself fails', async () => {
    const readiness = await scan()

    probe.fail = true
    await readiness.ensureLoaded()

    expect(readiness.staleness()).toBe('unknown')
  })

  it('re-scans on the explicit refresh, and only then', async () => {
    serve({ groups: [group('g1', 'Klass')] })
    const readiness = await scan()
    fetchMock.mockClear()

    await readiness.refresh()

    expect(paramSets('/groups')).toEqual([{ limit: String(READINESS_PAGE_SIZE) }])
    expect(readiness.staleness()).toBe('fresh')
  })

  it('serves two concurrent callers from ONE scan (the shell can mount a view twice)', async () => {
    serve({ groups: [group('g1', 'Klass')] })
    const readiness = useReadinessScan()

    await Promise.all([readiness.ensureLoaded(), readiness.ensureLoaded()])

    expect(fetchMock).toHaveBeenCalledTimes(5)
  })
})

describe('useReadinessScan (UC-X-02) — no side effect at import', () => {
  it('issues nothing until something asks', () => {
    // The landing route's scan must be opt-in for the same reason `useErrorInbox`'s poll is:
    // importing the module from the shell would make every shell test pay twenty requests.
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useReadinessScan().snapshot()).toBeNull()
  })

  it('states the preview cut as a number the UI can quote', () => {
    expect(READINESS_ISSUE_PREVIEW).toBe(10)
  })
})

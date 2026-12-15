import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router } from '@angular/router'
import { describe, it, expect } from 'vitest'
import { resourceLink } from '@/utils/resourceLink'
import type { EndPoint, LogEntry } from '@/api'

// The shared deep-link helper behind UC-INF-43 (the extraction) and UC-INF-58 (the defect
// the extraction exists to fix once instead of twice), pulled out of the byte-identical
// copies in src/views/monitoring/log-list-view.ts and src/components/shell/error-inbox-badge.ts.
//
// Both consumers' specs (tests/LogListView.spec.ts, tests/ErrorInbox.spec.ts) assert the
// same behaviour THROUGH the rendered surface, which is where the old crash actually hurt —
// a thrown resolve during render took out the row, and in the inbox the whole panel. These
// are the unit-level statements of the same properties, plus the one thing no DOM assertion
// can state: that the helper returns NULL rather than a shape the router rejects.
const ENTITY_ROUTES: Record<EndPoint, string> = {
  Activity: '/activities/x-1',
  Duty: '/duties/x-1',
  Group: '/groups/x-1',
  Organisation: '/organisations/x-1',
  Person: '/persons/x-1',
}

@Component({ template: '' })
class Stub {}

/** The five detail routes, mirroring src/app/app.routes.ts. */
function makeRouter(): Router {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'activities/:id', component: Stub },
        { path: 'duties/:id', component: Stub },
        { path: 'groups/:id', component: Stub },
        { path: 'organisations/:id', component: Stub },
        { path: 'persons/:id', component: Stub },
      ]),
    ],
  })
  return TestBed.inject(Router)
}

function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return { message: 'Provisionering klar', severityLevel: 'Info', ...overrides }
}

describe('resourceLink (UC-INF-43 shared route map / UC-INF-58 unroutable resourceType)', () => {
  // The exhaustiveness half of the map, asserted through a real router: every EndPoint
  // literal names a route that RESOLVES, so the business rule's "deep-link where possible"
  // is not a partial map. A sixth literal added to `EndPoint` fails to compile in
  // src/utils/resourceLink.ts before it can reach this test.
  it('resolves a real path for every EndPoint the contract declares', async () => {
    const router = makeRouter()

    for (const [resourceType, path] of Object.entries(ENTITY_ROUTES)) {
      const link = resourceLink(
        entry({ resourceType: resourceType as EndPoint, resourceId: 'x-1' }),
      )
      expect(link).not.toBeNull()
      expect(router.serializeUrl(router.createUrlTree(link!))).toBe(path)
      // …and the path is one a declared route MATCHES, not merely a well-formed URL.
      expect(await router.navigateByUrl(path)).toBe(true)
    }
  })

  // The three no-link cases. All three are ORDINARY records — both fields are optional in
  // the contract — and all three render as text at the call sites.
  it('returns null when either half of the resource is missing', () => {
    // Neither half: nothing to link and nothing to show.
    expect(resourceLink(entry())).toBeNull()
    // An id with no type: any of the five entity types could own it.
    expect(resourceLink(entry({ resourceId: 'orphan-1' }))).toBeNull()
    // A type with no id: names a kind, not a record.
    expect(resourceLink(entry({ resourceType: 'Group' }))).toBeNull()
  })

  // UC-INF-58 itself. `resourceType` has NO `enum` in
  // src/main/resources/schema/log.schema.json (`"type": ["string", "null"]`), so the value
  // space is unbounded by contract — and since UC-INF-61 src/api/types.ts SAYS SO, typing the
  // field as a plain `string`.
  //
  // This case therefore needs NO CAST to reach any more, and that absence is the point: an
  // unlisted value is now ordinary well-typed input, so the `undefined` the lookup can return
  // is a branch the compiler checks rather than one it reports as impossible. A cast here
  // would be a no-op that implied the field is narrower than it is. The closed `EndPoint`
  // union survives only where the value is APP-supplied — `ENTITY_ROUTES` above, and the
  // `satisfies` clause on `DETAIL_ROUTE` in src/utils/resourceLink.ts.
  it('returns null for a resourceType no route serves, even with an id present', () => {
    const link = resourceLink(
      entry({
        resourceType: 'Subscription',
        resourceId: 'sub-1',
      }),
    )

    expect(link).toBeNull()
  })

  // Not in the Vue suite (found in review): the table is a plain object, so a wire value that
  // names an inherited property found a FUNCTION and passed the truthiness check.
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'returns null for the inherited property name %s',
    (resourceType) => {
      expect(resourceLink(entry({ resourceType, resourceId: 'x-1' }))).toBeNull()
    },
  )

  // WHY THAT HAS TO BE NULL AND NOT A COMMAND WITH A HOLE IN IT — re-expressed for the
  // Angular router (the Vue title is kept, D12). The old hazard was vue-router THROWING on
  // `{ name: undefined }` during render. The Angular equivalent of a lookup miss is the
  // command array `[undefined, id]`: `router.navigate` THROWS on it (NG04008, measured),
  // while `routerLink` builds its tree without that check and would render a bogus href
  // instead — a silent dead link, which is no better. Returning null keeps both callers on
  // the text path. Pinned so the claim cannot go stale under a router upgrade.
  it('is guarding a router that THROWS on a nameless target, not one that degrades', () => {
    const router = makeRouter()

    expect(() => router.navigate([undefined, 'sub-1'])).toThrow(/undefined segment/)
  })
})

// ONE looked-up reference type: the id-keyed cache, the asked-registry and the
// failure flag that a batch-lookup screen needs per referenced entity (UC-INF-48).
//
// LIFTED, NOT WRITTEN. This is `useActivityReferences`' file-local helper moved out with
// the same signature and the same behaviour, line for line — two comment sentences are
// re-pointed because the code no longer sits inside the activities composable, and
// nothing else changed — because a SECOND
// consumer appeared: `useOrganisationNames`, which resolves the organisation
// reference on the group detail screen and the `enroledAt` references on the person
// detail screen (both of which used to render a raw UUID whenever the server had
// embedded no `displayName`, which on ingest is the usual case — REQ-BE-02).
// Extracting on the second consumer is the same call `utils/rowKey.ts` (UC-INF-16)
// and `composables/useMultiReferenceEditor.ts` (UC-INF-11) made; keeping it file-local
// would have meant a THIRD hand-written copy of the batch-and-cache bookkeeping, and
// the divergence UC-INF-48 exists to remove started as exactly that kind of copy.
//
// Deliberately NOT a `useX` composable: it takes no i18n, touches no route and reads
// no component state, so it composes inside another composable OR inside a view, and
// can be unit-tested without mounting anything (the `personSearch.ts` shape).
//
// ⚠ CONTRACT FACTS the code below depends on (unchanged from the activities header):
//   - reference `displayName`s are usually ABSENT on ingest (`expandReferenceNames`
//     is accepted but its handling is DEFERRED server-side, REQ-BE-02), so binding
//     the embedded references alone renders UUIDs. These lookups are the real path;
//     `expandReferenceNames=true` is deliberately sent NOWHERE;
//   - the lookup response is UNPAGED (`{data:[…]}`, no `pageToken`), so ONE call
//     returns the whole batch: the ids are deliberately NOT chunked and there is no
//     page loop;
//   - the server merges + de-duplicates by id and SILENTLY OMITS ids it cannot
//     resolve, so the result is NOT 1:1 with the request (see `isMissing`);
//   - only §7.1 standard params may be sent (REQ-API-00) — `{ids}` is the documented
//     body and no query param is needed.

import { signal } from '@angular/core'
import type { ListResponse } from '@/api'

export function referenceSlot<T extends { id: string }>(
  lookup: (ids: string[]) => Promise<ListResponse<T>>,
) {
  const byId = signal<Record<string, T>>({})
  /**
   * Ids a SUCCESSFUL lookup has already asked about. This is what scopes the call
   * count to a PAGE rather than to a row: `pending()` keeps only ids never asked
   * about, so "load more" looks up the NEW page's ids and nothing else, and a
   * re-query (filter/sort change) never re-asks about an id it already holds.
   *
   * Deliberately the ASKED set, not the RESOLVED set: the endpoint omits ids it
   * cannot resolve, and an omitted id must neither be re-requested by every later
   * page nor pass for an ordinary reference (see `isMissing`).
   */
  const asked = signal<Set<string>>(new Set())
  const failed = signal(false)

  /** Distinct, defined ids in this batch that no SUCCESSFUL lookup asked about yet. */
  function pending(ids: (string | undefined)[]): string[] {
    const distinct = new Set(ids.filter((id): id is string => Boolean(id)))
    return [...distinct].filter((id) => !asked().has(id))
  }

  /**
   * ONE batch lookup for `ids`. Returns the records the server sent — the activities
   * caller chains its persons hop off the duties it gets back — or null when the batch
   * issued no request or the lookup FAILED.
   *
   * An EMPTY batch returns WITHOUT touching the failure flag: a call that issues no
   * request learns nothing, so it must not clear a notice that is still true. It is
   * also what keeps a page with nothing to resolve at ZERO calls.
   */
  async function fetch(ids: string[]): Promise<T[] | null> {
    if (ids.length === 0) return null
    try {
      const page = await lookup(ids)
      const merged: Record<string, T> = { ...byId() }
      for (const item of page.data) merged[item.id] = item
      byId.set(merged)
      asked.set(new Set([...asked(), ...ids]))
      failed.set(false)
      return page.data
    } catch {
      // DECISION: no `presentError` here, so NO error toast — the same call
      // useDutyReferences and the UC-GRP-06 roster make. This is secondary
      // enrichment: the rows/chips are already on screen with working links, so a
      // toast would overstate a degraded read and pull attention off a page that
      // still works. The quiet inline notice says what is missing (REQ-UX-06).
      //
      // Ids from a FAILED lookup are NOT recorded as asked, so the next pass
      // retries them for free.
      failed.set(true)
      return null
    }
  }

  /**
   * A reference the lookup was asked about but did not return — the record is gone
   * (deleted), since the endpoint silently omits ids it cannot resolve. Marked
   * explicitly so a dangling reference never passes for an ordinary one.
   *
   * Deliberately narrow: a FAILED lookup says nothing about any individual id (the
   * page-level notice covers that), and a reference never asked about is not
   * "missing".
   */
  function isMissing(id: string): boolean {
    return asked().has(id) && !byId()[id]
  }

  return { byId, failed, pending, fetch, isMissing }
}

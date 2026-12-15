// Organisation-reference NAMES for a detail screen (UC-INF-48).
//
// WHY IT EXISTS. Two screens held an organisation reference and labelled it
// EMBEDDED-ONLY — `reference.displayName || reference.id`:
//   - views/groups/group-detail-view.ts — the `organisation` chip;
//   - views/persons/person-detail-view.ts — every enrolment's `enroledAt` (the row
//     link and the cancel confirm's body).
// On the ingest gateway that rule renders a UUID for a normally-written record:
// `expandReferenceNames` is accepted but its handling is DEFERRED server-side
// (REQ-BE-02), so a reference minted by an ingest write carries an `id` and nothing
// else. A group whose organisation reference had no `displayName` really did read
// `11111111-1111-4111-8111-111111111111` where "Lindgrenskolan" belongs, and the
// records that happened to carry a `displayName` hid it.
//
// So these screens now use the SAME precedence the list/detail composables document
// (`useDutyReferences`, `useActivityReferences`) — lookup first — and it is a shared
// function rather than a third hand-written copy, because the divergence being fixed
// here started as exactly that. The batch-and-cache bookkeeping is
// `composables/referenceSlot.ts`, lifted out of `useActivityReferences` for this.
//
// ⚠ THE CALL BUDGET, which is the whole reason this is a batch and not a fetch per
// chip (REQ-API-01/03): `resolve` issues AT MOST ONE `POST /organisations/lookup`,
// carrying every distinct unresolved id it was handed. One reference or twenty
// enrolments, the count is the same — and a screen with nothing new to ask about
// (no references, or ids an earlier pass already asked about) issues NONE, because
// `referenceSlot.fetch` returns early on an empty batch. There is deliberately no
// per-reference call anywhere in this file, and adding one would break the pages'
// stated budget rather than merely slow them down.
//
// WHY `failed` IS HERE AND A PENDING FLAG IS NOT (D27). Both states end at step 3 of
// the precedence — the raw id — but they are not symmetric, so only one of them earns a
// treatment:
//   - FAILED is TERMINAL and silent. Once the one lookup errors the id is what the chip
//     shows for the life of the page, and a UUID with no explanation is honest but
//     unaccountable: the reader cannot tell a reference we could not resolve from one
//     the record simply carries that way. So this file now exposes the SAME pair
//     `useDutyReferences` does — the page-level `failed` and the per-reference
//     `isOrganisationMissing` — and the two screens render them in the shape
//     views/duties/duty-detail-view.ts already uses (its `duty-detail__missing` span
//     beside the link, and its quiet `duties.lookupFailed` notice under the section).
//   - PENDING is SELF-CORRECTING and deliberately still untreated. While the one lookup
//     is in flight the label is also the id, but a round trip later it is replaced by
//     the name with no action from anyone, so a skeleton would buy a flicker rather
//     than an explanation. `useDutyReferences`/`useActivityReferences` DO carry
//     `isOrganisationNamePending`, and their reason does not transfer: those screens
//     are TABLES, where a whole COLUMN of UUIDs is unreadable for as long as the call
//     takes. A single chip on a detail page is the weaker case, and D27 rules the
//     pending treatment out of scope for it.
//
// ⚠ NO stale-request guard, for the reason `useDutyReferences` spells out: the cache
// is append-only and keyed by ENTITY ID, so a reply that lands after the user has
// navigated to another group can only ADD a correct entry — it cannot mislabel the
// reference now on screen. (The UC-GRP-06 roster does need one: it REPLACES a map
// scoped to one group.) A consequence worth having: navigating between two groups in
// the same organisation costs ZERO further lookups.

import { organisations } from '@/api'
import type { ObjectReference, Organisation } from '@/api'
import { referenceSlot } from './referenceSlot'

export function useOrganisationNames() {
  const slot = referenceSlot<Organisation>((ids) => organisations.lookup({ ids }))

  /**
   * ONE batch for every reference handed in — `pending` de-duplicates the ids and
   * drops the ones a successful lookup already asked about, and an empty batch issues
   * no request at all.
   *
   * Never rejects (the slot turns its own failure into its own flag), so a caller can
   * `Promise.all` it beside another enrichment read without one failure costing the
   * other its names, and a page that is already rendered cannot be broken by it.
   */
  async function resolve(references: ObjectReference[]): Promise<void> {
    await slot.fetch(slot.pending(references.map((reference) => reference.id)))
  }

  /**
   * The ONE resolution path for an organisation reference's label, most trustworthy
   * source first — `useDutyReferences`'/`useActivityReferences`' precedence, verbatim:
   *
   *   1. the lookup result — the authoritative, freshest record;
   *   2. `displayName` embedded by the server (the EXPOSE read path /
   *      `expandReferenceNames`; usually absent on ingest, REQ-BE-02);
   *   3. the raw id — last resort, so a cell or chip is never blank.
   *
   * Step 3 stays an ID and deliberately not "namn saknas" or similar: if the lookup
   * has not answered (or has failed), the id is the only true thing we hold about the
   * reference, it is what the reader or support would need to look the record up, and
   * it is what the chip already links to. What UC-INF-48 changes is that step 3 becomes
   * RARE rather than routine.
   */
  function organisationLabel(reference: ObjectReference): string {
    return slot.byId()[reference.id]?.displayName || reference.displayName || reference.id
  }

  /**
   * A reference a SUCCESSFUL lookup was asked about but did not return — the record is
   * gone, because the endpoint silently omits ids it cannot resolve. `slot.isMissing`
   * verbatim, exposed per reference exactly as `useActivityReferences` does it, so a
   * dangling reference never passes for an ordinary one (D27).
   *
   * Deliberately narrow, and that is why `failed` below is a SEPARATE signal: a lookup
   * that never answered says nothing about any individual id, so it must not mark one
   * reference as gone.
   */
  function isOrganisationMissing(reference: ObjectReference): boolean {
    return slot.isMissing(reference.id)
  }

  /**
   * The one lookup errored — a page-level fact, not a per-reference one (D27). The
   * caller shows a quiet inline notice; the chips still render and still link, they
   * just may read as ids.
   *
   * ⚠ A signal: a template must CALL it (`organisationNames.failed()`). The signal
   * itself is a function and therefore always truthy.
   */
  return { resolve, organisationLabel, isOrganisationMissing, failed: slot.failed }
}

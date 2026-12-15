// One multi-reference editor's state and its two transitions (UC-INF-11).
//
// The editor is the "picker adds one row, quiet remove per row, duplicate refused with a
// notice" control that ActivityCreateView and ActivityEditView each build TWICE (groups
// and teachers). Both views held a byte-identical local `addRow` helper and two
// byte-identical `remove*` bodies per list; this file is the one copy.
//
// WHY THIS OWNS THE REFS INSTEAD OF BEING A PURE HELPER — the question the extraction
// turns on, and the answer is not the one utils/sort.ts and utils/rowKey.ts suggest.
// Those two are pure because they are DERIVATIONS: the caller wraps them in a `computed`
// and owns the assignment, so taking values as arguments is what lets them run outside a
// component. This is not a derivation. It is an event handler's STATE TRANSITION over
// three pieces of state that must move together:
//
//   pick        rows          picker model    duplicate notice
//   null        untouched     untouched       untouched
//   duplicate   untouched     cleared         raised
//   new         + one row     cleared         cleared
//
// The correctness IS the simultaneity of those three columns, so a pure
// `(rows, option) => { rows, duplicate }` would hand three assignments plus the
// null-pick guard back to FOUR call sites — re-duplicating the invariant four times over
// in order to share one `.some()`. Owning the refs is also the shape this repo already
// uses for shared reactive state: `Ref<…>` appears as a PARAMETER type nowhere else in
// src/, while useEntityList, useStaleEditGuard, useLeaveGuard and useRequestGuard all
// create their refs and return them. Purity buys nothing in testability here either —
// this calls `ref()` and nothing else, so tests/useMultiReferenceEditor.spec.ts drives it
// without mounting a component.
//
// A THIRD TRANSITION, `setRows` (UC-INF-47) — the list REPLACED from outside the picker:
// a freshly fetched record, or an organisation change that discards every pick.
//
//   rows        picker model    duplicate notice
//   replaced    untouched       cleared
//
// It exists because the argument above cuts BOTH ways. `rows` used to be handed out as a
// plain ref, so a caller that replaced it owed the notice the same clear `remove` owes it —
// and all THREE sites that replaced it were re-stating that by hand, two of them with the
// same comment ("Both duplicate notices name a row that no longer exists"), while
// ActivityEditView's `load()` did not state it at all: after the stale-edit reload
// (UC-X-04) "already in the list" stayed on screen naming a row from the PREVIOUS load.
// That is the invariant duplicated per call site, which is the very thing this file was
// extracted to stop.
//
// `picked` is deliberately NOT cleared. It is the control the user may still be typing in,
// and no incoming list says anything about their in-progress pick — the same reasoning that
// makes `add(null)` leave all three alone.
//
// ⚠⚠ WHAT `rows: Signal<readonly T[]>` ACTUALLY GUARANTEES (UC-INF-64) — read this
// before believing the invariant is airtight, because the honest answer is "at compile time,
// yes; at runtime, no".
//
// UC-INF-47 shipped `setRows` while `rows` was still a writable `Ref<T[]>`, which made the
// correct path AVAILABLE but not COMPULSORY: the next of the four editors could assign
// `rows.value` and reproduce the same stale notice. Both halves of the type close that:
//   - `Signal<…>`         rejects `rows.set(next)`          (TS2339 — no `set` on the type)
//   - `readonly T[]`      rejects `rows().push(row)`,  `.splice`, `.sort`, `.pop` …
//                                                          (TS2339 — not on the type)
// The second half is NOT decoration. With `Signal<T[]>` the assignment is blocked and
// mutation IN PLACE is wide open, which reaches the identical end state — list changed, notice
// still up — by a different verb. A guarantee against one and not the other would be worth
// very little and would read as if it were worth everything.
//
// WHAT IS STILL POSSIBLE, stated plainly rather than glossed: this is TYPE-level only. There
// is no runtime `asReadonly()`, so `(editor.rows as WritableSignal<T[]>).set([])` or a cast to
// `any` still mutates, and a plain-JS caller is unaffected. That is a deliberate choice, not
// an oversight — it keeps the Vue original's contract, where a deep `readonly()` proxy would have handed back PROXIED rows, and
// ActivityEditView's `RefRow.assignment` preserves the server's original `DutyAssignment`
// object so it round-trips byte-for-byte (see its note); replacing those objects with proxies
// to win a guarantee against code that has to cast its way past the compiler is a bad trade.
// So: the invariant is enforced against ordinary code and against honest mistakes — which is
// what the four editors are — and not against deliberate circumvention.
//
// NO CALLBACKS, deliberately: both consumers key a row by its own `row.id` and both build
// a fresh row from the picked option alone, so there is no key extractor and no row
// factory to pass or to read.
//
// ⚠ WHY group-detail-view.ts's ROSTER EDITOR IS NOT A CONSUMER, although it is the same
// use case (UC-GRP-03) and the plan row expected it to be. It edits
// `GroupMembership` — `{ person: { id } }` — which has no top-level `id`, so it could
// only join through a key-extractor callback existing for one of three consumers. That
// alone would be tolerable; the add path is what settles it. A successful add there also
// writes `pickedLabels[option.id]`, and that write must NOT happen on the duplicate path:
// `memberLabel` in group-detail-view.ts documents its precedence as safe precisely because
// "picking someone already in the roster is refused as a duplicate", so a label written
// over a member whose name came from the server would break the stated invariant. The
// panel therefore needs the outcome of the add BACK — a return value the four call sites
// here would have to read and branch on. Its notice lifecycle is bigger too (it resets on
// entering and leaving edit mode, which a create/edit FORM has no equivalent of). Two
// consumers sharing a shape honestly beats three where one is bent to fit.
//
// What is deliberately NOT here: whether an add or a remove marks a field TOUCHED. The
// `groups` minimum re-arms on both (see `removeGroup` in either activity view) and
// `teachers` has no minimum at all, so that flag is per-list policy and stays at the call
// site where a reviewer can see which list has a minimum.

import { signal, type Signal, type WritableSignal } from '@angular/core'
import type { PickerOption } from '@/components/pickerSources'

/**
 * The minimum a row must be: the picked reference's id, plus the label the row renders.
 * The label is cosmetic and never reaches the wire — a fresh reference is `{ id }` only,
 * because `displayName` is readOnly and must not be invented.
 *
 * A consumer's own row type may ADD to this (activity-edit-view.ts's `RefRow` carries the
 * original `DutyAssignment` for a teacher row that came from the server, so it survives
 * the round-trip untouched) — hence the generic below rather than this type outright: the
 * added field must not be erased from `rows`' type on the way through.
 */
export interface MultiReferenceRow {
  id: string
  label: string
}

/** One editor: the three pieces of state, and the two transitions that move them. */
export interface MultiReferenceEditor<T extends MultiReferenceRow> {
  /**
   * The rows that will be sent — READ-ONLY to the caller (UC-INF-64), so `setRows` is the
   * only way in and the notice cannot be left behind.
   *
   * BOTH halves of the type are load-bearing, and the weaker one is a trap. `Signal<…>`
   * alone stops `rows.set(next)` and NOTHING else: `T[]` still carries `push`, `splice`
   * and `sort`, so a caller could grow the list in place — changing it behind the composable
   * with the notice still up, the very defect UC-INF-47 fixed, just by a different verb. The
   * `readonly T[]` inside is what removes those methods from the type. See the enforcement
   * note in the header for what this does and does not guarantee.
   */
  rows: Signal<readonly T[]>
  /** The picker's own model, cleared after every pick so it is ready for the next. */
  picked: WritableSignal<string>
  /** Quiet inline notice: the picked reference is already in the list. */
  duplicate: WritableSignal<boolean>
  /** The ONE add path: a row chosen from the picker (REQ-VAL-02 — no free-typed ids). */
  add: (option: PickerOption | null) => void
  /** Drop the row at `index`. */
  remove: (index: number) => void
  /**
   * Replace the whole list — a freshly loaded record, or a scope change that discards the
   * picks — clearing the notice with it. See the third transition in the header.
   */
  setRows: (next: T[]) => void
}

/**
 * Create one editor's state. Called once per list, so two lists on one form never share
 * a picker model or a notice.
 */
export function useMultiReferenceEditor<T extends MultiReferenceRow>(): MultiReferenceEditor<T> {
  const rows = signal<T[]>([])
  const picked = signal('')
  const duplicate = signal(false)

  function add(option: PickerOption | null): void {
    // A cleared picker emits nothing to add, and must not disturb the notice either: it
    // is not a fresh answer to "is this already in the list?".
    if (!option) return
    // Reset the picker either way so it is immediately usable again.
    picked.set('')
    if (rows().some((row) => row.id === option.id)) {
      // A pick already in the list is a NO-OP with a quiet notice, never a duplicate
      // entry: these collections are sets of references, and sending the same id twice
      // would be a malformed collection rather than a stronger statement.
      duplicate.set(true)
      return
    }
    duplicate.set(false)
    // A freshly picked row is the id and the label and nothing else: whatever `T` adds
    // describes a row that came from the SERVER, and there is no prior object to preserve
    // here. The cast states what the constraint cannot — that `T` only ever adds OPTIONAL
    // fields to `MultiReferenceRow` (both consumers' `RefRow` adds an optional
    // `assignment`), since a required one could not be built from a `PickerOption`.
    rows.set([...rows(), { id: option.id, label: option.label } as T])
  }

  function remove(index: number): void {
    // Clearing the notice is half of this transition, not tidiness: it names the row that
    // was refused, so leaving it up after the list changed states something that is no
    // longer true.
    duplicate.set(false)
    rows.set(rows().filter((_, i) => i !== index))
  }

  function setRows(next: T[]): void {
    // Clearing the notice is half of THIS transition too: it names a row in the list that
    // is being replaced, so it cannot outlive the replacement — the same reason `remove`
    // clears it, applied to the rows arriving from outside the picker.
    duplicate.set(false)
    rows.set(next)
  }

  return { rows, picked, duplicate, add, remove, setRows }
}

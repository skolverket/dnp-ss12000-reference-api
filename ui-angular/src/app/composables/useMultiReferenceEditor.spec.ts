import { describe, it, expect } from 'vitest'
import { useMultiReferenceEditor, type MultiReferenceRow } from '@/composables'
import type { PickerOption } from '@/components/pickerSources'

// UC-INF-11 — the shared multi-reference editor extracted from the two activity forms
// (groups + teachers on each). What those four editors LOOK like is pinned per view in
// ActivityCreateView.spec.ts / ActivityEditView.spec.ts, which are the tests that prove
// the extraction changed no behaviour. What belongs here is the transition table itself,
// including the two columns no mounted spec covers: what a CLEARED pick must leave alone,
// and that a remove clears a raised notice.
//
// A `disambiguator` on every option on purpose: it is what the picker shows to tell two
// people apart, and a row must not silently absorb it — `toEqual` on the whole row is the
// assertion that keeps the row shape to exactly what the wire and the label need.
function option(id: string, label: string): PickerOption {
  return { id, label, disambiguator: `code-${id}` }
}

describe('useMultiReferenceEditor (UC-INF-11)', () => {
  it('adds the picked row and clears the picker, with no notice', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.picked.set('g-1')

    editor.add(option('g-1', '7A'))

    expect(editor.rows()).toEqual([{ id: 'g-1', label: '7A' }])
    // Cleared so the SAME picker is immediately usable for the next pick.
    expect(editor.picked()).toBe('')
    expect(editor.duplicate()).toBe(false)
  })

  it('keeps the picked order as more rows arrive', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()

    editor.add(option('g-1', '7A'))
    editor.add(option('g-2', '7B'))

    expect(editor.rows().map((row) => row.id)).toEqual(['g-1', 'g-2'])
  })

  it('refuses a pick already in the list: no second row, a raised notice, picker still cleared', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.add(option('g-1', '7A'))

    editor.picked.set('g-1')
    editor.add(option('g-1', '7A'))

    // The whole point: a set of references, so the same id twice would be a malformed
    // collection — the refusal is a NO-OP with a notice, not an error and not an append.
    expect(editor.rows()).toEqual([{ id: 'g-1', label: '7A' }])
    expect(editor.duplicate()).toBe(true)
    // Cleared on the refused path TOO, or the picker would sit holding the pick it just
    // declined and the user's next pick would be their third interaction, not their
    // second.
    expect(editor.picked()).toBe('')
  })

  it('clears the notice as soon as a different pick is accepted', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.add(option('g-1', '7A'))
    editor.add(option('g-1', '7A'))
    expect(editor.duplicate()).toBe(true)

    editor.add(option('g-2', '7B'))

    // The notice names the row that was refused, so it must not outlive the refusal.
    expect(editor.duplicate()).toBe(false)
    expect(editor.rows()).toHaveLength(2)
  })

  it('clears the notice on a remove, and drops only the removed row', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.add(option('g-1', '7A'))
    editor.add(option('g-2', '7B'))
    editor.add(option('g-2', '7B'))
    expect(editor.duplicate()).toBe(true)

    editor.remove(0)

    // "Already in the list" is a claim about a list that has just changed. Left up, it
    // would be a small lie — and the row it referred to may be the one just removed.
    expect(editor.duplicate()).toBe(false)
    expect(editor.rows().map((row) => row.id)).toEqual(['g-2'])
  })

  // UC-INF-47 — the THIRD transition: the list replaced from outside the picker (a freshly
  // loaded record, or an organisation change that discards the picks). It exists because
  // every call site that replaced `rows.value` had to re-state "…and clear the notice too"
  // by hand, and ActivityEditView's `load()` did not.
  it('clears the notice when the rows are REPLACED wholesale', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.add(option('g-1', '7A'))
    editor.add(option('g-1', '7A'))
    expect(editor.duplicate()).toBe(true)

    editor.setRows([{ id: 'g-9', label: '8B' }])

    // The notice named a row in the list that was just thrown away — and the incoming list
    // need not contain it at all, so it cannot survive the replacement.
    expect(editor.duplicate()).toBe(false)
    expect(editor.rows()).toEqual([{ id: 'g-9', label: '8B' }])
  })

  it('leaves the PICKER alone when the rows are replaced', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.picked.set('half-typed')

    editor.setRows([{ id: 'g-1', label: '7A' }])

    // An incoming list says nothing about the pick the user is still making, exactly as
    // `add(null)` says nothing about the list. Clearing it would reach into a live control.
    expect(editor.picked()).toBe('half-typed')
  })

  it('treats a CLEARED pick as nothing at all: rows, picker and notice untouched', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    editor.add(option('g-1', '7A'))
    editor.add(option('g-1', '7A'))
    editor.picked.set('half-typed')

    editor.add(null)

    // A cleared picker is not a fresh answer to "is this already in the list?", so the
    // notice must survive it; and clearing `picked` here would reach into a control the
    // user is still using.
    expect(editor.duplicate()).toBe(true)
    expect(editor.picked()).toBe('half-typed')
    expect(editor.rows()).toEqual([{ id: 'g-1', label: '7A' }])
  })

  it('replaces the rows array rather than mutating the one it was given', () => {
    const editor = useMultiReferenceEditor<MultiReferenceRow>()
    const prefilled: MultiReferenceRow[] = [{ id: 'g-1', label: '7A' }]
    // Through `setRows` since UC-INF-64 made `rows` read-only to callers — and the point of
    // the test is unchanged and now sharper: `setRows` stores the caller's array AS GIVEN
    // (no copy), so if `add`/`remove` mutated in place they would edit `prefilled` itself.
    editor.setRows(prefilled)

    editor.add(option('g-2', '7B'))
    editor.remove(0)

    // The prefill in activity-edit-view.ts is built from the LOADED activity; a helper
    // that spliced in place would edit that array under whatever else holds it.
    expect(prefilled).toEqual([{ id: 'g-1', label: '7A' }])
  })

  it('leaves fields it knows nothing about on the rows a consumer prefilled', () => {
    // activity-edit-view.ts's `RefRow` carries the ORIGINAL `DutyAssignment` of a teacher
    // row that came from the server, so it round-trips untouched (its no-data-loss note
    // has the full argument). The generic is what keeps that field in the rows' type; this
    // is the runtime half — an add and a remove must not disturb it.
    interface TeacherRow extends MultiReferenceRow {
      assignment?: { duty: { id: string }; minutesPlanned?: number }
    }
    const editor = useMultiReferenceEditor<TeacherRow>()
    editor.setRows([
      {
        id: 'd-1',
        label: 'Anna Andersson',
        assignment: { duty: { id: 'd-1' }, minutesPlanned: 60 },
      },
      { id: 'd-2', label: 'Bertil Berg', assignment: { duty: { id: 'd-2' } } },
    ])

    editor.add(option('d-3', 'Cecilia Ceder'))
    editor.remove(1)

    expect(editor.rows()[0].assignment).toEqual({ duty: { id: 'd-1' }, minutesPlanned: 60 })
    // A freshly PICKED row has no prior server object, so it carries no assignment at all
    // — the payload builder is what turns it into `{ duty: { id } }`.
    expect(editor.rows()[1]).toEqual({ id: 'd-3', label: 'Cecilia Ceder' })
  })

  it('scopes state per editor — two lists on one form never share a picker or a notice', () => {
    // Why this is a factory and not module-level state: every consumer builds TWO of
    // these side by side (groups and teachers), and a shared notice would raise "already
    // added" under the wrong field.
    const groups = useMultiReferenceEditor<MultiReferenceRow>()
    const teachers = useMultiReferenceEditor<MultiReferenceRow>()

    groups.add(option('x-1', 'Same id, other list'))
    teachers.picked.set('x-1')
    teachers.add(option('x-1', 'Same id, other list'))

    // The same id in both lists is NOT a duplicate: they are different collections.
    expect(teachers.duplicate()).toBe(false)
    expect(teachers.rows()).toHaveLength(1)
    expect(groups.rows()).toHaveLength(1)
  })
})

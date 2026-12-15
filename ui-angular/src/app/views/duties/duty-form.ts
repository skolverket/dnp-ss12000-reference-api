// The duty field rules DutyCreateView and DutyEditView share, so they change together:
// which fields are required (duty.schema.json, C9) and how the edited fields are written.
// Each view keeps its own message catalog (`duties.createForm` / `duties.editForm`).
import { persons } from '@/api'
import type { Duty, DutyRole } from '@/api'
import { t } from '@/i18n'

// The soft "student OR staff" check: does the picked person hold an enrolment that is not
// cancelled? Client-side and advisory only — the gateway does not enforce it, so a failed
// read answers false and never blocks the form.
export async function personHasActiveEnrolment(personId: string): Promise<boolean> {
  if (personId === '') return false
  try {
    const person = await persons.get(personId)
    return (person.enrolments ?? []).some((enrolment) => enrolment.cancelled !== true)
  } catch {
    return false
  }
}

/** The three editable fields as plain strings (the edit view's load snapshot has this shape). */
export interface DutyFields {
  dutyAtId: string
  dutyRole: string
  personId: string
}

// Validation (REQ-VAL-01): duty.schema.json requires `[id, person, dutyAt, dutyRole]`; these
// are the three besides `id` (create checks the id override's format itself; edit cannot
// change it). '' means "no error".
export function dutyErrors(form: 'createForm' | 'editForm', fields: DutyFields) {
  return {
    dutyAt: fields.dutyAtId === '' ? t(`duties.${form}.errors.dutyAtRequired`) : '',
    dutyRole: fields.dutyRole === '' ? t(`duties.${form}.errors.dutyRoleRequired`) : '',
    // `person` gates Save (UC-INF-27) — a blocking error, not the old soft nudge; a duty
    // loaded WITHOUT a person opens invalid (D5).
    person: fields.personId === '' ? t(`duties.${form}.errors.personRequired`) : '',
  }
}

/** The edited fields as the write sends them. */
export function dutyWriteFields(fields: DutyFields): Pick<Duty, 'person' | 'dutyAt' | 'dutyRole'> {
  return {
    // `person` is ALWAYS sent, with no clearing branch: `isValid` has refused '' (UC-INF-27).
    person: { id: fields.personId },
    dutyAt: { id: fields.dutyAtId },
    dutyRole: fields.dutyRole as DutyRole,
  }
}

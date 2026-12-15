// The group field rules GroupCreateView and GroupEditView share, so they change together:
// which fields are required (group.schema.json, C9) and how the edited fields are written.
// Each view keeps its own message catalog (`groups.createForm` / `groups.editForm`).
import type { Group, GroupType, SchoolType } from '@/api'
import { t } from '@/i18n'

/** The four editable fields as plain strings (the edit view's load snapshot has this shape). */
export interface GroupFields {
  displayName: string
  groupType: string
  schoolType: string
  organisationId: string
}

// Validation (REQ-VAL-01): the `required` list of group.schema.json minus `id` (create checks
// the id override's format itself; edit cannot change it). '' means "no error".
export function groupErrors(form: 'createForm' | 'editForm', fields: GroupFields) {
  return {
    displayName:
      fields.displayName.trim() === '' ? t(`groups.${form}.errors.displayNameRequired`) : '',
    groupType: fields.groupType === '' ? t(`groups.${form}.errors.groupTypeRequired`) : '',
    // `schoolType` gates Save (UC-INF-27): in the `required` list of group.schema.json (C9).
    // A group loaded WITHOUT one therefore opens invalid and cannot be saved until one is
    // chosen: the gateway would 400 that PUT anyway. No value is invented for it (D5).
    schoolType: fields.schoolType === '' ? t(`groups.${form}.errors.schoolTypeRequired`) : '',
    organisation:
      fields.organisationId === '' ? t(`groups.${form}.errors.organisationRequired`) : '',
  }
}

/** The edited fields as the write sends them. */
export function groupWriteFields(
  fields: GroupFields,
): Pick<Group, 'displayName' | 'groupType' | 'schoolType' | 'organisation'> {
  return {
    displayName: fields.displayName.trim(),
    groupType: fields.groupType as GroupType,
    // ALWAYS sent, with NO clearing branch (UC-INF-27): `isValid` has already refused '', so
    // the key is never absent.
    schoolType: fields.schoolType as SchoolType,
    organisation: { id: fields.organisationId },
  }
}

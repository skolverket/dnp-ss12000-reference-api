// The rules ActivityCreateView and ActivityEditView must apply identically: validation, the
// group picker's D34 scope and the five edited fields on the wire. Each view keeps its own
// signals, its own catalog block (`createForm` / `editForm`) and everything that differs.
import { groupSource } from '@/components/pickerSources'
import type { Activity, ActivityType, GroupType } from '@/api'
import { t } from '@/i18n'

/** Which catalog block a message comes from. */
export type ActivityForm = 'createForm' | 'editForm'

/**
 * ANY-VERSION UUID (UC-ACT-03) — deliberately NOT `UUID_V4`. `UUID_V4` guards an id THIS app
 * generated; the Skolverket id is someone else's and the contract asks only for
 * `format: uuid`, so demanding v4 would reject a valid v1/v5 id the user cannot choose.
 */
const UUID_ANY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * D34 — an activity may only be linked to groups of type `Undervisning` (GroupTypesEnum
 * literal). Applied where the link is MADE: the group picker asks the server for this type
 * alone. The gateway does NOT enforce it, so the form is the only guard.
 */
export const ACTIVITY_GROUP_TYPE: GroupType = 'Undervisning'

/**
 * UC-INF-10 — groups are SCOPED server-side to the chosen organisation. `|| undefined` says
 * "no scope" in the factory's own vocabulary; what really prevents an unscoped query is that
 * the picker is DISABLED while `organisationId` is ''.
 */
export function activityGroupSource(organisationId: string) {
  return groupSource(organisationId || undefined, ACTIVITY_GROUP_TYPE)
}

// --- Validation (REQ-VAL-01). Required set = the runtime schema `activity.schema.json`, not
// the ingest OpenAPI (C9). ---
export function displayNameError(displayName: string, form: ActivityForm): string {
  return displayName.trim() === '' ? t(`activities.${form}.errors.displayNameRequired`) : ''
}

/** D33 (supersedes D26): an empty list is a gateway 400 (`minItems: 1`), so it blocks. */
export function groupsRequiredError(rows: readonly unknown[], form: ActivityForm): string {
  return rows.length === 0 ? t(`activities.${form}.errors.groupsRequired`) : ''
}

export function organisationError(organisationId: string, form: ActivityForm): string {
  return organisationId === '' ? t(`activities.${form}.errors.organisationRequired`) : ''
}

/** Required by the runtime schema even though the ingest OpenAPI says optional (C9). */
export function activityTypeError(activityType: string, form: ActivityForm): string {
  return activityType === '' ? t(`activities.${form}.errors.activityTypeRequired`) : ''
}

/**
 * Required (C9), and the SHAPE blocks: the gateway enforces `format: "uuid"` on
 * `ObjectReference.id` (measured 400 for non-UUIDs). Whether the id names a real Skolverket
 * activity is NOT checked anywhere (C6); the helper copy says so.
 */
export function parentActivityError(parentActivityId: string, form: ActivityForm): string {
  const value = parentActivityId.trim()
  if (value === '') return t(`activities.${form}.errors.parentActivityRequired`)
  return UUID_ANY.test(value) ? '' : t(`activities.${form}.errors.parentActivityFormat`)
}

/**
 * The edited fields as they go on the wire. References are BARE `{ id }`; `meta` is never
 * here (server-owned). `activityType` and `parentActivity` are UNCONDITIONAL (UC-INF-27):
 * both are REQUIRED by the runtime schema and `isValid` has refused both empty states.
 */
export function activityFields(values: {
  displayName: string
  groups: readonly { id: string }[]
  organisationId: string
  activityType: string
  parentActivityId: string
}): Pick<Activity, 'displayName' | 'groups' | 'organisation' | 'activityType' | 'parentActivity'> {
  return {
    displayName: values.displayName.trim(),
    groups: values.groups.map((row) => ({ id: row.id })),
    organisation: { id: values.organisationId },
    activityType: values.activityType as ActivityType,
    parentActivity: { id: values.parentActivityId.trim() },
  }
}

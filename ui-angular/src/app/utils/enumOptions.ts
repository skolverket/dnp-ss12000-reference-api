import type { ActivityType, DutyRole, GroupType, SchoolType } from '@/api'
import type { SelectOption } from '@/components/kit'
import { t } from '@/i18n'

// The app-owned enum lists behind the SelectField options. The VALUES are the exact literals
// of the ingest OpenAPI, in the contract's order (REQ-UX-13); only their labels are localised,
// one label map per enum.
//
// ⚠ The four lists stay FILE-LOCAL, and no other file may name them: i18n/i18nEnumCoverage.spec.ts
// reads the declarations from this source and fails when a file names a list without declaring
// it. Views call the option functions at the bottom.

const ACTIVITY_TYPES: ActivityType[] = [
  'Undervisning',
  'Elevaktivitet',
  'Provaktivitet',
  'Läraraktivitet',
  'Övrigt',
]

const DUTY_ROLES: DutyRole[] = [
  'Rektor',
  'Lärare',
  'Förskollärare',
  'Barnskötare',
  'Bibliotekarie',
  'Lärarassistent',
  'Fritidspedagog',
  'Annan personal',
  'Studie- och yrkesvägledare',
  'Förstelärare',
  'Kurator',
  'Skolsköterska',
  'Skolläkare',
  'Skolpsykolog',
  'Speciallärare/specialpedagog',
  'Skoladministratör',
  'Övrig arbetsledning',
  'Övrig pedagogisk personal',
  'Förskolechef',
]

const GROUP_TYPES: GroupType[] = [
  'Undervisning',
  'Klass',
  'Mentor',
  'Provgrupp',
  'Schema',
  'Avdelning',
  'Personalgrupp',
  'Övrigt',
]

const SCHOOL_TYPES: SchoolType[] = [
  'FS',
  'FKLASS',
  'FTH',
  'OPPFTH',
  'GR',
  'GRS',
  'TR',
  'SP',
  'SAM',
  'GY',
  'GYS',
  'VUX',
  'VUXSFI',
  'VUXGR',
  'VUXGY',
  'VUXSARGR',
  'VUXSARTR',
  'VUXSARGY',
  'SFI',
  'SARVUX',
  'SARVUXGR',
  'SARVUXGY',
  'KU',
  'YH',
  'FHS',
  'STF',
  'KKU',
  'HS',
  'ABU',
  'AU',
]

function options(values: string[], namespace: string): SelectOption[] {
  return values.map((value) => ({ value, label: t(`${namespace}.${value}`) }))
}

export const activityTypeOptions = () => options(ACTIVITY_TYPES, 'activities.activityType')
export const dutyRoleOptions = () => options(DUTY_ROLES, 'duties.dutyRole')
export const groupTypeOptions = () => options(GROUP_TYPES, 'groups.groupType')
export const schoolTypeOptions = () => options(SCHOOL_TYPES, 'persons.schoolType')

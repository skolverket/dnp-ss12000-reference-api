// Composables barrel.
export { presentError, performWrite } from './useApiFeedback'
export type {
  FieldErrors,
  PresentErrorOptions,
  OptimisticUpdate,
  PerformWriteOptions,
} from './useApiFeedback'
export { useOrganisationsList } from './useOrganisationsList'
export { usePersonsList, PERSON_SEARCH_DEBOUNCE_MS } from './usePersonsList'
export { useGroupsList } from './useGroupsList'
export { useDutiesList } from './useDutiesList'
export { useDutyReferences } from './useDutyReferences'
// UC-INF-48: the lookup-first precedence for a screen that holds organisation
// references outside a list composable, over the shared `referenceSlot`.
export { useOrganisationNames } from './useOrganisationNames'
export { useRelationRows } from './useRelationRows'
export type {
  RelationRow,
  DutyRowReferences,
  DutyOrganisationRowReferences,
  RelatedScan,
  RelatedPage,
} from './useRelationRows'
export { useActivitiesList } from './useActivitiesList'
export { useActivityReferences } from './useActivityReferences'
export { useLogList } from './useLogList'
export type { LogRow } from './useLogList'
export { useErrorInbox, ERROR_POLL_INTERVAL_MS, ERROR_POLL_LIMIT } from './useErrorInbox'
export type { ErrorInboxRow } from './useErrorInbox'
export { useStatisticsList, STATISTICS_COUNT_KEYS } from './useStatisticsList'
export type {
  StatisticsRow,
  StatisticsCountKey,
  StatisticsChartBar,
  StatisticsChartGroup,
  StatisticsTimeSpan,
} from './useStatisticsList'
export {
  useReadinessScan,
  clearReadinessSnapshot,
  READINESS_PAGE_SIZE,
  READINESS_MAX_PAGES,
  READINESS_SCAN_BOUND,
  READINESS_LOOKUP_CHUNK,
  READINESS_LOOKUP_MAX_CHUNKS,
  READINESS_LOOKUP_BOUND,
  READINESS_MAX_REQUESTS,
  READINESS_PROBE_REQUESTS,
  READINESS_ISSUE_PREVIEW,
  READINESS_TESTED_GROUP_TYPES,
} from './useReadinessScan'
export type {
  CollectionSummary,
  DanglingPersonReference,
  FlagWithheld,
  ReadinessCollection,
  ReadinessFlag,
  ReadinessSnapshot,
  Staleness,
} from './useReadinessScan'
export { useEntityList, ENTITY_LIST_PAGE_SIZE } from './useEntityList'
export type { EntityListCore, EntityListOptions } from './useEntityList'
export { personSearchParam, personSearchParams } from './personSearch'
export type { PersonSearchParam } from './personSearch'
export { useQuickJump, matchesQuery, QUICK_JUMP_LIMIT } from './useQuickJump'
export type {
  QuickJumpEntity,
  QuickJumpHit,
  QuickJumpScope,
  QuickJumpSection,
} from './useQuickJump'
export { useBreadcrumbLabel, dynamicBreadcrumbLabel } from './useBreadcrumbLabel'
export { useLeaveGuard } from './useLeaveGuard'
export type { LeaveGuard } from './useLeaveGuard'
export { useStaleEditGuard } from './useStaleEditGuard'
export type { StaleEditGuard, StaleEditGuardOptions } from './useStaleEditGuard'
export { useRequestGuard } from './useRequestGuard'
export type { RequestGuard } from './useRequestGuard'
export { useMultiReferenceEditor } from './useMultiReferenceEditor'
export type { MultiReferenceEditor, MultiReferenceRow } from './useMultiReferenceEditor'
export {
  membersNotEnrolledIn,
  useGroupSchoolTypeCheck,
  useSchoolTypeCheck,
} from './useSchoolTypeCheck'
export {
  setSkolverketEnvironment,
  setSkolverketCustomUrl,
  skolverketCustomUrl,
  skolverketEnvironment,
  useSkolverketActivities,
} from './useSkolverketActivities'

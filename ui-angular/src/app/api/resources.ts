// Concrete entity clients (UC-INF-03).
//
// One instance of the canonical resource client per collection, each typed with
// its own §7.1 list params and lookup body.

import { endpoints } from '../../environments/endpoints'
import { createResourceClient } from './resource'
import type {
  Activity,
  Duty,
  Group,
  LookupRequest,
  Organisation,
  Person,
  PersonLookupRequest,
} from './types'
import type {
  ActivityListParams,
  DutyListParams,
  GroupListParams,
  LookupParams,
  OrganisationListParams,
  PersonListParams,
} from './params'

export const organisations = createResourceClient<
  Organisation,
  OrganisationListParams,
  LookupRequest,
  LookupParams
>(endpoints.organisations, 'organisations')

export const persons = createResourceClient<
  Person,
  PersonListParams,
  PersonLookupRequest,
  LookupParams
>(endpoints.persons, 'persons')

export const groups = createResourceClient<Group, GroupListParams, LookupRequest, LookupParams>(
  endpoints.groups,
  'groups',
)

export const duties = createResourceClient<Duty, DutyListParams, LookupRequest, LookupParams>(
  endpoints.duties,
  'duties',
)

export const activities = createResourceClient<
  Activity,
  ActivityListParams,
  LookupRequest,
  LookupParams
>(endpoints.activities, 'activities')

// API client layer barrel (UC-INF-03).
//
// Typed, contract-exact client for the ingest gateway. Reads/writes bind the §5
// wire shapes exactly (including the preserved spelling quirks); list params are
// bounded to the §7.1 standard (REQ-API-00). No auth here, by design: it is
// terminated by a reverse proxy in front of the ingest service (see ./http.ts).

export * from './types'
export * from './params'
export {
  API_BASE_URL,
  ApiError,
  ApiTimeoutError,
  REQUEST_TIMEOUT_MS,
  request,
  type RequestOptions,
} from './http'
export { buildQuery, type QueryValue } from './query'
export { createResourceClient, type ResourceClient } from './resource'
export { organisations, persons, groups, duties, activities } from './resources'
export {
  isOpenDataEnvironment,
  OPEN_DATA_ENVIRONMENT_KEY,
  OPEN_DATA_ENVIRONMENTS,
  openDataCustomUrl,
  openDataEnvironment,
  setOpenDataCustomUrl,
  setOpenDataEnvironment,
  skolverketOpenData,
  type OpenDataEnvironment,
  type SkolverketActivity,
} from './openData'
export { log, statistics } from './monitoring'
export { iteratePages, accumulatePages, type PageFetcher } from './paging'

// Every API path this UI calls, appended to the per-build base URL in environment*.ts.
// To run the UI against another SS 12000-style API, edit this file and the base URL
// beside it (and the dev proxy target in src/proxy.conf.json); no other file spells a path.
//
// Each path starts with `/` and has no trailing slash. `/{id}` and `/lookup` are appended
// to the five collection paths, as SS 12000 defines them.
export const endpoints = {
  organisations: '/organisations',
  persons: '/persons',
  groups: '/groups',
  duties: '/duties',
  activities: '/activities',
  log: '/log',
  statistics: '/statistics',
}

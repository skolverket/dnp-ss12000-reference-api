// Development build (`ng serve`, `ng test`): src/proxy.conf.json forwards `/api` to the
// ingest gateway at http://localhost:8889 with the prefix stripped.
export const environment = { apiBaseUrl: '/api' }

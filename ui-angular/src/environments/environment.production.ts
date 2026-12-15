// Production builds are packaged into the service jar and served by the ingest
// gateway itself (http://<host>:8889/ui/), so the API is same-origin and the base
// URL must be the EMPTY string: `${API_BASE_URL}/persons` -> `/persons`.
//
// Do NOT set this to `/`. That yields `//persons`, which a browser reads as the
// protocol-relative URL for a host named `persons`, and every request silently
// leaves the origin.
export const environment = { apiBaseUrl: '' }

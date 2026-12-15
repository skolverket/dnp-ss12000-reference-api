// Query-string serialization (UC-INF-03).
//
// Params are modelled as typed objects with EXACT wire names (including dotted
// keys like `meta.modified.after`). Serialization rules:
//   - `undefined` and `null` values are omitted
//   - arrays serialize to repeated keys (`groupType=Klass&groupType=Mentor`)
//   - everything else is stringified
// Keys are used verbatim (dots are NOT encoded, matching the standard's param
// names); values are URI-encoded.

export type QueryValue = string | number | boolean | null | undefined | Array<string | number>

export function buildQuery(params: object): string {
  const parts: string[] = []

  for (const [key, value] of Object.entries(params) as [string, QueryValue][]) {
    if (value === undefined || value === null) continue

    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null) continue
        parts.push(`${key}=${encodeURIComponent(String(item))}`)
      }
      continue
    }

    parts.push(`${key}=${encodeURIComponent(String(value))}`)
  }

  return parts.join('&')
}

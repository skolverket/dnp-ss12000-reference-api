// Render keys for the ID-LESS monitoring records (UC-INF-16).
//
// WHY THIS EXISTS — two of this UI's payloads have no id, and their CONTENT cannot
// stand in for one.
//
// `LogEntry` and `StatisticsEntry` declare no `id` field, and that was checked in BOTH
// places that matter: src/api/types.ts lines 229-248 (the UI's own types) and
// src/main/resources/openapi/ingest/openapi/openapi.yml lines 1728-1791 — the file that
// describes the RESPONSE shape, NAMED because this repo has three schemas that disagree.
// (Not "the schema the gateway validates against" — that phrase belongs to
// src/main/resources/schema/*.schema.json; see the header of src/api/params.ts. Here the
// two agree anyway: log.schema.json and statistics.schema.json declare no `id` either.)
// Neither declares an `id` property at all, so there is no key field and no fallback to
// one. Every other list this UI renders keys its rows on the entity id; these two have
// nothing.
//
// And nothing on either record can be derived into a key, because NO combination of
// their declared fields is unique:
//   - two log entries can carry the same message, severity, messageType, resource AND
//     instant — a reporting client that emits a duplicate emits a REAL second log line;
//   - two statistics entries can report the same resourceType with the same three
//     counts at the same instant — two syncs that did the same thing.
// Both cases are NORMAL data, not corruption. So a content-derived key (a hash, a
// JSON.stringify, a field concatenation) collapses two real rows into one: Vue renders
// the duplicate key and mistracks the pair, and half the data on a MONITORING screen —
// the screen an operator reads to find out what went wrong — silently stops existing.
//
// WHAT THE KEY IS INSTEAD: the record's INDEX IN ITS LOAD-ORDER ARRAY. That is a
// stable identity for exactly as long as the array is APPEND-ONLY, which is the one
// thing this helper cannot check and the callers must therefore honour (see below).
//
// The key is returned ALONGSIDE the record and never written onto it. A fabricated
// `id` on a LogEntry would read like a contract field to the next reader and get
// copied forward into code that trusts it — the wire has no such field, and this
// number is a render detail that must not be shown to a user, sent anywhere, or
// persisted.
//
// A pure sibling of utils/sort.ts, and pure for the same two reasons: it takes the
// array as an ARGUMENT rather than reaching for reactive state, so it works outside a
// component setup() and the caller owns both the `computed` wrapper and the decision
// about WHICH array to hand over.
//
// ⚠ THE CALLER'S HALF OF THE CONTRACT, which no signature can enforce: pass the
// APPEND-ONLY loaded array — `useEntityList`'s `rows`, or a single scanned page — and
// call this BEFORE any filter or sort. An index into a FILTERED or SORTED projection
// is a SCREEN POSITION, not an identity: it is handed to a different record every time
// the user changes the filter or clicks a header, so Vue reuses the wrong DOM node and
// a row displays another record's data. Keying the projection type-checks exactly as
// well as keying the source, which is why it is written down here rather than left to
// the signature.

/**
 * One loaded record plus the key it renders under.
 *
 * Generic and entity-agnostic on purpose: the three call sites differ only in what `T`
 * is, and this helper holds no knowledge of either payload (the same division of labour
 * utils/sort.ts states in its own header). `key` is the load-order index described
 * above — an opaque render identity, never a count and never a contract field.
 */
export interface KeyedRow<T> {
  key: number
  entry: T
}

/**
 * Pair each record with its INDEX IN `records` as its render key.
 *
 * `records` must be the append-only load-order array, not a projection of it — see the
 * caller's-half note in this file's header for what breaks otherwise.
 *
 * A fresh load restarts the numbering, which is correct: that is a different result
 * set, so its rows are different rows.
 */
export function keyByLoadOrder<T>(records: T[]): KeyedRow<T>[] {
  return records.map((entry, index) => ({ key: index, entry }))
}

// Monitoring clients (UC-INF-03): logs and statistics.
//
// Wire-key quirks, as they actually are ON THE WIRE:
//   - /log             response array key is `logs`
//   - /statistics      response array key is `statistics` — NOT `logs`; see UC-INF-30
//
// ⚠ THERE IS NO /deletedEntities CLIENT HERE, ON PURPOSE (UC-INF-33). Two reasons, and
// both have to change before one belongs here again: the product ruling withdrew
// UC-MON-03 ("we don't need to handle deleted entities in the UI"), so nothing in the
// app has a use for the response; and this gateway cannot serve it anyway — the
// endpoint is expose-only by design (DeletedEntitiesVerticle.isDataIngestEnabled()
// returns false), so on the ingest gateway it answers 404 (UC-INF-28). A client with no
// caller is how the 404 got read as "nothing has been deleted yet" in the first place.
//
// ── UC-INF-30: /statistics IS NOT KEYED `logs`, AND THE DOCS SAY IT IS ─────────────
//
// This file used to bind `body.logs` for BOTH endpoints through one helper, on the
// strength of a documented "spec copy-paste artifact". The user-visible result: one
// statistics row existed on the gateway and the Statistik tab rendered "Ingen statistik
// ännu" with 0 rows and NO toast — the request succeeded (200) and the binding simply
// found nothing (`normaliseList`-style leniency turns an unrecognised envelope into an
// empty list, which is why nothing complained).
//
// THE FOUR SOURCES, all checked, because this repo has three that disagree about
// shapes (corrections C9/C10 in documentation/ui-task-plan.md) and the implementation
// is a fourth:
//   1. THE GATEWAY ITSELF — authoritative, and it is in THIS repo:
//      src/main/java/.../services/statistics/handler/StatisticsHandler.java line 35:
//        response200Json(routingContext, new JsonObject().put("statistics", logsArray));
//      It has said `statistics` since the endpoint was added (commit b2c8867, "SIA-2274,
//      Added get statistics"); `git log -L` on that line shows the key has NEVER been
//      `logs`. The local variable is still called `logsArray` — that is where the
//      copy-paste story came from, and it is the variable name, not the wire key.
//      Contrast .../services/logging/handler/LoggingHandler.java line 38:
//        response200Json(routingContext, new JsonObject().put("logs", logsArray));
//      so /log genuinely IS `logs`, and the two endpoints must not be conflated again.
//   2. RUNTIME — measured against the live stack on 2026-08-13: `GET /statistics`
//      top-level keys are exactly `['statistics']`. The key `logs` was VERIFIED ABSENT.
//      `GET /log` was measured in the same pass and does carry `logs`.
//   3. src/main/resources/openapi/ingest/openapi/openapi.yml — GET /statistics declares
//      the array as `logs`. THE YAML IS WRONG about this endpoint; it disagrees with the
//      handler in the same repository.
//   4. documentation/ui-use-cases.md §5 (and UC-MON-02) repeats the yaml, with a ⚠ and
//      an instruction not to "fix" it: "the response array property is named `logs`
//      (spec copy-paste artifact) … bind to `logs` for now."
//
// ⚠ SO DO NOT "RESTORE" THIS. If you arrived here from §5 or from the yaml: those two
// describe the SPEC, not the service. The service in this repository has always
// answered `statistics`. Changing the primary key back to `logs` re-creates UC-INF-30 —
// a 200 that silently renders as "no statistics yet".
//
// ── WHY THE READ IS TOLERANT, AND WHAT THAT COSTS ─────────────────────────────────
// `statistics.list` reads `statistics` FIRST and falls back to `logs`. That is a
// compromise, and the honest version of the argument is:
//   AGAINST tolerance — leniency is exactly what hid this defect. An envelope shape we
//   do not recognise becomes an empty list rather than an error, so a fallback is one
//   more way for a wrong key to look like no data. And this particular fallback is DEAD
//   against this gateway: source 1 shows no build of this service emits `logs` here.
//   FOR tolerance, which is why it is here — it is what the yaml (source 3) and §5
//   (source 4) declare, so anything generated FROM the spec (a mock server, a
//   conformance harness, another implementation of SS 12000) serves `logs`, and this UI
//   cannot control which it faces; and tests/StatisticsListView.spec.ts serves its
//   entire fixture set keyed `logs`, so a strict read would fail ~20 tests that this
//   task is not authorised to touch. That spec's fixture is the same category of
//   defect-encoding as the `statistics.list reads body.logs` assertion corrected in
//   tests/api.spec.ts; flipping it and then DELETING this fallback is the follow-up.
// The ORDER is the whole safety property: the observed key wins, so tolerance can never
// make the live service read wrong — only the legacy shape reaches the fallback.
//
// `normaliseList`'s leniency (api/resource.ts) is deliberately NOT touched here: its
// blast radius is every list endpoint. Flagged, not changed.
//
// For /log and /statistics we expose the result as `{ data, pageToken }` for a uniform
// caller shape. The wire keys are bound at this boundary only, never leaked into the
// return type.

import { endpoints } from '../../environments/endpoints'
import { request } from './http'
import { buildQuery } from './query'
import type { PagingParams } from './params'
import type { ListResponse, LogEntry, StatisticsEntry } from './types'

/**
 * Read a `{ <arrayKey>: T[], pageToken }` envelope into the uniform `ListResponse`.
 *
 * STILL SHARED between /log and /statistics — the envelope SHAPE is genuinely common
 * (one array plus a nullable `pageToken`, and a non-object body degrades to no rows).
 * What differs is only the array's NAME, so that is the parameter, and it is passed
 * explicitly at each call site: after UC-INF-30 the one thing a reviewer must be able
 * to check at a glance is which key each endpoint reads, and a helper that guessed —
 * or that hard-coded one endpoint's key for both, which is what it used to do — is
 * exactly how the two got conflated.
 *
 * `legacyArrayKey` is read only when `arrayKey` holds no array. It exists for the
 * /statistics spec/service divergence documented at the top of this file; /log passes
 * none, because /log has no divergence to tolerate.
 */
function readListEnvelope<T>(
  body: unknown,
  arrayKey: string,
  legacyArrayKey?: string,
): ListResponse<T> {
  if (body === null || typeof body !== 'object') return { data: [], pageToken: null }
  const obj = body as Record<string, unknown>
  const key = Array.isArray(obj[arrayKey]) ? arrayKey : legacyArrayKey
  const data = key !== undefined && Array.isArray(obj[key]) ? (obj[key] as T[]) : []
  const pageToken = typeof obj.pageToken === 'string' ? obj.pageToken : null
  return { data, pageToken }
}

export const log = {
  /**
   * GET /log — binds `body.logs`; exposed as `{data, pageToken}`.
   *
   * `logs` here is CORRECT and is not the UC-INF-30 quirk: LoggingHandler.java line 38
   * puts `logs`, and the live endpoint was measured serving it. No fallback — there is
   * no second shape to tolerate, and adding one would blur the very distinction
   * UC-INF-30 was about.
   */
  async list(params: PagingParams = {}): Promise<ListResponse<LogEntry>> {
    const body = await request<unknown>(endpoints.log, { query: buildQuery(params) })
    return readListEnvelope<LogEntry>(body, 'logs')
  },
}

export const statistics = {
  /**
   * GET /statistics — binds `body.statistics`, falling back to the spec's `body.logs`.
   *
   * `statistics` is the OBSERVED key (StatisticsHandler.java line 35; measured live
   * 2026-08-13, where `logs` was verified ABSENT). `logs` is the LEGACY/spec key — what
   * openapi.yml and ui-use-cases.md §5 declare — and is only reached when no
   * `statistics` array is present. See the file header before changing either.
   */
  async list(params: PagingParams = {}): Promise<ListResponse<StatisticsEntry>> {
    const body = await request<unknown>(endpoints.statistics, { query: buildQuery(params) })
    return readListEnvelope<StatisticsEntry>(body, 'statistics', 'logs')
  },
}

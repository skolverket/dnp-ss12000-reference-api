// HTTP core (UC-INF-03).
//
// A thin fetch wrapper: JSON in/out, a base URL from the environment, and a
// typed ApiError. No auth, and that is the DESIGN rather than a gap: authentication
// is terminated by a reverse proxy in front of the ingest service (UC-INF-34), so
// this layer has no credentials to attach and no UI-layer auth task is coming. It
// never talks to an untrusted client directly.

import { environment } from '../../environments/environment'
import type { Error as ApiErrorBody } from './types'

/**
 * Base URL for all ingest calls. Defaults to `/api`, which the Angular dev server
 * proxies to the ingest gateway at http://localhost:8889 (see src/proxy.conf.json).
 * Set per build in src/environments/ (production: the empty string).
 */
export const API_BASE_URL: string = environment.apiBaseUrl

/**
 * Deadline for a whole request — headers AND body (UC-INF-26), in ms.
 *
 * Why 45 s rather than something snappier: the gateway's own Mongo client waits up
 * to `serverSelectionTimeout='30000 ms'` before it gives up, so a request merely
 * queued behind a slow-but-recovering database can legitimately take ~30 s and then
 * SUCCEED. A client deadline under the server's own ceiling would report working
 * requests as failed — trading a stuck skeleton for a false failure, which is the
 * worse defect and, on a write, an actively misleading one (see `ApiTimeoutError`).
 * 45 s is that 30 s ceiling plus 15 s of headroom for the gateway's own request
 * handling and the body transfer.
 *
 * Deliberately its OWN constant, shared with no other timing: it governs a
 * user-facing claim ("the server did not answer in time"), so it must not move
 * because someone re-tuned an unrelated delay (the `ERROR_POLL_LIMIT` precedent).
 *
 * Residual, accepted: this is a TOTAL deadline, not an idle one, so a response that
 * legitimately needs longer than 45 s to stream would be aborted. Every list read
 * here is bounded by `limit` (§7.1 of the standard), so that case does not arise in
 * practice; an idle timeout would require reading the body as a stream, which
 * `response.text()` cannot express.
 */
export const REQUEST_TIMEOUT_MS = 45_000

/**
 * Error thrown for any non-2xx response. Carries the HTTP `status` and, when the
 * body parsed as an `Error` (`{code, message}`), those fields. Parsing the error
 * body never throws — a missing or non-JSON body simply leaves `body` undefined.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly body?: ApiErrorBody

  constructor(status: number, body?: ApiErrorBody) {
    super(body?.message ?? `Request failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.code = body?.code
    this.body = body
  }
}

/**
 * Thrown when a request passes `REQUEST_TIMEOUT_MS` without completing (UC-INF-26).
 *
 * Deliberately NOT an `ApiError`, and NOT carrying a status at all. `ApiError.status`
 * means "a status the server actually sent"; a timeout has none, because no response
 * ever completed. `408` would invent a response the gateway never produced — the
 * ingest contract (src/main/resources/openapi/ingest/openapi/openapi.yml) defines no
 * such response for these operations — and `0` would still reach the user through
 * `errors.withStatus` as the nonsense "HTTP 0". `presentError` branches on this type
 * instead and names the real failure.
 *
 * Carries `method` because a timed-out WRITE is AMBIGUOUS: aborting a POST/PUT/DELETE
 * does not undo it, so the gateway may already have applied the change. The copy for
 * a write therefore may not claim it failed. `presentError` owns that split; this
 * layer only records the fact needed to make it.
 */
export class ApiTimeoutError extends Error {
  readonly method: string
  readonly timeoutMs: number

  constructor(method: string, timeoutMs: number) {
    super(`Request timed out after ${timeoutMs} ms`)
    this.name = 'ApiTimeoutError'
    this.method = method
    this.timeoutMs = timeoutMs
  }
}

/**
 * Best-effort parse of an error body into `{code, message}`; never throws.
 *
 * Handles two divergent wire shapes on purpose — do NOT "simplify" this to one:
 *   - Flat OpenAPI `Error`: `{ code: string, message: string }` (the ingest spec).
 *   - Nested runtime: `{ error: { code: number|string, message: string } }`, as
 *     actually emitted by the gateway (`RequestHelper.getErrorJson`, which puts a
 *     numeric `code`). Without unwrapping this, real 4xx/5xx server messages are
 *     silently lost and `presentError` falls back to generic copy.
 * A numeric `code` is coerced to string; anything else yields `undefined`.
 */
async function parseErrorBody(response: Response): Promise<ApiErrorBody | undefined> {
  try {
    const text = await response.text()
    if (!text) return undefined
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object') return undefined

    // Unwrap the nested runtime shape before binding.
    const candidate: unknown =
      'error' in parsed ? (parsed as Record<string, unknown>).error : parsed
    if (candidate === null || typeof candidate !== 'object') return undefined

    const { code, message } = candidate as Record<string, unknown>
    if (typeof message !== 'string') return undefined
    if (typeof code === 'string') return { code, message }
    if (typeof code === 'number') return { code: String(code), message }
    return undefined
  } catch {
    return undefined
  }
}

/** Parse a success body as JSON; tolerate an empty body (e.g. 202/204). */
async function parseJsonBody<T>(response: Response): Promise<T> {
  const text = await response.text()
  if (!text) return undefined as T
  return JSON.parse(text) as T
}

export interface RequestOptions {
  method?: string
  /** Serialized and sent as the JSON request body. */
  body?: unknown
  /** Appended query string (already-serialized, without a leading `?`). */
  query?: string
  signal?: AbortSignal
}

/**
 * Perform a JSON request against the ingest gateway.
 * Resolves the parsed body on any 2xx; rejects with `ApiError` otherwise, or with
 * `ApiTimeoutError` if the request outlives `REQUEST_TIMEOUT_MS`.
 *
 * This is the single choke point every call in the app goes through, which is why the
 * deadline lives here rather than in each screen's loader.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal } = options
  const url = `${API_BASE_URL}${path}${query ? `?${query}` : ''}`

  // Our own controller, so the deadline can abort the request. It must COMPOSE with a
  // caller-supplied `signal` rather than replace it — either source aborting has to
  // abort the request. `AbortSignal.any([signal, ours])` says exactly this in one line
  // and type-checks against the DOM lib, but jsdom 25 (the vitest environment) does
  // not implement it, so the caller's signal is forwarded by hand instead.
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) controller.abort(signal.reason)
  else signal?.addEventListener('abort', forwardAbort)

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  const init: RequestInit = { method, signal: controller.signal }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  try {
    const response = await fetch(url, init)

    if (!response.ok) {
      throw new ApiError(response.status, await parseErrorBody(response))
    }

    // ⚠ The `await` here is LOAD-BEARING, not stylistic noise. `fetch` RESOLVES as
    // soon as the response HEADERS arrive, and the stall this use case exists for is
    // in the BODY: with MongoDB unreachable the gateway answers `200 OK` +
    // `transfer-encoding: chunked`, writes `{"data":[` and never terminates the
    // stream. Written as `return parseJsonBody(...)`, the `return` completes the
    // `try` immediately and `finally` clears the timer while the body read is still
    // pending — disarming the deadline for precisely the phase that hangs, and
    // looking entirely correct while doing it. Awaiting INSIDE the `try` keeps the
    // abort armed across both phases; aborting the controller errors the response
    // stream, so a stalled `text()` rejects instead of hanging forever.
    return await parseJsonBody<T>(response)
  } catch (error) {
    // Our deadline fired: report it as a timeout rather than as the bare AbortError
    // the platform raises, which carries no hint that WE gave up. A caller-driven
    // abort is deliberately NOT rewritten — that abort is the caller's own intent,
    // not a server that failed to answer.
    if (timedOut) throw new ApiTimeoutError(method, REQUEST_TIMEOUT_MS)
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forwardAbort)
  }
}

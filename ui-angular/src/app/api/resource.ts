// Resource client factory (UC-INF-03).
//
// One canonical pattern for the five entity collections (organisations, persons,
// groups, duties, activities). Each client exposes: list, get, create, update,
// remove, lookup — binding the §5 wire shapes exactly.
//
// List/lookup responses are normalised to `{ data, pageToken }` for all five,
// including /organisations (the running gateway streams every list response
// through the same `{data, pageToken}` wrapper — §5, §UC-ORG-01). Writes wrap the
// item array under the plural key (`{ <plural>: [...] }`). Success codes: the
// caller of `request` resolves on ANY 2xx, so 201 (create/update) / 202 (delete)
// are accepted and an unexpected 200 on a write still resolves; non-2xx rejects.

import { request } from './http'
import { buildQuery } from './query'
import type { ListResponse, ObjectReference } from './types'

/**
 * Normalise whatever list envelope the gateway returns into `{data, pageToken}`.
 * The running service streams `{data, pageToken}`; we also tolerate a bare array
 * and the OpenAPI `{ <plural>: [...] }` shape (declared for /organisations and
 * the *_lookup responses) so binding is robust to either path.
 */
function normaliseList<T>(pluralKey: string, body: unknown): ListResponse<T> {
  if (Array.isArray(body)) {
    return { data: body as T[], pageToken: null }
  }
  if (body !== null && typeof body === 'object') {
    const obj = body as Record<string, unknown>
    const data = Array.isArray(obj.data)
      ? (obj.data as T[])
      : Array.isArray(obj[pluralKey])
        ? (obj[pluralKey] as T[])
        : []
    const pageToken = typeof obj.pageToken === 'string' ? obj.pageToken : null
    return { data, pageToken }
  }
  return { data: [], pageToken: null }
}

export interface ResourceClient<T, ListParams extends object, LookupBody, LookupOpts> {
  /** GET /{resource} — bound to `{data, pageToken}` (§5). */
  list(params?: ListParams): Promise<ListResponse<T>>
  /** GET /{resource}/{id}. */
  get(id: string): Promise<T>
  /** POST /{resource} — wrapped array `{ <plural>: items }`, expects 201. */
  create(items: T[]): Promise<void>
  /** PUT /{resource} — wrapped array `{ <plural>: items }`, expects 201. */
  update(items: T[]): Promise<void>
  /** DELETE /{resource} — `{ <plural>: refs }`, expects 202. */
  remove(refs: ObjectReference[]): Promise<void>
  /** POST /{resource}/lookup — bound to `{data, pageToken}`. */
  lookup(body: LookupBody, opts?: LookupOpts): Promise<ListResponse<T>>
}

export function createResourceClient<
  T,
  ListParams extends object,
  LookupBody,
  LookupOpts extends object,
>(base: string, pluralKey: string): ResourceClient<T, ListParams, LookupBody, LookupOpts> {
  return {
    async list(params?: ListParams): Promise<ListResponse<T>> {
      const query = params ? buildQuery(params) : ''
      const body = await request<unknown>(base, { query })
      return normaliseList<T>(pluralKey, body)
    },

    get(id: string): Promise<T> {
      return request<T>(`${base}/${encodeURIComponent(id)}`)
    },

    async create(items: T[]): Promise<void> {
      await request<void>(base, { method: 'POST', body: { [pluralKey]: items } })
    },

    async update(items: T[]): Promise<void> {
      await request<void>(base, { method: 'PUT', body: { [pluralKey]: items } })
    },

    async remove(refs: ObjectReference[]): Promise<void> {
      await request<void>(base, { method: 'DELETE', body: { [pluralKey]: refs } })
    },

    async lookup(body: LookupBody, opts?: LookupOpts): Promise<ListResponse<T>> {
      const query = opts ? buildQuery(opts) : ''
      const result = await request<unknown>(`${base}/lookup`, { method: 'POST', body, query })
      return normaliseList<T>(pluralKey, result)
    },
  }
}

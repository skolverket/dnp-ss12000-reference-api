// Paging helper (UC-INF-03, for REQ-UX-04 prefetch/accumulate).
//
// Iterate or accumulate `pageToken`-cursor pages. Given a fetch function that
// takes an optional pageToken and returns `{data, pageToken}`, these walk pages
// until `pageToken` is null. Kept minimal — no caching or concurrency here.

import type { ListResponse } from './types'

export type PageFetcher<T> = (pageToken?: string) => Promise<ListResponse<T>>

/** Async iterator over each page in cursor order. */
export async function* iteratePages<T>(fetchPage: PageFetcher<T>): AsyncGenerator<T[]> {
  let pageToken: string | undefined
  do {
    const page = await fetchPage(pageToken)
    yield page.data
    pageToken = page.pageToken ?? undefined
  } while (pageToken)
}

/** Accumulate every page's items into a single flat array. */
export async function accumulatePages<T>(fetchPage: PageFetcher<T>): Promise<T[]> {
  const all: T[] = []
  for await (const page of iteratePages(fetchPage)) {
    all.push(...page)
  }
  return all
}

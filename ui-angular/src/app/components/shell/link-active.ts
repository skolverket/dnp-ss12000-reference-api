import type { IsActiveMatchOptions } from '@angular/router'

/**
 * vue-router's active-link rule, for `routerLinkActive="router-link-active router-link-exact-active"`.
 *
 * Exact-active there means "same route record, same params"; the query and the hash are
 * ignored (so `/monitoring?tab=statistics` still marks Monitoring). Angular's `exact: true`
 * would compare the query too, and its default subset match would mark `/` on every page.
 * The route table is flat (no nested records), so vue-router's INCLUSIVE `router-link-active`
 * matched exactly the same links — which is why both classes share this one rule.
 */
export const VUE_LINK_ACTIVE: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'ignored',
  fragment: 'ignored',
  matrixParams: 'ignored',
}

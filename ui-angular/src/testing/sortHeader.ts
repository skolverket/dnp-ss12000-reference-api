// Shared test helper: the sortable column header of a kit DataTable, addressed by the
// label a reader sees (UC-INF-50).
//
// By LABEL rather than by position: `[n]` renumbers every call site the moment another
// column becomes sortable. Scoped by `.data-table__sort`, DataTable's own class on that
// button, rather than `thead button`, which would also sweep up the select-all checkbox.
//
// THROWS on no match, and on an ambiguous one: two headers sharing a label would silently
// sort whichever came first.
export function sortHeader(root: ParentNode, label: string): HTMLButtonElement {
  const headers = [...root.querySelectorAll<HTMLButtonElement>('thead .data-table__sort')]
  const matches = headers.filter((header) => header.textContent?.trim() === label)
  if (matches.length !== 1) {
    throw new Error(
      `expected exactly one sortable header labelled "${label}", found ${matches.length} ` +
        `among [${headers.map((header) => header.textContent?.trim()).join(' | ')}]`,
    )
  }
  return matches[0]
}

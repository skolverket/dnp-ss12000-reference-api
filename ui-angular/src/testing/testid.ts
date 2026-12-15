// Shared test helper: the ONE element carrying a given `data-testid`.
//
// D23 / UC-INF-74 — a `data-testid` is a contract with the tests that drive the app
// through it, and D24 (no Playwright) makes the unit suite the only place that contract can
// be enforced. So the specs that pin an id must FAIL when it is renamed or removed, and must
// not quietly settle for the first of two elements claiming it: within one view D23 asks
// for uniqueness, and a `querySelector()` that returns whichever came first cannot report a
// duplicate at all.
//
// Takes any element or document: `fixture.nativeElement`, a row already narrowed to, or
// `document.body` for dialog content that is not inside the fixture.

/** Every `data-testid` in the rendered DOM, in document order. */
export function testids(root: ParentNode): string[] {
  return [...root.querySelectorAll('[data-testid]')].map(
    (el) => el.getAttribute('data-testid') as string,
  )
}

/**
 * The single element whose `data-testid` is exactly `id`.
 *
 * THROWS on no match AND on an ambiguous one, listing the ids the screen really did
 * render — the id inventory in the message is what turns "the pin bit" into "the pin bit
 * for THIS reason". An id that has spread to a second element is as much a defect as one
 * that has gone, because every selector written against it then depends on document order.
 */
export function testid<E extends Element = HTMLElement>(root: ParentNode, id: string): E {
  const matches = root.querySelectorAll<E>(`[data-testid="${id}"]`)
  if (matches.length !== 1) {
    throw new Error(
      `expected exactly one element with data-testid="${id}", found ${matches.length} ` +
        `among [${testids(root).join(' | ')}]`,
    )
  }
  return matches[0]
}

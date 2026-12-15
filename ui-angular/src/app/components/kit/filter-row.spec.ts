import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The shared filters row (.filter-row in src/styles/base.css) — the STRUCTURE the
// alignment fix hangs on, and nothing more than that.
//
// WHAT THIS FILE CANNOT DO: the alignment itself is pure CSS, and jsdom loads no stylesheet
// and performs no layout. That has to be measured in a real browser, on each list screen, at
// a width where the row is on one line and again where it wraps.
//
// WHAT IT DOES PROVE is the half of the fix a future list screen can silently get wrong,
// because it is markup rather than CSS:
//   * a filters row uses the SHARED class instead of a re-typed local flex rule (six
//     byte-identical scoped copies made ONE mistake a defect on six pages at once), and
//   * a "Rensa filter" button sits inside a `.filter-row__actions` wrapper, which carries
//     the one-label-block offset without which the button lands on the LABEL line.
// The check below is deliberately keyed on the word "filter" in a selector; widening it to
// every `align-items: flex-end` would forbid a value that is legitimate elsewhere.
//
// The sources are read from disk relative to `process.cwd()` (every command runs from
// ui-angular/, 05 §2): vitest stubs CSS imports, so an import-based sweep would read empty
// strings and pass while asserting nothing. A view is its template (.html, plus .ts for an
// inline one) and its stylesheet (.css) — the Angular split of one Vue SFC.

const SRC_DIR = join(process.cwd(), 'src')
const VIEWS_DIR = join(SRC_DIR, 'app', 'views')

/** Every file under src/app/views, recursively. */
function viewFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? viewFiles(path) : [path]
  })
}

interface View {
  /** Path relative to src/app/views without extension, so a failure names the view. */
  name: string
  /** Template and class source (Vue: the whole SFC). */
  source: string
  /**
   * The stylesheet with CSS comments removed: the selector check reads "everything since the
   * previous rule" as the selector, and a comment MENTIONING a filter row would join it.
   */
  styles: string
}

const views: View[] = (() => {
  const byName = new Map<string, View>()
  for (const path of viewFiles(VIEWS_DIR)) {
    const match = /^(.*)\.(html|ts|css)$/.exec(path)
    if (!match || path.endsWith('.spec.ts')) continue
    const name = match[1].slice(VIEWS_DIR.length + 1).replace(/\\/g, '/')
    const view = byName.get(name) ?? { name, source: '', styles: '' }
    const content = readFileSync(path, 'utf8')
    if (match[2] === 'css') view.styles += content.replace(/\/\*[\s\S]*?\*\//g, '') + '\n'
    else view.source += content + '\n'
    byName.set(name, view)
  }
  return [...byName.values()]
})()

const baseCss = readFileSync(join(SRC_DIR, 'styles', 'base.css'), 'utf8')

/** The declarations of one class's rule, or `undefined` if that class is not declared. */
function ruleBody(css: string, className: string): string | undefined {
  return new RegExp(`\\.${className}\\s*\\{([^}]*)\\}`).exec(css)?.[1]
}

describe('shared filters row (.filter-row)', () => {
  // A sweep over an empty list passes and looks like coverage. If the walk above ever stops
  // finding views, this says so instead.
  it('finds the views and the rows that use the shared class', () => {
    expect(views.length).toBeGreaterThan(0)
    expect(views.filter((view) => view.source.includes('class="filter-row"'))).not.toEqual([])
  })

  it('declares the row and its action wrapper exactly once, in styles/base.css', () => {
    expect(ruleBody(baseCss, 'filter-row')).toBeDefined()
    expect(ruleBody(baseCss, 'filter-row__actions')).toBeDefined()
    expect(baseCss.match(/\.filter-row\s*\{/g)).toHaveLength(1)
    expect(baseCss.match(/\.filter-row__actions\s*\{/g)).toHaveLength(1)
  })

  // REQ-UX-14 applied to the one offset this fix introduces: it is a FormField label block,
  // so it is spelled as the tokens that block is made of, NOT as the length it computes to.
  it('offsets the action wrapper with tokens rather than a measured length', () => {
    const offset = /padding-top:([^;]*);/.exec(ruleBody(baseCss, 'filter-row__actions') ?? '')?.[1]
    expect(offset).toContain('var(--font-size-sm)')
    expect(offset).toContain('var(--line-height-normal)')
    expect(offset).toContain('var(--space-1)')
    expect(offset).not.toMatch(/\d+(?:px|rem|em|%)/)
  })

  // The regression that made this a six-page defect: a view re-stating the row's own
  // cross-axis alignment locally, where it can drift from the shared rule.
  it('leaves no view aligning a filter row on its own', () => {
    const offenders = views.flatMap((view) =>
      [...view.styles.matchAll(/([^{}]*filter[^{}]*)\{([^}]*)\}/g)]
        .filter(([, , body]) => /align-items\s*:/.test(body))
        .map(([, selector]) => `${view.name} — ${selector.trim()}`),
    )
    expect(offenders).toEqual([])
  })

  // Without the wrapper, a top-aligned row puts the clear button on the label line. This
  // sees only that both strings are in the same view, not that one nests inside the other.
  it('keeps every clear-filters button in a .filter-row__actions wrapper', () => {
    const offenders = views
      .filter((view) => view.source.includes('filters.clear'))
      .filter((view) => !view.source.includes('class="filter-row__actions"'))
      .map((view) => view.name)
    expect(offenders).toEqual([])
  })

  it('uses the action wrapper only inside a shared filter row', () => {
    const offenders = views
      .filter((view) => view.source.includes('class="filter-row__actions"'))
      .filter((view) => !view.source.includes('class="filter-row"'))
      .map((view) => view.name)
    expect(offenders).toEqual([])
  })
})

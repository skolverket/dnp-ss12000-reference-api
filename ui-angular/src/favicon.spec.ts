import { describe, it, expect } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// UC-INF-53 — the browser must never have to GUESS where this app's icon is.
//
// THE DEFECT. With no `<link rel="icon">` in a page, browsers fall back to probing
// `/favicon.ico` at the SITE ROOT. Nothing serves that path: DataIngestGatewayVerticle
// registers `/ui/*` above its dispatch regex, so `/favicon.ico` falls through, resolves
// "favicon.ico" as a SERVICE NAME and fails — two ERROR lines per request. A measured
// 96-minute session logged 1962 ERROR lines, 100% favicon, burying the real errors. The
// client side was always fine (a clean 404), so the damage is purely to observability.
//
// WHY THIS FILE IS NOT "assert the asset exists". The tempting fix — drop favicon.svg in
// public/ and stop — SHIPS A FILE AND CHANGES NOTHING, because vite.config.ts sets
// `base: '/ui/'` and Maven copies ui/dist into the jar's webroot/ingest, so the asset is
// served at `/ui/favicon.svg`: a path no browser ever guesses. (Angular port: the same holds
// with `baseHref: '/ui/'` in angular.json and ui-angular/dist copied into the jar.) A file-exists assertion is
// green for that exact non-fix. So the contract asserted here is the LINKAGE — index.html
// declares an icon, and what it declares resolves to a real file — which is false for
// both halves of the trap:
//   * asset in public/ but no <link rel="icon">   -> "declares an icon link" fails
//   * <link> pointing at a path the build cannot produce -> "resolves to a file" fails
//
// WHAT IT STILL CANNOT SEE. Whether a real browser then stops probing the root is
// observable only in the gateway log, not from here; that measurement stays manual. This
// guard covers the structural half, which is the half that silently regresses.

// The spec runs from a bundle, so `import.meta.url` is not this file: `ng test` runs with the
// workspace (ui-angular/) as the working directory.
const UI_DIR = process.cwd()

const indexHtml = readFileSync(join(UI_DIR, 'src', 'index.html'), 'utf8')
const angularJson = JSON.parse(readFileSync(join(UI_DIR, 'angular.json'), 'utf8'))
const baseHref: string =
  angularJson.projects['provisioning-reference-ui'].architect.build.options.baseHref

/**
 * The `href`s of every icon link in an HTML document, read the way a browser reads them.
 *
 * Parsing with DOMParser rather than a regex is deliberate: the consumer of this markup IS
 * an HTML parser, so anything it would ignore (a commented-out tag, for instance) must be
 * ignored here too — a regex would happily match inside the comment that documents the tag.
 *
 * `rel` is a space-separated token list, so `rel="shortcut icon"` and `rel="alternate icon"`
 * count. The filtering is done in JS rather than with a `[rel~='icon']` selector because CSS
 * attribute matching is case-SENSITIVE for `rel` values, and `rel="ICON"` is still valid HTML.
 */
function declaredIconHrefs(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')

  return Array.from(doc.querySelectorAll('link'))
    .filter((link) => (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes('icon'))
    .map((link) => link.getAttribute('href') ?? '')
}

/**
 * The source file a declared `href` will be built from, or `null` if there is none.
 *
 * Two candidates, because Vite has two legitimate ways to answer a root-absolute URL and
 * pinning only one would make this a test of taste rather than of reachability: `public/`
 * (copied verbatim to the dist root) and a path under the project root (bundled + hashed).
 * Requiring a non-EMPTY file as well, since a zero-byte icon is reachable and still broken.
 *
 * Query and hash are stripped first: `/favicon.svg?v=2` is a cache-buster, not a filename.
 */
function sourceFileFor(href: string): string | null {
  const path = href.replace(/[?#].*$/, '')

  for (const candidate of [join(UI_DIR, 'public', path), join(UI_DIR, path)]) {
    try {
      if (statSync(candidate).size > 0) return candidate
    } catch {
      // Not this candidate; fall through and report null if neither exists.
    }
  }

  return null
}

describe('favicon (UC-INF-53)', () => {
  // The primary assertion, and the one that fails for "asset in public/, no link tag".
  it('declares at least one icon link in index.html', () => {
    expect(declaredIconHrefs(indexHtml)).not.toEqual([])
  })

  // Canary for the extractor: it must DISCRIMINATE, not just return something. Without this,
  // a selector that matched every <link> would keep the test above green forever while the
  // icon link itself was gone — the same "green over nothing" failure mode as the i18n guards.
  it('finds icon links only where there are icon links', () => {
    expect(declaredIconHrefs('<head><link rel="stylesheet" href="/a.css" /></head>')).toEqual([])
    expect(declaredIconHrefs('<head><link rel="shortcut icon" href="/a.ico" /></head>')).toEqual([
      '/a.ico',
    ])
    // An HTML parser drops this; a regex over the source would not. index.html carries a
    // long explanatory comment right next to the real tag, so this case is not hypothetical.
    expect(declaredIconHrefs('<head><!-- <link rel="icon" href="/a.ico" /> --></head>')).toEqual([])
  })

  // The other half of the trap: a tag pointing at a path the build cannot produce.
  it('points every icon link at a file that exists in the source tree', () => {
    const dangling = declaredIconHrefs(indexHtml).filter((href) => sourceFileFor(href) === null)
    expect(dangling).toEqual([])
  })

  // Canary for the resolver, so the assertion above is known to be capable of failing.
  it('reports a dangling href as dangling', () => {
    expect(sourceFileFor('/no-such-icon-9f3a.svg')).toBeNull()
  })

  // ANGULAR PORT (re-expressed; the Vue title is kept, D12). The contract is unchanged —
  // on EVERY deep link the declared href must resolve to the one path the gateway serves,
  // /ui/favicon.svg — but the spelling that achieves it flipped. Vite rewrote a leading `/`
  // through `base: '/ui/'`; the Angular CLI does not, so `/favicon.svg` would now hit the
  // site root. Instead the build rewrites the `<base>` tag's href to `/ui/` (angular.json
  // `baseHref`), and a RELATIVE href resolves against that base, not against the document
  // URL. So this asserts the resolution itself, from a deep link, plus what would defeat it:
  // a root-absolute or protocol-relative/off-site href (this UI is served from a jar on an
  // internal network and must not depend on a CDN), and a missing `<base>` tag — the build
  // only rewrites an existing one, it never adds it (found in a real browser: without the
  // tag the router matched `/ui/...` against `**` and the icon was fetched from the root).
  it('declares each icon href as a root-absolute path, so deep links resolve it', () => {
    expect(baseHref).toBe('/ui/')
    const head = new DOMParser().parseFromString(indexHtml, 'text/html').head
    const base = head.querySelector('base')
    expect(base?.getAttribute('href')).toBe('/')
    // Above every URL-bearing element, or those would resolve before the base applies.
    const firstUrl = head.querySelector('link[href], script[src]')!
    expect(base!.compareDocumentPosition(firstUrl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const deepLink = new URL('http://gateway:8889/ui/persons/1234/edit')
    for (const href of declaredIconHrefs(indexHtml)) {
      expect(/^([a-z]+:)?\/\//i.test(href), `${href} must stay on this origin`).toBe(false)
      expect(href.startsWith('/'), `${href} must be relative to <base href>`).toBe(false)
      const resolved = new URL(href, new URL(baseHref, deepLink))
      expect(resolved.origin + resolved.pathname).toBe(`http://gateway:8889/ui/${href}`)
      expect(sourceFileFor(href)).toBe(join(UI_DIR, 'public', href))
    }
  })
})

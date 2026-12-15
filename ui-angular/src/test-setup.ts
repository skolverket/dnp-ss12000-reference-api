// Runs before every spec file (angular.json → test.options.setupFiles), after TestBed init.
import { afterEach, beforeEach, vi } from 'vitest'
import { i18n } from '@/i18n'
import { clearToasts } from './testing/helpers'
import { reportMissingKey } from './testing/mountWithI18n'

// All spec files share one module graph (`isolate: false`), so module state outlives a test.
// Toasts go first: their timers may be fake ones, cleared while the fakes are still installed.
afterEach(() => {
  clearToasts()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// jsdom's fetch only rejects, which app code turns into a quiet failure path. A spec that
// talks to the API stubs `fetch` or spies on the clients; reaching this one fails the test.
const unexpectedFetches: string[] = []
globalThis.fetch = async (input: RequestInfo | URL) => {
  unexpectedFetches.push(input instanceof Request ? input.url : String(input))
  throw new Error(`unexpected real fetch in a test: ${unexpectedFetches.at(-1)}`)
}
afterEach(() => {
  const urls = unexpectedFetches.splice(0)
  if (urls.length > 0) throw new Error(`unexpected real fetch in a test: ${urls.join(', ')}`)
})

// UC-INF-45: a key absent from BOTH catalogs fails the spec that rendered it. In Vue this was
// installed per mount by mountWithI18n; the translator is module-level now, so it is one hook.
i18n.missing = reportMissingKey

// Every spec starts in the primary language, as createTestI18n() did.
beforeEach(() => i18n.locale.set('sv-SE'))

// jsdom 31 implements neither <dialog>'s methods nor the Popover API (measured), and has no
// scrollIntoView. Minimal stand-ins: state and events only; jsdom has no top layer to render.
const dialog = HTMLDialogElement.prototype
dialog.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
dialog.close ??= function (this: HTMLDialogElement) {
  if (!this.open) return
  this.open = false
  this.dispatchEvent(new Event('close'))
}

// The app only ever calls showPopover().
HTMLElement.prototype.showPopover ??= function () {}

Element.prototype.scrollIntoView ??= function () {}

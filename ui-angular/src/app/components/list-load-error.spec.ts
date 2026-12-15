import { describe, it, expect, vi } from 'vitest'
import { i18n, t } from '@/i18n'
import { mountWithI18n } from '../../testing/mountWithI18n'
import { ListLoadError } from './list-load-error'

// UC-INF-29 — the shared list error state. ONE component behind all seven list views,
// so the properties every one of them depends on are pinned once here rather than seven
// times over: the DOM seam the view specs assert on, the REQ-UX-18 button variant, the
// retry contract, and the fact that both catalogs actually carry the copy.
async function mount() {
  const fixture = await mountWithI18n(ListLoadError)
  return fixture.nativeElement as HTMLElement
}

describe('ListLoadError (UC-INF-29)', () => {
  it('names the failure AND says it is not an empty list', async () => {
    const el = await mount()

    expect(el.textContent).toContain('Listan kunde inte hämtas')
    // The one thing the user cannot work out for themselves, and the whole point of the
    // state: the screen is not making a claim about what exists.
    expect(el.textContent).toContain('Det är inte samma sak som en tom lista')
  })

  it('carries the class the seven view specs branch on, so error and empty are distinguishable', async () => {
    const el = await mount()

    expect(el.querySelector('.list-load-error')).not.toBeNull()
  })

  it('pairs the error tokens with an icon, so the state survives greyscale (REQ-UX-07/17)', async () => {
    const el = await mount()

    const icon = el.querySelector('.list-load-error__icon')
    expect(icon).not.toBeNull()
    // Decorative: the headline beside it already carries the meaning in words.
    expect(icon!.getAttribute('aria-hidden')).toBe('true')
  })

  it('announces politely, not assertively — `presentError` already toasted once', async () => {
    const el = await mount()

    // `role="alert"` would say the same thing a second time, out of nowhere, seconds
    // after the toast that already said it.
    expect(el.querySelector('.list-load-error')!.getAttribute('role')).toBe('status')
  })

  it('offers exactly one SECONDARY retry and adds no primary (REQ-UX-18)', async () => {
    const el = await mount()

    // Five of the seven host views have already spent their one primary on a create
    // action, which is still in the header in this state — so this component must add
    // none. The other two carry zero primaries and must keep carrying zero.
    expect(el.querySelectorAll('.app-button--primary')).toHaveLength(0)
    const retries = el.querySelectorAll('.app-button--secondary')
    expect(retries).toHaveLength(1)
    expect(retries[0].textContent?.trim()).toBe('Försök igen')
  })

  it('emits `retry` so the host runs its own load() — this component fetches nothing', async () => {
    const fixture = await mountWithI18n(ListLoadError)
    const retry = vi.fn()
    fixture.componentInstance.retry.subscribe(retry)

    ;(fixture.nativeElement as HTMLElement).querySelector('button')!.click()

    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('has every `lists` string in both catalogs', () => {
    // Shared copy, so a missing key would print a key path on all seven screens at once.
    const keys = ['lists.loadFailed', 'lists.loadFailedDescription', 'lists.retry']
    for (const locale of ['sv-SE', 'en'] as const) {
      i18n.locale.set(locale)
      for (const key of keys) {
        const label = t(key)
        expect(label, `${locale} / ${key}`).not.toBe(key)
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })
})

import { provideRouter } from '@angular/router'
import { describe, expect, it } from 'vitest'
import { mountWithI18n, settle } from '../../testing/mountWithI18n'
import { KitView } from './kit-view'

// Not in the Vue suite (kit-view.ts has no spec): a smoke test that the dev-only kitchen sink
// renders every kit component through its real Angular call site, so a kit API change that
// breaks this showcase fails here instead of only on /kit in a browser.
describe('KitView (dev-only /kit)', () => {
  it('renders every kit component without errors', async () => {
    const fixture = await mountWithI18n(KitView, { providers: [provideRouter([])] })
    const root = fixture.nativeElement as HTMLElement
    const count = (selector: string) => root.querySelectorAll(selector).length

    expect([...root.querySelectorAll('.kit__heading')].map((h) => h.textContent?.trim())).toEqual([
      'AppButton',
      'FormField + TextInput + SelectField',
      'AppCheckbox',
      'AppDialog + AppDrawer',
      'Toasts (useToast)',
      'AppBadge',
      'AppTabs',
      'EmptyState',
      'AppSkeleton',
      'DataTable',
      'SaveBar',
    ])
    expect(count('.app-button--primary')).toBeGreaterThan(0)
    expect(count('.form-field')).toBe(3)
    expect(count('input.text-input')).toBe(2)
    expect(count('button.select-field__trigger[role="combobox"]')).toBe(1)
    expect(count('button.app-checkbox[role="checkbox"]')).toBe(8)
    expect(count('.app-badge')).toBe(5)
    expect(count('.app-tabs [role="tab"]')).toBe(2)
    expect(count('.empty-state')).toBe(1)
    expect(count('.app-skeleton')).toBe(2)
    expect(count('table.data-table tbody tr')).toBe(3)
    expect(count('.save-bar')).toBe(1)
    // The select-all box is derived from the rows: one of three selected.
    expect(root.querySelector('[aria-label="Markera alla"]')?.getAttribute('aria-checked')).toBe(
      'mixed',
    )

    // Overlays are absent while closed and render on demand.
    expect(count('dialog')).toBe(0)
    const open = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Open confirm dialog',
    )!
    open.click()
    await settle(fixture)
    expect(root.querySelector('dialog.app-dialog__content')?.textContent).toContain(
      'Bekräfta ändringen',
    )
  })
})

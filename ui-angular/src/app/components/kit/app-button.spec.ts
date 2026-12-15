import { Component, input } from '@angular/core'
import { describe, expect, it } from 'vitest'
import { mountWithI18n } from '../../../testing/mountWithI18n'
import { AppButton } from './app-button'

// The host IS the <button>, so a caller's (click) is the Vue `click` emit.
@Component({
  imports: [AppButton],
  template: `<button
    app-button
    [variant]="variant()"
    [disabled]="disabled()"
    [loading]="loading()"
    (click)="clicks = clicks + 1"
  >
    Spara
  </button>`,
})
class Host {
  readonly variant = input<'primary' | 'secondary' | 'danger'>('secondary')
  readonly disabled = input(false)
  readonly loading = input(false)
  clicks = 0
}

async function mountButton(inputs: Record<string, unknown> = {}) {
  const fixture = await mountWithI18n(Host, { inputs })
  const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement
  return { fixture, button }
}

describe('AppButton', () => {
  it.each(['primary', 'secondary', 'danger'] as const)(
    'renders the %s variant',
    async (variant) => {
      const { button } = await mountButton({ variant })
      expect(button.classList).toContain(`app-button--${variant}`)
      expect(button.textContent?.trim()).toBe('Spara')
    },
  )

  it('emits click when enabled', async () => {
    const { fixture, button } = await mountButton()
    button.click()
    expect(fixture.componentInstance.clicks).toBe(1)
  })

  it('blocks click when disabled', async () => {
    const { fixture, button } = await mountButton({ disabled: true })
    expect(button.hasAttribute('disabled')).toBe(true)
    button.click()
    expect(fixture.componentInstance.clicks).toBe(0)
  })

  it('blocks click and shows a spinner when loading', async () => {
    const { fixture, button } = await mountButton({ loading: true })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.querySelector('.app-button__spinner')).not.toBeNull()
    button.click()
    expect(fixture.componentInstance.clicks).toBe(0)
  })
})

describe('AppButton — host element (Angular port)', () => {
  it('renders type, the base class and no aria-busy by default', async () => {
    const { button } = await mountButton()
    expect(button.getAttribute('type')).toBe('button')
    expect(button.classList).toContain('app-button')
    expect(button.hasAttribute('aria-busy')).toBe(false)
    expect(button.querySelector('.app-button__spinner')).toBeNull()
  })
})

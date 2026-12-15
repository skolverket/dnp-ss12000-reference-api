import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { beforeEach, describe, expect, it } from 'vitest'
import { OPEN_DATA_ENVIRONMENT_KEY } from '@/api'
import { SelectField } from '@/components/kit'
import { setSkolverketEnvironment, skolverketCustomUrl, skolverketEnvironment } from '@/composables'
import { settle } from '../../../testing/mountWithI18n'
import { stubLocalStorage } from '../../../testing/helpers'
import { SkolverketEnvironmentSwitcher } from './skolverket-environment-switcher'

beforeEach(() => {
  // The environment is one module-level value and is stored: start every test on PROD, and
  // keep what a test stores away from the next one.
  stubLocalStorage()
  setSkolverketEnvironment('prod')
})

async function mount() {
  const fixture = TestBed.createComponent(SkolverketEnvironmentSwitcher)
  fixture.componentRef.setInput('instance', 'sidebar')
  await settle(fixture)
  const select = fixture.debugElement.query(By.directive(SelectField))
    .componentInstance as SelectField
  return { fixture, select, root: fixture.nativeElement as HTMLElement }
}

describe('SkolverketEnvironmentSwitcher', () => {
  it('shows PROD by default and offers the three environments and a custom one, each naming Skolverket', async () => {
    const { select, root } = await mount()

    expect(select.value()).toBe('prod')
    expect(select.options()).toEqual([
      { value: 'prod', label: 'Skolverket: produktion' },
      { value: 'test', label: 'Skolverket: test' },
      { value: 'dev', label: 'Skolverket: utveckling' },
      { value: 'custom', label: 'Skolverket: egen URL' },
    ])
    // The address field belongs to the custom choice alone.
    expect(root.querySelector('[data-testid="sidebar-skolverket-custom-url"]')).toBeNull()
    // No visible label, so the control is named for assistive technology.
    expect(
      root
        .querySelector('[data-testid="sidebar-skolverket-environment"]')!
        .getAttribute('aria-label'),
    ).toBe('Skolverkets miljö för öppna data')
  })

  it('a choice becomes the app-wide environment and is remembered in this browser', async () => {
    const { fixture, select } = await mount()

    select.value.set('dev')
    await settle(fixture)

    expect(skolverketEnvironment()).toBe('dev')
    expect(localStorage.getItem(OPEN_DATA_ENVIRONMENT_KEY)).toBe('dev')
    expect(select.value()).toBe('dev')

    setSkolverketEnvironment('prod')
  })

  it('the custom choice asks for an address: a usable one is stored and read from, another is refused', async () => {
    const { fixture, select, root } = await mount()
    const urlInput = () =>
      root.querySelector<HTMLInputElement>('[data-testid="sidebar-skolverket-custom-url"]')!
    const error = () => root.querySelector('[data-testid="sidebar-skolverket-custom-url-error"]')
    async function commit(text: string) {
      urlInput().value = text
      urlInput().dispatchEvent(new Event('change'))
      await settle(fixture)
    }

    select.value.set('custom')
    await settle(fixture)
    expect(urlInput().getAttribute('aria-label')).toBe('Egen URL till Skolverkets öppna data')

    await commit('https://open-data.example.test/v1/')
    expect(skolverketEnvironment()).toBe('custom')
    expect(skolverketCustomUrl()).toBe('https://open-data.example.test/v1')
    // Shown back as stored.
    expect(urlInput().value).toBe('https://open-data.example.test/v1')
    expect(error()).toBeNull()

    await commit('not an address')
    expect(error()!.getAttribute('role')).toBe('alert')
    expect(error()!.textContent).toContain('https:// eller http://')
    expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    // The address in force is untouched.
    expect(skolverketCustomUrl()).toBe('https://open-data.example.test/v1')

    // Leaving the custom choice hides the field, and the refusal goes with it: back on it,
    // the stored address shows without the error.
    select.value.set('prod')
    await settle(fixture)
    expect(root.querySelector('[data-testid="sidebar-skolverket-custom-url"]')).toBeNull()

    select.value.set('custom')
    await settle(fixture)
    expect(urlInput().value).toBe('https://open-data.example.test/v1')
    expect(error()).toBeNull()
    expect(urlInput().getAttribute('aria-invalid')).toBeNull()

    setSkolverketEnvironment('prod')
  })
})

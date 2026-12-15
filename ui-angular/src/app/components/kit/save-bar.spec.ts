import { Component, input } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { testids } from '../../../testing/testid'
import { AppButton } from './app-button'
import { SaveBar, SaveBarError } from './save-bar'

@Component({
  imports: [SaveBar],
  template: `<app-save-bar
    [error]="error()"
    [saveDisabled]="saveDisabled()"
    [loading]="loading()"
    (save)="saves = saves + 1"
    (cancel)="cancels = cancels + 1"
  />`,
})
class Host {
  readonly error = input<string>()
  readonly saveDisabled = input(false)
  readonly loading = input(false)
  saves = 0
  cancels = 0
}

// Vue's `#error` slot.
@Component({
  imports: [SaveBar, SaveBarError],
  template: `<app-save-bar><span app-save-bar-error>Slot-fel</span></app-save-bar>`,
})
class SlotHost {}

// TestBed.createComponent rather than mountWithI18n: several tests mount more than once.
async function mountSaveBar(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(Host)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  return fixture
}

async function mountSlot() {
  const fixture = TestBed.createComponent(SlotHost)
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

const find = (root: HTMLElement, selector: string) => root.querySelector<HTMLElement>(selector)
const get = (root: HTMLElement, selector: string) => {
  const el = find(root, selector)
  if (!el) throw new Error(`no ${selector}`)
  return el
}

describe('SaveBar (kit)', () => {
  it('renders a primary Save and a quiet Cancel', async () => {
    const fixture = await mountSaveBar()
    const root = fixture.nativeElement
    expect(fixture.debugElement.queryAll(By.directive(AppButton))).toHaveLength(2)
    // Cancel is secondary (quiet); Save is the only primary/filled button.
    expect(get(root, '.app-button--secondary').textContent?.trim()).toBe('Avbryt')
    expect(get(root, '.app-button--primary').textContent?.trim()).toBe('Spara')
    expect(root.querySelectorAll('.app-button--primary')).toHaveLength(1)
  })

  it('emits save and cancel', async () => {
    const fixture = await mountSaveBar()
    get(fixture.nativeElement, '.app-button--primary').click()
    get(fixture.nativeElement, '.app-button--secondary').click()
    expect(fixture.componentInstance.saves).toBe(1)
    expect(fixture.componentInstance.cancels).toBe(1)
  })

  it('shows the form-level error from the error prop', async () => {
    const fixture = await mountSaveBar({ error: 'Kunde inte spara.' })
    const error = get(fixture.nativeElement, '.save-bar__error')
    expect(error.textContent).toContain('Kunde inte spara.')
    expect(error.getAttribute('role')).toBe('alert')
  })

  it('renders custom error slot content', async () => {
    const root = await mountSlot()
    expect(get(root, '.save-bar__error').textContent).toContain('Slot-fel')
  })

  it('hides the error region when there is no error', async () => {
    const fixture = await mountSaveBar()
    expect(find(fixture.nativeElement, '.save-bar__error')).toBeNull()
  })

  it('disables Save when saveDisabled is set', async () => {
    const fixture = await mountSaveBar({ saveDisabled: true })
    expect(get(fixture.nativeElement, '.app-button--primary').hasAttribute('disabled')).toBe(true)
  })

  it('shows a spinner and disables both actions while loading', async () => {
    const fixture = await mountSaveBar({ loading: true })
    const save = get(fixture.nativeElement, '.app-button--primary')
    expect(save.getAttribute('aria-busy')).toBe('true')
    expect(find(save, '.app-button__spinner')).not.toBeNull()
    // Cancel is disabled during the write so the user cannot bail mid-flight.
    expect(get(fixture.nativeElement, '.app-button--secondary').hasAttribute('disabled')).toBe(true)
  })
})

// data-testid (D23 / UC-INF-74 phase 2a): the three ids every entity form shares, defined in
// this component so a create form and its edit twin cannot answer to different selectors.
describe('SaveBar data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('names save and cancel on the real <button> elements', async () => {
    const root = (await mountSaveBar()).nativeElement as HTMLElement

    const save = get(root, '[data-testid="save"]')
    const cancel = get(root, '[data-testid="cancel"]')
    expect(save.tagName).toBe('BUTTON')
    expect(cancel.tagName).toBe('BUTTON')
    expect(save.classList).toContain('app-button--primary')
    expect(cancel.classList).toContain('app-button--secondary')
    expect(save.getAttribute('type')).toBe('submit')
  })

  it('drives the emits through the ids', async () => {
    const fixture = await mountSaveBar()
    get(fixture.nativeElement, '[data-testid="save"]').click()
    get(fixture.nativeElement, '[data-testid="cancel"]').click()
    expect(fixture.componentInstance.saves).toBe(1)
    expect(fixture.componentInstance.cancels).toBe(1)
  })

  it('exposes form-error only while a form-level error is shown', async () => {
    expect(find((await mountSaveBar()).nativeElement, '[data-testid="form-error"]')).toBeNull()

    const fromProp = (await mountSaveBar({ error: 'Kunde inte spara.' })).nativeElement
    const error = get(fromProp, '[data-testid="form-error"]')
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toContain('Kunde inte spara.')

    // The slot path renders the same paragraph, so it carries the id too.
    expect(get(await mountSlot(), '[data-testid="form-error"]').textContent).toContain('Slot-fel')
  })

  // Re-expressed for Angular: no console warning or error at all while rendering the ids.
  it('emits no extraneous-attribute warning for the ids it sets', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const fixture = await mountSaveBar({ error: 'Kunde inte spara.' })
    expect(testids(fixture.nativeElement)).toEqual(['form-error', 'cancel', 'save'])

    expect([...warn.mock.calls, ...consoleError.mock.calls]).toEqual([])
  })
})

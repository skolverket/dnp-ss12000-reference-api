import { Component, input } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { AppCheckbox } from './app-checkbox'
import type { CheckboxState } from './types'

// The host IS the <button role="checkbox">, so every assertion goes through that one element.
// `emitted` collects the `checkedChange` values (Vue's update:modelValue).
@Component({
  imports: [AppCheckbox],
  template: `<button
    app-checkbox
    [attr.id]="id()"
    [checked]="checked()"
    [disabled]="disabled()"
    [attr.aria-label]="ariaLabel()"
    [attr.aria-describedby]="ariaDescribedby()"
    (checkedChange)="emitted.push($event)"
  ></button>`,
})
class Host {
  readonly checked = input<CheckboxState>(false)
  readonly disabled = input(false)
  readonly id = input<string>()
  readonly ariaLabel = input<string>()
  readonly ariaDescribedby = input<string>()
  readonly emitted: CheckboxState[] = []
}

// TestBed.createComponent rather than mountWithI18n: several tests mount twice.
async function mountCheckbox(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(Host)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  const control = fixture.nativeElement.querySelector('button') as HTMLButtonElement
  return { fixture, control, emitted: fixture.componentInstance.emitted }
}

afterEach(() => {
  document.querySelectorAll('label').forEach((label) => label.remove())
})

describe('AppCheckbox (UC-BULK-01) — state and aria-checked', () => {
  it('renders an unchecked box as a role=checkbox button with no indicator glyph', async () => {
    const { fixture, control } = await mountCheckbox({ checked: false })

    expect(control.getAttribute('role')).toBe('checkbox')
    expect(control.getAttribute('aria-checked')).toBe('false')
    expect(control.getAttribute('data-state')).toBe('unchecked')
    expect(fixture.nativeElement.querySelector('.app-checkbox__glyph')).toBeNull()
  })

  it('renders a checked box as aria-checked="true" with a tick', async () => {
    const { control } = await mountCheckbox({ checked: true })

    expect(control.getAttribute('aria-checked')).toBe('true')
    expect(control.getAttribute('data-state')).toBe('checked')
    expect(control.querySelector('.app-checkbox__glyph')!.classList).toContain('lucide-check')
  })

  // The state UC-BULK-02's select-all header needs; the dash keeps it distinguishable from
  // checked without relying on color (REQ-UX-17), which is why the glyph is asserted.
  it('renders the indeterminate box as aria-checked="mixed" with a dash, not a tick', async () => {
    const { control } = await mountCheckbox({ checked: 'indeterminate' })

    expect(control.getAttribute('aria-checked')).toBe('mixed')
    expect(control.getAttribute('data-state')).toBe('indeterminate')
    const glyph = control.querySelector('.app-checkbox__glyph')!
    expect(glyph.classList).toContain('lucide-minus')
    expect(glyph.classList).not.toContain('lucide-check')
  })

  it('emits the toggled value on click', async () => {
    const unchecked = await mountCheckbox({ checked: false })
    unchecked.control.click()
    expect(unchecked.emitted).toEqual([true])

    const checked = await mountCheckbox({ checked: true })
    checked.control.click()
    expect(checked.emitted).toEqual([false])
  })

  // Select-all semantics: from "some selected", the click selects everything.
  it('resolves indeterminate to true on click, never to false', async () => {
    const { control, emitted } = await mountCheckbox({ checked: 'indeterminate' })
    control.click()
    expect(emitted).toEqual([true])
  })

  it('does not toggle while disabled', async () => {
    const { control, emitted } = await mountCheckbox({ checked: false, disabled: true })

    expect(control.hasAttribute('disabled')).toBe(true)
    control.click()
    expect(emitted).toEqual([])
  })
})

describe('AppCheckbox (UC-BULK-01) — labelling and keyboard', () => {
  // The control is a <button>, a labelable element, so `for` associates natively.
  it('is associated with and toggled by an adjacent <label for>', async () => {
    const label = document.createElement('label')
    label.setAttribute('for', 'cb-enrolment')
    label.textContent = 'Avbruten'
    document.body.appendChild(label)

    const { control, emitted } = await mountCheckbox({ checked: false, id: 'cb-enrolment' })

    expect(label.control).toBe(control)
    label.click()
    expect(emitted).toEqual([true])
  })

  // The select-all header cell has no visible text, so the name comes from aria-label.
  it('forwards aria-label and aria-describedby to the control', async () => {
    const { control } = await mountCheckbox({
      checked: false,
      ariaLabel: 'Markera alla',
      ariaDescribedby: 'bulk-hint',
    })

    expect(control.getAttribute('aria-label')).toBe('Markera alla')
    expect(control.getAttribute('aria-describedby')).toBe('bulk-hint')
  })

  // jsdom does not turn a synthesised Space keydown into a click, so keyboard reachability is
  // asserted structurally: a real, focusable <button> with no tabindex override.
  it('is a focusable native button in the tab order', async () => {
    const { control } = await mountCheckbox({ checked: false })

    expect(control.tagName).toBe('BUTTON')
    expect(control.getAttribute('type')).toBe('button')
    expect(control.getAttribute('tabindex')).toBeNull()

    control.focus()
    expect(document.activeElement).toBe(control)
  })

  // Space toggles a checkbox, Enter does not (and on a form it would submit).
  it('cancels Enter so it cannot activate the control', async () => {
    const { control, emitted } = await mountCheckbox({ checked: false })
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })

    control.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(emitted).toEqual([])
  })
})

describe('AppCheckbox (UC-BULK-01) — scoped-style plumbing (C8)', () => {
  /*
   * Re-expressed for Angular: the Vue spec pinned reka forwarding the `data-v-*` scope id onto
   * the control. Here the control is this component's HOST, so the `:host` rules need its
   * `_nghost-*` attribute, and `.app-checkbox__glyph` needs the matching `_ngcontent-*`.
   * jsdom applies no CSS; this proves only that the selectors CAN match.
   */
  it('keeps this component scope id on the control and glyph reka renders', async () => {
    const { control } = await mountCheckbox({ checked: true })
    const suffixes = (el: Element, prefix: string) =>
      el
        .getAttributeNames()
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length))

    expect(control.classList.contains('app-checkbox')).toBe(true)
    expect(suffixes(control, '_nghost-')).toHaveLength(1)

    const glyph = control.querySelector('.app-checkbox__glyph')!
    expect(suffixes(glyph, '_ngcontent-')).toEqual(suffixes(control, '_nghost-'))
  })
})

describe('AppCheckbox — replaces reka CheckboxRoot (Angular port)', () => {
  it('sets data-disabled while disabled and none otherwise', async () => {
    const disabled = await mountCheckbox({ checked: true, disabled: true })
    expect(disabled.control.getAttribute('data-disabled')).toBe('')

    const enabled = await mountCheckbox({ checked: true })
    expect(enabled.control.hasAttribute('data-disabled')).toBe(false)
  })

  it('follows the bound value: tick, then dash, then no glyph', async () => {
    const { fixture, control } = await mountCheckbox({ checked: true })
    expect(control.querySelector('.lucide-check')).not.toBeNull()

    fixture.componentRef.setInput('checked', 'indeterminate')
    await settle(fixture)
    expect(control.querySelector('.lucide-minus')).not.toBeNull()
    expect(control.getAttribute('data-state')).toBe('indeterminate')

    fixture.componentRef.setInput('checked', false)
    await settle(fixture)
    expect(control.querySelector('.app-checkbox__glyph')).toBeNull()
    expect(control.getAttribute('aria-checked')).toBe('false')
  })

  it('toggles back and forth on repeated clicks', async () => {
    const { fixture, control, emitted } = await mountCheckbox({ checked: false })
    control.click()
    await settle(fixture)
    expect(control.getAttribute('aria-checked')).toBe('true')
    control.click()
    await settle(fixture)
    expect(emitted).toEqual([true, false])
    expect(control.getAttribute('data-state')).toBe('unchecked')
  })

  it('does not cancel Space, which the native button turns into a click', async () => {
    const { control } = await mountCheckbox({ checked: false })
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    control.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
})

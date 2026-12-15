import { Component, input } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { testids } from '../../../testing/testid'
import { FormField } from './form-field'
import { SelectField } from './select-field'
import { TextInput } from './text-input'

interface FieldProps {
  label: string
  helper?: string
  error?: string
  required?: boolean
  testid?: string
}

// form-field.ts handed id/describedBy/invalid/testid to its slot and the host bound them on the
// TextInput; here the TextInput takes them from FORM_FIELD, so the host binds nothing.
@Component({
  imports: [FormField, TextInput],
  template: `<app-form-field
    [label]="fieldProps().label"
    [helper]="fieldProps().helper"
    [error]="fieldProps().error"
    [required]="fieldProps().required"
    [testid]="fieldProps().testid"
  >
    <input app-text-input />
  </app-form-field>`,
})
class Host {
  readonly fieldProps = input.required<FieldProps>()
}

// TestBed.createComponent rather than mountWithI18n: several tests mount more than once.
async function mountField(fieldProps: FieldProps): Promise<HTMLElement> {
  const fixture = TestBed.createComponent(Host)
  fixture.componentRef.setInput('fieldProps', fieldProps)
  await settle(fixture)
  return fixture.nativeElement
}

const get = (root: HTMLElement, selector: string) => {
  const el = root.querySelector<HTMLElement>(selector)
  if (!el) throw new Error(`no ${selector}`)
  return el
}

describe('FormField', () => {
  it('wires label[for] to the input id', async () => {
    const root = await mountField({ label: 'Namn' })
    const label = get(root, 'label')
    const field = get(root, 'input')
    expect(label.textContent?.trim()).toBe('Namn')
    expect(label.getAttribute('for')).toBeTruthy()
    expect(label.getAttribute('for')).toBe(field.getAttribute('id'))
  })

  it('renders the error message and marks the input invalid', async () => {
    const root = await mountField({ label: 'Namn', error: 'Obligatoriskt fält.' })
    expect(get(root, '.form-field__error').textContent).toContain('Obligatoriskt fält.')
    expect(get(root, 'input').getAttribute('aria-invalid')).toBe('true')
  })

  it('points aria-describedby at helper and error', async () => {
    const root = await mountField({
      label: 'Namn',
      helper: 'För- och efternamn.',
      error: 'Obligatoriskt fält.',
    })
    const describedBy = get(root, 'input').getAttribute('aria-describedby')
    const helperId = get(root, '.form-field__helper').getAttribute('id')
    const errorId = get(root, '.form-field__error').getAttribute('id')
    expect(describedBy).toBe(`${helperId} ${errorId}`)
  })

  it('omits aria-describedby without helper or error', async () => {
    const root = await mountField({ label: 'Namn' })
    expect(get(root, 'input').hasAttribute('aria-describedby')).toBe(false)
  })

  it('shows the required marker', async () => {
    const root = await mountField({ label: 'Namn', required: true })
    const marker = get(root, '.form-field__required')
    expect(marker.textContent?.trim()).toBe('*')
    expect(marker.getAttribute('aria-hidden')).toBe('true')
  })
})

// data-testid (D23 / UC-INF-74 phase 2a): the bare id must reach the CONTROL, and the
// `<field>-error` id is derived here so a create form and its edit twin cannot drift apart.
describe('FormField data-testid (D23 / UC-INF-74 phase 2a)', () => {
  it('renders no data-testid anywhere until testid is supplied', async () => {
    expect(testids(await mountField({ label: 'Namn' }))).toEqual([])
    expect(testids(await mountField({ label: 'Namn', error: 'Namn krävs.' }))).toEqual([])
    expect(testids(await mountField({ label: 'Namn', helper: 'Hjälp' }))).toEqual([])
  })

  it('puts the bare id on the CONTROL, not on the layout wrapper', async () => {
    const root = await mountField({ label: 'Namn', testid: 'display-name' })
    const target = get(root, '[data-testid="display-name"]')
    // The element a test author gets must be the input they can type into.
    expect(target.tagName).toBe('INPUT')
    expect(get(root, '.form-field').hasAttribute('data-testid')).toBe(false)
  })

  it('derives <field>-error on the error paragraph, and only while the error shows', async () => {
    const clean = await mountField({ label: 'Namn', testid: 'display-name' })
    expect(testids(clean)).toEqual(['display-name'])

    const invalid = await mountField({
      label: 'Namn',
      testid: 'display-name',
      error: 'Namn krävs.',
    })
    const error = get(invalid, '[data-testid="display-name-error"]')
    expect(error.classList).toContain('form-field__error')
    expect(error.textContent).toContain('Namn krävs.')
  })

  /*
   * Re-expressed for Angular: Vue's failure mode was an "Extraneous non-props attributes"
   * warning followed by a dropped attribute. The Angular equivalent of that silent loss is any
   * console warning or error during render; there must be none, and both ids must be present.
   */
  it('emits no extraneous-attribute warning for the ids it sets', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    const root = await mountField({ label: 'Namn', testid: 'display-name', error: 'Namn krävs.' })
    expect(testids(root)).toEqual(['display-name', 'display-name-error'])

    expect([...warn.mock.calls, ...error.mock.calls]).toEqual([])
  })
})

@Component({
  imports: [FormField, SelectField, TextInput],
  template: `
    <input app-text-input id="own-id" data-testid="own" />
    <app-form-field label="Skolform" required testid="school-type" helper="Välj en.">
      <button app-select [options]="[]"></button>
    </app-form-field>
  `,
})
class ContextHost {}

describe('FormField — the FORM_FIELD context (Angular port)', () => {
  it('wires a SelectField trigger too, with aria-required from `required` (D11)', async () => {
    const fixture = TestBed.createComponent(ContextHost)
    await settle(fixture)
    const trigger = get(fixture.nativeElement, 'button')
    const label = get(fixture.nativeElement, 'label')

    expect(trigger.getAttribute('id')).toBe(label.getAttribute('for'))
    expect(trigger.getAttribute('data-testid')).toBe('school-type')
    expect(trigger.getAttribute('aria-required')).toBe('true')
    expect(trigger.getAttribute('aria-describedby')).toBe(`${trigger.id}-helper`)
  })

  it('leaves the own attributes of a control outside any FormField alone', async () => {
    const fixture = TestBed.createComponent(ContextHost)
    await settle(fixture)
    const own = get(fixture.nativeElement, '[data-testid="own"]')

    expect(own.id).toBe('own-id')
    expect(own.hasAttribute('aria-required')).toBe(false)
    expect(own.getAttribute('type')).toBe('text')
  })

  it('follows a changing error: aria-invalid and aria-describedby come and go', async () => {
    const fixture = TestBed.createComponent(Host)
    fixture.componentRef.setInput('fieldProps', { label: 'Namn' })
    await settle(fixture)
    const field = get(fixture.nativeElement, 'input')
    expect(field.hasAttribute('aria-invalid')).toBe(false)

    fixture.componentRef.setInput('fieldProps', { label: 'Namn', error: 'Namn krävs.' })
    await settle(fixture)
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(field.getAttribute('aria-describedby')).toBe(`${field.id}-error`)

    fixture.componentRef.setInput('fieldProps', { label: 'Namn' })
    await settle(fixture)
    expect(field.hasAttribute('aria-invalid')).toBe(false)
    expect(field.hasAttribute('aria-describedby')).toBe(false)
  })

  // Found by the first ported list view: a field without `testid` wiped the control's own.
  it('keeps the own data-testid of a control when the field supplies none', async () => {
    const fixture = TestBed.createComponent(OwnTestidHost)
    await settle(fixture)
    const field = get(fixture.nativeElement, 'input')
    expect(field.getAttribute('data-testid')).toBe('filter-text')

    // An effect re-run (the error comes and goes) must not take it away either.
    fixture.componentRef.setInput('error', 'Fel')
    await settle(fixture)
    fixture.componentRef.setInput('error', undefined)
    await settle(fixture)
    expect(field.getAttribute('data-testid')).toBe('filter-text')
    expect(field.hasAttribute('aria-describedby')).toBe(false)
  })
})

@Component({
  imports: [FormField, TextInput],
  template: `<app-form-field label="Sök" [error]="error()">
    <input app-text-input data-testid="filter-text" />
  </app-form-field>`,
})
class OwnTestidHost {
  readonly error = input<string>()
}

@Component({
  imports: [TextInput],
  template: `<input app-text-input type="email" [(value)]="value" />`,
})
class TwoWayHost {
  value = 'a@b.se'
}

describe('TextInput — two-way value (Angular port)', () => {
  it('shows the bound value, writes typing back, and keeps a caller type', async () => {
    const fixture = TestBed.createComponent(TwoWayHost)
    await settle(fixture)
    const field = get(fixture.nativeElement, 'input') as HTMLInputElement
    expect(field.value).toBe('a@b.se')
    expect(field.type).toBe('email')
    expect(field.classList).toContain('text-input')

    field.value = 'c@d.se'
    field.dispatchEvent(new Event('input'))
    expect(fixture.componentInstance.value).toBe('c@d.se')
  })
})

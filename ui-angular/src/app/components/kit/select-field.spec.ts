import { Component, input } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { SelectField } from './select-field'
import type { SelectOption } from './types'

@Component({
  imports: [SelectField],
  template: `<button
    app-select
    aria-label="Roll"
    data-testid="role-select"
    [options]="options()"
    [placeholder]="placeholder()"
    [disabled]="disabled()"
    [value]="value()"
    (valueChange)="changes.push($event)"
  ></button>`,
})
class Host {
  readonly options = input<readonly SelectOption[]>([{ value: 'Lärare', label: 'Lärare' }])
  readonly value = input<string | undefined>('Lärare')
  readonly placeholder = input<string>()
  readonly disabled = input(false)
  readonly changes: (string | undefined)[] = []
}

let current: ComponentFixture<Host>

async function mountSelect(inputs: Record<string, unknown> = {}) {
  const fixture = (current = TestBed.createComponent(Host))
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  const trigger = fixture.nativeElement.querySelector('.select-field__trigger') as HTMLElement
  return { fixture, trigger }
}

const key = (target: Element, name: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

/** Opens the dropdown from the keyboard, the path the Vue spec used too. */
async function open() {
  key(current.nativeElement.querySelector('.select-field__trigger'), 'ArrowDown')
  await settle(current)
}

async function mountAndOpen(inputs: Record<string, unknown> = {}) {
  const mounted = await mountSelect(inputs)
  await open()
  return mounted
}

/** A pointer event as a mouse makes it (left button unless given). */
const press = (type: string, init: PointerEventInit = {}) =>
  new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', ...init })

/** A real mouse click's sequence: pointerdown, mousedown, pointerup, mouseup, click. */
async function mouseClick(target: HTMLElement, init: PointerEventInit = {}) {
  target.dispatchEvent(press('pointerdown', init))
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init }))
  target.dispatchEvent(press('pointerup', init))
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, ...init }))
  target.dispatchEvent(press('click', init))
  await settle(current)
}

const items = () => [...document.querySelectorAll<HTMLElement>('.select-field__item')]
const highlighted = () => document.querySelector('.select-field__item[data-highlighted]')

describe('SelectField (REQ-UX-15) — scoped-style plumbing (C8)', () => {
  /*
   * Re-expressed for Angular. Vue needed :deep() because reka rendered the panel, so the spec
   * pinned a scope-id ANCESTOR above it. Here the panel comes from SelectField's own template
   * (beside the trigger, in the top layer), so each panel element carries the component's own
   * `_ngcontent-*` attribute, the one matching the trigger's `_nghost-*`: plain scoped rules
   * match. jsdom applies no CSS; this proves only that the selectors CAN match.
   */
  const suffix = (el: Element, prefix: string) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith(prefix))
      .map((name) => name.slice(prefix.length))

  it('keeps a scoped ANCESTOR above the panel reka renders, so :deep() resolves', async () => {
    const { trigger } = await mountAndOpen()
    const scope = suffix(trigger, '_nghost-')
    expect(scope).toHaveLength(1)

    for (const selector of ['.select-field__content', '.select-field__viewport']) {
      const el = document.querySelector(selector)
      expect(el, `${selector} should be rendered when the dropdown is open`).not.toBeNull()
      expect(suffix(el as Element, '_ngcontent-')).toEqual(scope)
      // Never inside the trigger <button>: interactive content may not nest in it.
      expect(trigger.contains(el)).toBe(false)
    }
  })

  it('keeps the scope id on the trigger and option row it styles directly', async () => {
    const { trigger } = await mountAndOpen()
    const scope = suffix(trigger, '_nghost-')
    expect(scope).toHaveLength(1)
    expect(suffix(document.querySelector('.select-field__item')!, '_ngcontent-')).toEqual(scope)
  })
})

describe('SelectField — replaces reka Select (Angular port)', () => {
  it('renders reka’s closed trigger: combobox state, value and placeholder', async () => {
    const { fixture, trigger } = await mountSelect()
    expect(trigger.tagName).toBe('BUTTON')
    expect(trigger.getAttribute('type')).toBe('button')
    expect(trigger.getAttribute('role')).toBe('combobox')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.getAttribute('aria-autocomplete')).toBe('none')
    expect(trigger.getAttribute('data-state')).toBe('closed')
    expect(trigger.getAttribute('aria-label')).toBe('Roll')
    expect(trigger.getAttribute('data-testid')).toBe('role-select')
    expect(trigger.hasAttribute('data-placeholder')).toBe(false)
    expect(trigger.textContent?.trim()).toBe('Lärare')
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    fixture.componentRef.setInput('value', undefined)
    fixture.componentRef.setInput('placeholder', 'Välj roll')
    await settle(fixture)
    expect(trigger.getAttribute('data-placeholder')).toBe('')
    expect(trigger.textContent?.trim()).toBe('Välj roll')
  })

  it('opens on ArrowDown with focus on the selected option, and wires aria-controls', async () => {
    const { trigger } = await mountAndOpen({ options: threeRoles, value: 'Rektor' })
    const listbox = document.querySelector('[role="listbox"]')!

    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('data-state')).toBe('open')
    expect(trigger.getAttribute('aria-controls')).toBe(listbox.id)
    expect(listbox.getAttribute('data-state')).toBe('open')
    expect(document.activeElement?.textContent?.trim()).toBe('Rektor')
    expect(highlighted()?.textContent?.trim()).toBe('Rektor')

    const [teacher, principal, mentor] = items()
    expect(principal.getAttribute('aria-selected')).toBe('true')
    expect(principal.getAttribute('data-state')).toBe('checked')
    expect(principal.querySelector('.select-field__check')).not.toBeNull()
    expect(teacher.getAttribute('aria-selected')).toBe('false')
    expect(teacher.getAttribute('data-state')).toBe('unchecked')
    expect(teacher.getAttribute('aria-labelledby')).toBe(teacher.querySelector('span')!.id)
    expect(mentor.getAttribute('data-disabled')).toBe('')
    expect(mentor.getAttribute('aria-disabled')).toBe('true')
    expect(mentor.hasAttribute('tabindex')).toBe(false)
  })

  it('moves with the arrows and Home/End, skipping disabled options, without wrapping', async () => {
    await mountAndOpen({ options: fourRoles, value: undefined })
    const listbox = document.querySelector<HTMLElement>('[role="listbox"]')!
    // Nothing selected: focus is on the list itself, nothing highlighted.
    expect(document.activeElement).toBe(listbox)
    expect(highlighted()).toBeNull()

    const focused = () => document.activeElement?.textContent?.trim()
    key(listbox, 'ArrowDown')
    expect(focused()).toBe('Lärare')
    key(document.activeElement!, 'ArrowDown')
    expect(focused()).toBe('Rektor') // Mentor is disabled
    key(document.activeElement!, 'ArrowDown')
    expect(focused()).toBe('Studievägledare')
    key(document.activeElement!, 'ArrowDown')
    expect(focused()).toBe('Studievägledare')
    key(document.activeElement!, 'Home')
    expect(focused()).toBe('Lärare')
    key(document.activeElement!, 'ArrowUp')
    expect(focused()).toBe('Lärare')
    key(document.activeElement!, 'End')
    expect(focused()).toBe('Studievägledare')
  })

  it('selects with Enter, closes, and returns focus to the trigger', async () => {
    const { fixture, trigger } = await mountAndOpen({ options: threeRoles, value: 'Lärare' })
    key(document.activeElement!, 'ArrowDown')
    key(document.activeElement!, 'Enter')
    await settle(fixture)

    expect(fixture.componentInstance.changes).toEqual(['Rektor'])
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('selects with Space and with a click, but not a disabled option', async () => {
    const { fixture } = await mountAndOpen({ options: threeRoles, value: 'Lärare' })
    items()[2].click() // Mentor: disabled
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    items()[1].click()
    await settle(fixture)
    expect(fixture.componentInstance.changes).toEqual(['Rektor'])

    await open()
    key(document.activeElement!, 'Home')
    key(document.activeElement!, ' ')
    await settle(fixture)
    expect(fixture.componentInstance.changes).toEqual(['Rektor', 'Lärare'])
  })

  it('closes on Escape without changing the value, focus back on the trigger', async () => {
    const { fixture, trigger } = await mountAndOpen()
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(escape)
    await settle(fixture)

    expect(escape.defaultPrevented).toBe(true)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(fixture.componentInstance.changes).toEqual([])
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps Tab inside the open list', async () => {
    await mountAndOpen()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
  })

  it('closes on a pointer press outside without activating it, focus back on the trigger', async () => {
    const { fixture, trigger } = await mountAndOpen()
    const outside = document.createElement('button')
    const clicked = vi.fn()
    outside.addEventListener('click', clicked)
    outside.addEventListener('pointerdown', clicked)
    document.body.appendChild(outside)
    outside.dispatchEvent(press('pointerdown'))
    outside.focus() // what the browser's own mousedown would do
    outside.click()
    await settle(fixture)

    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(clicked).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)
    // Only that one click is cancelled.
    outside.dispatchEvent(press('pointerdown'))
    outside.click()
    expect(clicked).toHaveBeenCalledTimes(2)
    outside.remove()
  })

  it('cancels nothing after an outside press that ends without a click (a right-click)', async () => {
    const { fixture } = await mountAndOpen()
    const outside = document.createElement('button')
    const later = document.createElement('button')
    const clicked = vi.fn()
    later.addEventListener('click', clicked)
    document.body.append(outside, later)
    outside.dispatchEvent(press('pointerdown', { button: 2 }))
    outside.dispatchEvent(press('pointerup', { button: 2 }))
    await settle(fixture) // past the task that would deliver its click
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    later.click() // a keyboard Enter on a button, no pointer press of its own
    expect(clicked).toHaveBeenCalledTimes(1)
    outside.remove()
    later.remove()
  })

  it('opens on a plain left mouse press, which its click leaves open; the next press closes', async () => {
    const { fixture, trigger } = await mountSelect()
    await mouseClick(trigger)
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    expect(document.activeElement?.getAttribute('role')).toBe('option') // not the trigger

    await mouseClick(trigger)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    await settle(fixture)
  })

  it('ignores right-button and ctrl presses', async () => {
    const { trigger } = await mountSelect()
    await mouseClick(trigger, { button: 2 })
    await mouseClick(trigger, { ctrlKey: true })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens on touch release, not on the touch press', async () => {
    const { fixture, trigger } = await mountSelect()
    trigger.dispatchEvent(press('pointerdown', { pointerType: 'touch' }))
    await settle(fixture)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    trigger.dispatchEvent(press('pointerup', { pointerType: 'touch' }))
    trigger.click()
    await settle(fixture)
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    expect(document.activeElement?.getAttribute('role')).toBe('option')
  })

  it('only focuses the trigger on a click without a press: its <label>, a script', async () => {
    const { fixture, trigger } = await mountSelect()
    trigger.id = 'role-field'
    const label = document.createElement('label')
    label.htmlFor = 'role-field'
    document.body.appendChild(label)
    label.click()
    await settle(fixture)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    trigger.blur()
    trigger.click()
    await settle(fixture)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    label.remove()
  })

  it('does not open while disabled', async () => {
    const { fixture, trigger } = await mountSelect({ disabled: true })
    expect(trigger.hasAttribute('disabled')).toBe(true)
    expect(trigger.getAttribute('data-disabled')).toBe('')
    key(trigger, 'ArrowDown')
    await settle(fixture)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('typeahead: a letter on the closed trigger opens on the match; letters cycle and expire', async () => {
    vi.useFakeTimers()
    const { fixture, trigger } = await mountSelect({ options: fourRoles, value: undefined })
    const focused = () => document.activeElement?.textContent?.trim()

    key(trigger, 'r')
    await settle(fixture)
    expect(focused()).toBe('Rektor')

    // "s" after "r" within a second searches "rs": no match, focus stays.
    key(document.activeElement!, 's')
    expect(focused()).toBe('Rektor')

    await vi.advanceTimersByTimeAsync(1000)
    key(document.activeElement!, 'l')
    expect(focused()).toBe('Lärare')
    key(document.activeElement!, 's')
    // "ls" matches nothing; after the reset a fresh "s" finds Studievägledare.
    expect(focused()).toBe('Lärare')
    await vi.advanceTimersByTimeAsync(1000)
    key(document.activeElement!, 's')
    expect(focused()).toBe('Studievägledare')
  })
})

// The top layer and the flip are browser-only: jsdom lays nothing out, so the geometry is stubbed.
describe('SelectField — top layer and placement (Angular port)', () => {
  it('shows the listbox as a popover when it opens', async () => {
    const show = vi.spyOn(HTMLElement.prototype, 'showPopover')
    await mountAndOpen()
    expect(show.mock.contexts).toEqual([document.querySelector('[role="listbox"]')])
  })

  /** Opens with the trigger at `top`..`top + 30` in a 600 px viewport and a 300 px list. */
  async function openAt(top: number) {
    vi.stubGlobal('innerHeight', 600)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300)
    const { trigger } = await mountSelect()
    trigger.getBoundingClientRect = () =>
      ({ top, bottom: top + 30, left: 10, width: 200 }) as DOMRect
    await open()
    return document.querySelector<HTMLElement>('[role="listbox"]')!.style
  }

  it('opens below the trigger when the list fits there', async () => {
    const style = await openAt(20)
    expect([style.top, style.bottom, style.left]).toEqual(['50px', 'auto', '10px'])
  })

  it('flips above the trigger when there is no room below and more above', async () => {
    const style = await openAt(500)
    expect([style.top, style.bottom]).toEqual(['auto', '100px'])
  })
})

const threeRoles: SelectOption[] = [
  { value: 'Lärare', label: 'Lärare' },
  { value: 'Rektor', label: 'Rektor' },
  { value: 'Mentor', label: 'Mentor', disabled: true },
]

const fourRoles: SelectOption[] = [
  { value: 'Lärare', label: 'Lärare' },
  { value: 'Mentor', label: 'Mentor', disabled: true },
  { value: 'Rektor', label: 'Rektor' },
  { value: 'Studievägledare', label: 'Studievägledare' },
]

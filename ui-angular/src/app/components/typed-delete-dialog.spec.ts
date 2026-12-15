import { TestBed } from '@angular/core/testing'
import { describe, expect, it } from 'vitest'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { TypedDeleteDialog } from './typed-delete-dialog'

// No Vue spec of its own: in ui/ this gate is driven through the detail-view specs
// (OrganisationDetailView.spec's typed-confirmation flow). This pins the same contract
// standalone so the component can be verified before the views land.

const COPY = {
  title: 'Ta bort organisationen?',
  body: 'Vasa skola tas bort.',
  warning: 'Det går inte att ångra.',
  inputLabel: 'Skriv Vasa skola för att bekräfta',
  helper: 'Skiftlägeskänsligt.',
  confirmLabel: 'Ta bort',
  cancelLabel: 'Avbryt',
  matchText: 'Vasa skola',
}

async function mount(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(TypedDeleteDialog)
  for (const [name, value] of Object.entries({ ...COPY, ...inputs })) {
    fixture.componentRef.setInput(name, value)
  }
  const events = { confirm: 0, cancel: 0, openChanges: [] as boolean[] }
  fixture.componentInstance.confirm.subscribe(() => events.confirm++)
  fixture.componentInstance.cancel.subscribe(() => events.cancel++)
  fixture.componentInstance.open.subscribe((open) => events.openChanges.push(open))
  await settle(fixture)
  const el = fixture.nativeElement as HTMLElement
  return { fixture, el, events }
}

async function type(fixture: { detectChanges(): void }, el: HTMLElement, value: string) {
  const input = testid<HTMLInputElement>(el, 'delete-confirmation')
  input.value = value
  input.dispatchEvent(new Event('input'))
  fixture.detectChanges()
}

const confirmButton = (el: HTMLElement) => testid<HTMLButtonElement>(el, 'delete-dialog-confirm')

describe('TypedDeleteDialog', () => {
  it('is absent until opened, then renders the caller copy under the fixed ids', async () => {
    const { fixture, el } = await mount()
    expect(el.querySelector('[data-testid="delete-dialog"]')).toBeNull()

    fixture.componentRef.setInput('open', true)
    await settle(fixture)

    const dialog = testid(el, 'delete-dialog')
    expect(dialog.tagName).toBe('DIALOG')
    expect(dialog.classList).toContain('app-dialog__content')
    for (const text of Object.values(COPY).filter((v) => v !== COPY.matchText)) {
      expect(dialog.textContent).toContain(text)
    }
    expect(testids(dialog)).toEqual([
      'delete-confirmation',
      'delete-dialog-cancel',
      'delete-dialog-confirm',
    ])
    // The id is on the CONTROL, so it can be typed into.
    expect(testid(dialog, 'delete-confirmation').tagName).toBe('INPUT')
    // Danger, not primary (REQ-UX-18).
    expect(confirmButton(el).classList).toContain('app-button--danger')
    // A static `title` never reaches the host (it would be a tooltip over the page).
    expect((fixture.nativeElement as HTMLElement).hasAttribute('title')).toBe(false)
  })

  it('arms the confirm only on an exact, case-sensitive, untrimmed match', async () => {
    const { fixture, el } = await mount({ open: true })
    expect(confirmButton(el).disabled).toBe(true)

    await type(fixture, el, 'vasa skola')
    expect(confirmButton(el).disabled).toBe(true)
    await type(fixture, el, 'Vasa skola ')
    expect(confirmButton(el).disabled).toBe(true)

    await type(fixture, el, 'Vasa skola')
    expect(confirmButton(el).disabled).toBe(false)
  })

  it('emits confirm without closing; the view closes it when its write is done', async () => {
    const { fixture, el, events } = await mount({ open: true })
    await type(fixture, el, 'Vasa skola')

    confirmButton(el).click()
    await settle(fixture)

    expect(events.confirm).toBe(1)
    expect(events.openChanges).toEqual([])
    expect(el.querySelector('[data-testid="delete-dialog"]')).not.toBeNull()
  })

  it('emits cancel and closes from the cancel action', async () => {
    const { fixture, el, events } = await mount({ open: true })

    testid<HTMLButtonElement>(el, 'delete-dialog-cancel').click()
    await settle(fixture)

    expect(events.cancel).toBe(1)
    expect(events.openChanges).toEqual([false])
    expect(el.querySelector('[data-testid="delete-dialog"]')).toBeNull()
  })

  it('disables cancel and the input and shows the spinner while loading', async () => {
    const { el } = await mount({ open: true, loading: true })

    expect(testid<HTMLButtonElement>(el, 'delete-dialog-cancel').disabled).toBe(true)
    expect(testid<HTMLInputElement>(el, 'delete-confirmation').disabled).toBe(true)
    expect(confirmButton(el).getAttribute('aria-busy')).toBe('true')
  })

  it('starts empty again on every reopen, never pre-armed', async () => {
    const { fixture, el } = await mount({ open: true })
    await type(fixture, el, 'Vasa skola')
    expect(confirmButton(el).disabled).toBe(false)

    fixture.componentRef.setInput('open', false)
    await settle(fixture)
    fixture.componentRef.setInput('open', true)
    await settle(fixture)

    expect(testid<HTMLInputElement>(el, 'delete-confirmation').value).toBe('')
    expect(confirmButton(el).disabled).toBe(true)
  })
})

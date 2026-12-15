import { TestBed } from '@angular/core/testing'
import { describe, expect, it } from 'vitest'
import { settle } from '../../testing/mountWithI18n'
import { testid, testids } from '../../testing/testid'
import { StaleEditDialog } from './stale-edit-dialog'

// No Vue spec of its own: in ui/ the three outcomes are driven through the edit-view
// specs (UC-X-04 blocks). This pins the dialog's contract standalone.

async function mount(open = true) {
  const fixture = TestBed.createComponent(StaleEditDialog)
  fixture.componentRef.setInput('open', open)
  const events = { saveAnyway: 0, reload: 0, openChanges: [] as boolean[] }
  fixture.componentInstance.saveAnyway.subscribe(() => events.saveAnyway++)
  fixture.componentInstance.reload.subscribe(() => events.reload++)
  fixture.componentInstance.open.subscribe((value) => events.openChanges.push(value))
  await settle(fixture)
  return { fixture, el: fixture.nativeElement as HTMLElement, events }
}

describe('StaleEditDialog', () => {
  it('is absent until opened, then shows the shared copy and three outcome ids', async () => {
    const { fixture, el } = await mount(false)
    expect(el.querySelector('[data-testid="stale-edit-dialog"]')).toBeNull()

    fixture.componentRef.setInput('open', true)
    await settle(fixture)

    const dialog = testid(el, 'stale-edit-dialog')
    expect(dialog.tagName).toBe('DIALOG')
    expect(testids(dialog)).toEqual([
      'stale-edit-reload',
      'stale-edit-dialog-cancel',
      'stale-edit-dialog-confirm',
    ])
    expect(dialog.querySelector('.stale-edit__lead')!.textContent?.trim()).not.toBe('')
    expect(dialog.querySelector('.stale-edit__reload-helper')).not.toBeNull()
    expect(dialog.querySelector('.stale-edit__caveat')).not.toBeNull()
  })

  it('maps Save anyway to the danger confirm and adds no primary (REQ-UX-18)', async () => {
    const { el } = await mount()

    expect(testid(el, 'stale-edit-dialog-confirm').classList).toContain('app-button--danger')
    expect(testid(el, 'stale-edit-reload').classList).toContain('app-button--secondary')
    expect(el.querySelectorAll('.app-button--primary')).toHaveLength(0)
  })

  it('emits saveAnyway from the confirm and leaves closing to the guard', async () => {
    const { fixture, el, events } = await mount()

    testid<HTMLButtonElement>(el, 'stale-edit-dialog-confirm').click()
    await settle(fixture)

    expect(events.saveAnyway).toBe(1)
    expect(events.reload).toBe(0)
    expect(events.openChanges).toEqual([])
  })

  it('emits reload from the body button without closing', async () => {
    const { fixture, el, events } = await mount()

    testid<HTMLButtonElement>(el, 'stale-edit-reload').click()
    await settle(fixture)

    expect(events.reload).toBe(1)
    expect(events.saveAnyway).toBe(0)
    expect(events.openChanges).toEqual([])
  })

  it('closes on Keep editing without emitting either outcome', async () => {
    const { fixture, el, events } = await mount()

    testid<HTMLButtonElement>(el, 'stale-edit-dialog-cancel').click()
    await settle(fixture)

    expect(events.openChanges).toEqual([false])
    expect(events.saveAnyway + events.reload).toBe(0)
    expect(el.querySelector('[data-testid="stale-edit-dialog"]')).toBeNull()
  })
})

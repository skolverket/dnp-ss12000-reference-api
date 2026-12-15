// AppDrawer has no Vue spec; these pin what the native <dialog> took over from reka's Dialog.
import { Component, OnDestroy, input } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { AppDrawer, DrawerFooter } from './app-drawer'

@Component({
  imports: [AppDrawer, DrawerFooter],
  template: `<app-drawer
    [open]="open()"
    [title]="'Fel'"
    [testid]="testid()"
    (openChange)="openChanges.push($event)"
  >
    <ng-template><p>Innehåll</p></ng-template>
    @if (withFooter()) {
      <button type="button" app-drawer-footer>Rensa</button>
    }
  </app-drawer>`,
})
class Host {
  readonly open = input(true)
  readonly testid = input<string>()
  readonly withFooter = input(false)
  readonly openChanges: boolean[] = []
}

async function mountDrawer(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(Host)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  return { fixture, root: fixture.nativeElement as HTMLElement }
}

describe('AppDrawer — native <dialog> (Angular port)', () => {
  it('is absent while closed, and a modal dialog with header, body and close when open', async () => {
    const { fixture, root } = await mountDrawer({ open: false })
    expect(root.querySelector('dialog')).toBeNull()

    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    fixture.componentRef.setInput('open', true)
    await settle(fixture)
    const dialog = root.querySelector('dialog')!
    expect(showModal.mock.contexts).toEqual([dialog])
    expect(dialog.open).toBe(true)
    expect(dialog.classList).toContain('app-drawer__content')
    expect(dialog.getAttribute('data-state')).toBe('open')
    expect(root.querySelector(`#${dialog.getAttribute('aria-labelledby')}`)!.textContent).toBe(
      'Fel',
    )
    expect(dialog.querySelector('.app-drawer__body')!.textContent).toContain('Innehåll')
    const close = dialog.querySelector<HTMLButtonElement>('.app-drawer__close')!
    expect(close.getAttribute('aria-label')).toBe('Stäng')
    // reka's first tabbable, focused on open: the close button precedes the body.
    expect(document.activeElement).toBe(close)
  })

  it('closes from the close button and from a native close', async () => {
    const { fixture, root } = await mountDrawer()
    root.querySelector<HTMLButtonElement>('.app-drawer__close')!.click()
    await settle(fixture)
    expect(fixture.componentInstance.openChanges).toEqual([false])
    expect(root.querySelector('dialog')).toBeNull()

    const again = await mountDrawer()
    again.root.querySelector('dialog')!.close()
    await settle(again.fixture)
    expect(again.fixture.componentInstance.openChanges).toEqual([false])
  })

  it('renders the footer only when footer content is given', async () => {
    expect((await mountDrawer()).root.querySelector('.app-drawer__footer')).toBeNull()

    const { root } = await mountDrawer({ withFooter: true })
    expect(root.querySelector('.app-drawer__footer')!.textContent).toContain('Rensa')
  })

  it('names the dialog and derives -close only when testid is given', async () => {
    expect(testids((await mountDrawer()).root)).toEqual([])

    const { root } = await mountDrawer({ testid: 'error-inbox-drawer' })
    expect(testid(root, 'error-inbox-drawer').tagName).toBe('DIALOG')
    expect(testid(root, 'error-inbox-drawer-close').tagName).toBe('BUTTON')
  })
})

@Component({ selector: 'app-drawer-probe', template: '' })
class DrawerProbe implements OnDestroy {
  static created = 0
  static destroyed = 0
  constructor() {
    DrawerProbe.created++
  }
  ngOnDestroy() {
    DrawerProbe.destroyed++
  }
}

@Component({
  imports: [AppDrawer, DrawerProbe],
  template: `<app-drawer [open]="open()" [title]="'Fel'">
    <ng-template><app-drawer-probe /></ng-template>
  </app-drawer>`,
})
class ProbeHost {
  readonly open = input(false)
}

describe('AppDrawer — body lifecycle (Angular port)', () => {
  it('creates the body only while open and destroys it on close', async () => {
    DrawerProbe.created = DrawerProbe.destroyed = 0
    const fixture = TestBed.createComponent(ProbeHost)
    await settle(fixture)
    expect(DrawerProbe.created).toBe(0)

    fixture.componentRef.setInput('open', true)
    await settle(fixture)
    expect(DrawerProbe.created).toBe(1)

    fixture.componentRef.setInput('open', false)
    await settle(fixture)
    expect(DrawerProbe.destroyed).toBe(1)

    fixture.componentRef.setInput('open', true)
    await settle(fixture)
    expect(DrawerProbe.created).toBe(2)
  })
})

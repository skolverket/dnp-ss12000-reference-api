import { Component, signal } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { testid } from '../../../testing/testid'
import { AppDialog } from './app-dialog'
import { AppDrawer } from './app-drawer'
import { ToastHost } from './toast-host'
import { useToast } from './useToast'

async function mountHost(): Promise<ComponentFixture<ToastHost>> {
  const fixture = TestBed.createComponent(ToastHost)
  await settle(fixture)
  return fixture
}

const text = (fixture: ComponentFixture<unknown>) =>
  (fixture.nativeElement as HTMLElement).textContent ?? ''

describe('ToastHost / useToast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('renders a shown toast with its variant icon', async () => {
    const fixture = await mountHost()
    useToast().success('Ändringen sparades.')
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement
    expect(text(fixture)).toContain('Ändringen sparades.')
    expect(root.querySelector('.toast--success')).not.toBeNull()
    expect(root.querySelector('.toast__icon')).not.toBeNull()
    fixture.destroy()
  })

  it('auto-dismisses after the duration', async () => {
    const fixture = await mountHost()
    useToast().info('Försvinner snart.', { duration: 3000 })
    await settle(fixture)
    expect(text(fixture)).toContain('Försvinner snart.')

    vi.advanceTimersByTime(2999)
    await settle(fixture)
    expect(text(fixture)).toContain('Försvinner snart.')

    vi.advanceTimersByTime(1)
    await settle(fixture)
    expect(text(fixture)).not.toContain('Försvinner snart.')
    fixture.destroy()
  })

  it('dismiss removes the toast and cancels its timer', async () => {
    const fixture = await mountHost()
    const { show, dismiss } = useToast()
    const id = show('Manuellt stängd.')
    await settle(fixture)
    expect(text(fixture)).toContain('Manuellt stängd.')
    dismiss(id)
    await settle(fixture)
    expect(text(fixture)).not.toContain('Manuellt stängd.')
    fixture.destroy()
  })

  it('renders an action button and dismisses after it is used', async () => {
    const onAction = vi.fn()
    const fixture = await mountHost()
    useToast().success('Posten togs bort.', { action: { label: 'Ångra', onAction } })
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement

    const action = root.querySelector<HTMLButtonElement>('.toast__action')!
    expect(action.textContent?.trim()).toBe('Ångra')
    action.click()
    expect(onAction).toHaveBeenCalledTimes(1)
    await settle(fixture)
    expect(root.querySelector('.toast')).toBeNull()
    fixture.destroy()
  })
})

// D23 / UC-INF-74 phase 3 — the toast ids, and the addressing mode they need.
describe('ToastHost — data-testid (D23 / UC-INF-74 phase 3)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  /*
   * Re-expressed for Angular: TestBed attaches the fixture itself to <body>, so "absent from
   * <body>" becomes "no toast anywhere in <body> outside this host", the same claim that the
   * toasts are not moved out of the component.
   */
  it('renders its ids inside the mount wrapper, NOT teleported to <body>', async () => {
    const fixture = await mountHost()
    useToast().success('Ändringen sparades.')
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement

    expect(testid(root, 'toast').classList).toContain('toast')
    const outside = [...document.body.querySelectorAll('[data-testid="toast"]')].filter(
      (el) => !root.contains(el),
    )
    expect(outside).toHaveLength(0)
    fixture.destroy()
  })

  it('puts each id on the element it names', async () => {
    const fixture = await mountHost()
    useToast().success('Posten togs bort.', { action: { label: 'Ångra', onAction: () => {} } })
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement

    expect(testid(root, 'toast-viewport').tagName).toBe('OL')
    expect(testid(root, 'toast').tagName).toBe('LI')
    expect(testid(root, 'toast-message').textContent?.trim()).toBe('Posten togs bort.')

    const action = testid(root, 'toast-action')
    expect(action.tagName).toBe('BUTTON')
    expect(action.textContent?.trim()).toBe('Ångra')
    expect(testid(root, 'toast-close').tagName).toBe('BUTTON')
    fixture.destroy()
  })

  it('repeats the bare id per toast, and scopes each toast’s parts within it', async () => {
    const fixture = await mountHost()
    useToast().success('Först.')
    useToast().error('Sedan.')
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement

    const toasts = [...root.querySelectorAll('[data-testid="toast"]')]
    expect(toasts).toHaveLength(2)
    expect(() => testid(root, 'toast')).toThrow(/found 2/)

    expect(testid(toasts[0], 'toast-message').textContent?.trim()).toBe('Först.')
    expect(testid(toasts[1], 'toast-message').textContent?.trim()).toBe('Sedan.')
    fixture.destroy()
  })
})

describe('ToastHost — replaces reka Toast (Angular port)', () => {
  it('renders a labelled region and shows the viewport as a manual popover', async () => {
    const show = vi.spyOn(HTMLElement.prototype, 'showPopover')
    const fixture = await mountHost()
    const root = fixture.nativeElement as HTMLElement
    const region = root.querySelector('[role="region"]')!
    const viewport = testid(root, 'toast-viewport')

    expect(region.getAttribute('aria-label')).toBe('Aviseringar (kortkommando F8)')
    expect(viewport.getAttribute('popover')).toBe('manual')
    expect(show.mock.contexts).toContain(viewport)
    // No toasts: the empty viewport must not swallow clicks on the page under it.
    expect((region as HTMLElement).style.pointerEvents).toBe('none')
  })

  it('announces each new toast in the live region, prefixed like reka did', async () => {
    const fixture = await mountHost()
    const live = (fixture.nativeElement as HTMLElement).querySelector('[aria-live="assertive"]')!
    expect(live.textContent?.trim()).toBe('')

    useToast().success('Ändringen sparades.', { duration: 0 })
    await settle(fixture)
    expect(live.textContent?.trim()).toBe('Avisering Ändringen sparades.')
  })

  it('dismisses a focused toast on Escape, and closes from its close button', async () => {
    const fixture = await mountHost()
    const root = fixture.nativeElement as HTMLElement
    useToast().info('Ett.', { duration: 0 })
    useToast().info('Två.', { duration: 0 })
    await settle(fixture)

    const [first] = root.querySelectorAll('[data-testid="toast"]')
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle(fixture)
    expect(root.textContent).not.toContain('Ett.')

    testid(root, 'toast-close').click()
    await settle(fixture)
    expect(root.querySelector('[data-testid="toast"]')).toBeNull()
  })

  it('focuses the viewport on F8, the hotkey its label names', async () => {
    const fixture = await mountHost()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', bubbles: true }))
    expect(document.activeElement).toBe(testid(fixture.nativeElement, 'toast-viewport'))
  })

  // reka ToastRootImpl.handleClose: a keyboard close (pointerType '') keeps focus in the region.
  it('moves focus to the viewport when a focused toast is closed from the keyboard', async () => {
    const fixture = await mountHost()
    const root = fixture.nativeElement as HTMLElement
    const viewport = testid(root, 'toast-viewport')
    useToast().info('Ett.', { duration: 0, action: { label: 'Ångra', onAction: () => {} } })
    useToast().info('Två.', { duration: 0 })
    await settle(fixture)

    const action = root.querySelector<HTMLButtonElement>('.toast__action')!
    action.focus()
    action.click() // a script or keyboard click: pointerType ''
    await settle(fixture)
    expect(root.textContent).not.toContain('Ett.')
    expect(document.activeElement).toBe(viewport)

    const close = testid<HTMLButtonElement>(root, 'toast-close')
    close.focus()
    close.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'mouse' }))
    await settle(fixture)
    expect(root.querySelector('[data-testid="toast"]')).toBeNull()
    expect(document.activeElement).not.toBe(viewport) // a pointer close leaves focus alone
  })
})

// 00 D4: toasts stay above an open modal AND usable: outside a modal <dialog> they would be
// inert, so the region lives inside the newest open modal while one is open.
@Component({
  imports: [ToastHost, AppDialog, AppDrawer],
  template: `<app-toast-host />
    <app-drawer [open]="drawer()" [title]="'Fel'">
      <ng-template><app-dialog [open]="inner()" [title]="'Inre'" /></ng-template>
    </app-drawer>
    <app-dialog [open]="dialog()" [title]="'Bekräfta'" />`,
})
class ModalsHost {
  readonly drawer = signal(false)
  readonly dialog = signal(false)
  readonly inner = signal(false)
}

@Component({
  imports: [ToastHost, AppDialog],
  template: `<app-toast-host />
    @if (second()) {
      <app-toast-host />
    }
    <app-dialog [open]="dialog()" [title]="'Bekräfta'" />`,
})
class TwoHosts {
  readonly second = signal(true)
  readonly dialog = signal(false)
}

describe('ToastHost — usable above an open modal (Angular port)', () => {
  async function mountModals() {
    const fixture = TestBed.createComponent(ModalsHost)
    await settle(fixture)
    const root = fixture.nativeElement as HTMLElement
    const home = root.querySelector('app-toast-host')!
    const viewport = testid(root, 'toast-viewport')
    const show = vi.spyOn(viewport, 'showPopover')
    /** Where the one region is, after a change: home or inside which dialog. */
    const host = async (change: () => void) => {
      change()
      await settle(fixture)
      expect(document.querySelectorAll('[data-testid="toast-viewport"]')).toHaveLength(1)
      expect(viewport.isConnected).toBe(true)
      return viewport.closest('dialog, app-toast-host')
    }
    return { fixture, home, viewport, show, host }
  }

  const dialogNamed = (title: string) =>
    [...document.querySelectorAll('dialog')].find(
      (d) => d.querySelector('h2')?.textContent === title,
    )

  it('hosts the toasts in the newest open modal and re-shows them on top of it', async () => {
    const { fixture, home, show, host } = await mountModals()
    const app = fixture.componentInstance

    expect(await host(() => app.drawer.set(true))).toBe(dialogNamed('Fel'))
    expect(await host(() => app.dialog.set(true))).toBe(dialogNamed('Bekräfta'))
    expect(show).toHaveBeenCalledTimes(2)
    // Closing the older modal leaves them in the newer one.
    expect(await host(() => app.drawer.set(false))).toBe(dialogNamed('Bekräfta'))
    expect(await host(() => app.dialog.set(false))).toBe(home)
    expect(show).toHaveBeenCalledTimes(3)
  })

  it('goes back to the remaining modal, then home, when the newest closes first', async () => {
    const { fixture, home, host } = await mountModals()
    const app = fixture.componentInstance
    await host(() => app.drawer.set(true))
    await host(() => app.dialog.set(true))

    expect(await host(() => app.dialog.set(false))).toBe(dialogNamed('Fel'))
    expect(await host(() => app.drawer.set(false))).toBe(home)
  })

  it('goes home when a drawer is removed together with a dialog nested in it', async () => {
    const { fixture, home, host } = await mountModals()
    const app = fixture.componentInstance
    await host(() => app.drawer.set(true))
    expect(await host(() => app.inner.set(true))).toBe(dialogNamed('Inre'))

    expect(await host(() => app.drawer.set(false))).toBe(home)
    expect(document.querySelector('dialog')).toBeNull()
  })

  // The dev-only /kit page mounts a second host beside AppShell's; leaving it must not unhook the first.
  it('keeps hosting the remaining host’s toasts in a modal after a second host goes', async () => {
    const fixture = TestBed.createComponent(TwoHosts)
    await settle(fixture)
    fixture.componentInstance.second.set(false)
    await settle(fixture)
    fixture.componentInstance.dialog.set(true)
    await settle(fixture)

    const viewport = testid(document.body, 'toast-viewport')
    expect(viewport.closest('dialog, app-toast-host')).toBe(document.querySelector('dialog'))
  })

  it('does not replay the slide-in of toasts already showing when it moves', async () => {
    const { fixture, host } = await mountModals()
    useToast().info('Före.', { duration: 0 })
    await settle(fixture)
    await host(() => fixture.componentInstance.dialog.set(true))
    useToast().info('Efter.', { duration: 0 })
    await settle(fixture)

    const [before, after] = document.querySelectorAll<HTMLElement>('[data-testid="toast"]')
    expect(before.style.animation).toBe('none')
    expect(after.style.animation).toBe('')
  })
})

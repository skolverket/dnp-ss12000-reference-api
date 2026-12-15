import { Component, OnDestroy, input, signal } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { AppDialog } from './app-dialog'

// The <dialog> renders IN PLACE (05 §3), so it is reachable from the fixture AND from <body>.
const body = () => document.body

function findButtonByText(text: string): HTMLButtonElement {
  const button = [...body().querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === text,
  )
  if (!button) throw new Error(`No button with text "${text}"`)
  return button
}

@Component({
  imports: [AppDialog],
  template: `<button type="button" class="opener">Öppna</button>
    <app-dialog
      [open]="open()"
      [title]="title()"
      [danger]="danger()"
      [confirmLabel]="confirmLabel()"
      [loading]="loading()"
      [testid]="testid()"
      (openChange)="openChanges.push($event)"
      (confirm)="confirms = confirms + 1"
      (cancel)="cancels = cancels + 1"
    >
      <ng-template>Detta går inte att ångra.</ng-template>
    </app-dialog>`,
})
class Host {
  readonly open = input(false)
  readonly title = input('Bekräfta')
  readonly danger = input(false)
  readonly confirmLabel = input<string>()
  readonly loading = input(false)
  readonly testid = input<string>()
  readonly openChanges: boolean[] = []
  confirms = 0
  cancels = 0
}

async function mountDialog(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(Host)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  return fixture
}

describe('AppDialog', () => {
  it('is closed until open is true, then renders title and body', async () => {
    const fixture = await mountDialog({ open: false, title: 'Ta bort posten?' })
    expect(body().textContent).not.toContain('Ta bort posten?')

    fixture.componentRef.setInput('open', true)
    await settle(fixture)
    expect(body().textContent).toContain('Ta bort posten?')
    expect(body().textContent).toContain('Detta går inte att ångra.')
  })

  it('emits confirm from the primary action', async () => {
    const fixture = await mountDialog({ open: true, title: 'Bekräfta' })
    findButtonByText('Bekräfta').click()
    expect(fixture.componentInstance.confirms).toBe(1)
  })

  it('emits cancel and closes from the secondary action', async () => {
    const fixture = await mountDialog({ open: true, title: 'Bekräfta' })
    findButtonByText('Avbryt').click()
    expect(fixture.componentInstance.cancels).toBe(1)
    expect(fixture.componentInstance.openChanges).toEqual([false])
  })

  it('uses the danger variant and custom labels for destructive confirms', async () => {
    await mountDialog({
      open: true,
      title: 'Ta bort organisationen?',
      danger: true,
      confirmLabel: 'Ta bort',
    })
    expect(findButtonByText('Ta bort').classList).toContain('app-button--danger')
  })
})

// D23 / UC-INF-74 phase 3 — the dialog ids, and the addressing mode they need.
describe('AppDialog — data-testid (D23 / UC-INF-74 phase 3)', () => {
  /*
   * Re-expressed for Angular: reka teleported the content out of the mount wrapper, which the
   * Vue spec pinned with "the wrapper cannot see it". A native <dialog> renders in place, so the
   * intent kept here is "addressable through <body>, on the element a test expects".
   */
  it('names the content and derives both actions, addressable through <body>', async () => {
    const fixture = await mountDialog({
      open: true,
      title: 'Ta bort organisationen?',
      testid: 'delete-dialog',
    })

    // `testid()` throws unless EXACTLY ONE element carries the id.
    const content = testid(body(), 'delete-dialog')
    expect(content.classList).toContain('app-dialog__content')
    expect(content.tagName).toBe('DIALOG')

    const confirm = testid(body(), 'delete-dialog-confirm')
    const cancel = testid(body(), 'delete-dialog-cancel')
    expect(confirm.tagName).toBe('BUTTON')
    expect(cancel.tagName).toBe('BUTTON')

    confirm.click()
    expect(fixture.componentInstance.confirms).toBe(1)
    cancel.click()
    expect(fixture.componentInstance.cancels).toBe(1)
  })

  it('renders no data-testid at all when a caller does not opt in', async () => {
    await mountDialog({ open: true, title: 'Bekräfta' })
    expect(testids(body())).toEqual([])
  })

  /*
   * Re-expressed for Angular. Vue swallowed `<AppDialog data-testid>` in silence; Angular keeps
   * the attribute, but on the box-less <app-dialog> HOST, never on the <dialog> a test needs. So
   * the prop is still required. The canary proves the console spy hears Angular's own warnings
   * (its dev-mode URL sanitizer warns on console.warn), so "no warning" is not vacuous.
   */
  it('silently drops the id if written as an attribute — so the prop is required', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // ── CANARY: prove the spy is really wired to Angular's warning channel. ──
    const canary = TestBed.createComponent(Canary)
    await settle(canary)
    expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toContain('sanitizing')
    canary.destroy()
    warn.mockClear()

    // ── The attribute form: no warning, and the dialog itself carries no id. ──
    const attributeForm = TestBed.createComponent(AttributeForm)
    await settle(attributeForm)
    const root = attributeForm.nativeElement as HTMLElement
    expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toBe('')
    expect(root.querySelector('dialog')!.hasAttribute('data-testid')).toBe(false)
    expect(testid(root, 'attribute-form').tagName).toBe('APP-DIALOG')

    // ── The prop form: the id is really on the dialog. ──
    const propForm = await mountDialog({ open: true, testid: 'delete-dialog' })
    expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toBe('')
    expect(testid(propForm.nativeElement, 'delete-dialog').tagName).toBe('DIALOG')
  })
})

@Component({ template: '<a [href]="url">x</a>' })
class Canary {
  readonly url = 'javascript:void(0)'
}

@Component({
  imports: [AppDialog],
  template: `<app-dialog data-testid="attribute-form" [open]="true" [title]="'Bekräfta'" />`,
})
class AttributeForm {}

describe('AppDialog — native <dialog> behaviour (Angular port)', () => {
  it('opens modally, labelled by its title and described by its body', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    await mountDialog({ open: true, title: 'Ta bort posten?' })
    const dialog = body().querySelector('dialog')!

    expect(showModal.mock.contexts).toEqual([dialog]) // modal: show() would leave the page live
    expect(dialog.open).toBe(true)
    expect(dialog.getAttribute('data-state')).toBe('open')
    expect(dialog.getAttribute('closedby')).toBe('any')
    expect(dialog.hasAttribute('role')).toBe(false)
    const title = body().querySelector(`#${dialog.getAttribute('aria-labelledby')}`)!
    expect(title.tagName).toBe('H2')
    expect(title.textContent?.trim()).toBe('Ta bort posten?')
    const description = body().querySelector(`#${dialog.getAttribute('aria-describedby')}`)!
    expect(description.classList).toContain('app-dialog__body')
  })

  it('focuses Cancel, the first tabbable, when the body has no control', async () => {
    await mountDialog({ open: true })
    expect(document.activeElement).toBe(findButtonByText('Avbryt'))
    expect(body().querySelector('[autofocus]')).toBeNull()
  })

  it('focuses and selects the first tabbable control in the body, as reka did', async () => {
    const fixture = TestBed.createComponent(FieldHost)
    await settle(fixture)
    const input = testid<HTMLInputElement>(body(), 'delete-confirmation')

    expect(document.activeElement).toBe(input) // the disabled and tabindex=-1 ones are skipped
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'Skolan'.length])
  })

  it('closes on a native close (Escape, click outside) without emitting cancel', async () => {
    const fixture = await mountDialog({ open: true })
    body().querySelector('dialog')!.close()
    await settle(fixture)

    expect(fixture.componentInstance.openChanges).toEqual([false])
    expect(fixture.componentInstance.cancels).toBe(0)
  })

  it('closes on a press and release outside the box where closedby is unsupported', async () => {
    const fixture = await mountDialog({ open: true })
    const dialog = body().querySelector('dialog')!
    const pointer = (type: string, x: number) =>
      dialog.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: x, bubbles: true }))

    // jsdom lays nothing out: the box is 0×0 at the origin, so (0,0) is inside.
    pointer('pointerdown', 0)
    pointer('pointerup', 0)
    expect(dialog.open).toBe(true)

    pointer('pointerdown', 40)
    pointer('pointerup', 40)
    await settle(fixture)
    expect(fixture.componentInstance.openChanges).toEqual([false])
  })

  it('disables Cancel and spins Confirm while loading', async () => {
    await mountDialog({ open: true, loading: true })
    expect(findButtonByText('Avbryt').disabled).toBe(true)
    expect(findButtonByText('Bekräfta').getAttribute('aria-busy')).toBe('true')
  })

  it('returns focus to the opener when it is removed with focus inside', async () => {
    const fixture = await mountDialog({ open: false })
    const opener = body().querySelector<HTMLButtonElement>('.opener')!
    opener.focus()

    fixture.componentRef.setInput('open', true)
    await settle(fixture)
    findButtonByText('Avbryt').focus()

    fixture.componentRef.setInput('open', false)
    await settle(fixture)
    expect(body().querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

@Component({
  imports: [AppDialog],
  template: `<app-dialog [open]="true" [title]="'Ta bort'">
    <ng-template>
      <button type="button" disabled>Av</button>
      <span tabindex="-1">Ej i tabbordningen</span>
      <input type="hidden" />
      <input data-testid="delete-confirmation" value="Skolan" />
    </ng-template>
  </app-dialog>`,
})
class FieldHost {}

@Component({
  imports: [AppDialog],
  template: `<app-dialog [open]="first()" [title]="'Ett'" />
    <app-dialog [open]="second()" [title]="'Två'" />`,
})
class TwoDialogs {
  readonly first = signal(false)
  readonly second = signal(false)
}

// reka's useBodyScrollLock: the page scrollbar goes while any modal is open, its width kept as
// padding so nothing shifts. jsdom lays nothing out, so the scrollbar width is stubbed.
describe('AppDialog — body scroll lock (Angular port)', () => {
  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth')
    document.body.removeAttribute('style')
  })

  it('locks <body> while any modal is open and restores it after the last one', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      get: () => window.innerWidth - 15,
    })
    document.body.style.overflow = 'auto'
    const fixture = TestBed.createComponent(TwoDialogs)
    await settle(fixture)
    const style = document.body.style

    fixture.componentInstance.first.set(true)
    await settle(fixture)
    expect([style.overflow, style.paddingRight, style.marginRight]).toEqual([
      'hidden',
      '15px',
      '0px',
    ])

    fixture.componentInstance.second.set(true)
    await settle(fixture)
    fixture.componentInstance.first.set(false)
    await settle(fixture)
    expect([style.overflow, style.paddingRight]).toEqual(['hidden', '15px']) // one still open

    fixture.componentInstance.second.set(false)
    await settle(fixture)
    expect([style.overflow, style.paddingRight, style.marginRight]).toEqual(['auto', '', ''])
  })

  it('hides overflow without padding when the page has no scrollbar', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      get: () => window.innerWidth,
    })
    const fixture = TestBed.createComponent(TwoDialogs)
    fixture.componentInstance.first.set(true)
    await settle(fixture)
    expect([document.body.style.overflow, document.body.style.paddingRight]).toEqual(['hidden', ''])
  })
})

/** A stateful body child: counts its own creations and destructions. */
@Component({ selector: 'app-body-probe', template: '{{ clicks }}' })
class BodyProbe implements OnDestroy {
  static created = 0
  static destroyed = 0
  clicks = 0
  constructor() {
    BodyProbe.created++
  }
  ngOnDestroy() {
    BodyProbe.destroyed++
  }
}

@Component({
  imports: [AppDialog, BodyProbe],
  template: `<app-dialog [(open)]="open" [title]="'Bekräfta'">
    <ng-template><app-body-probe /></ng-template>
  </app-dialog>`,
})
class ProbeHost {
  readonly open = signal(false)
}

describe('AppDialog — body lifecycle (Angular port)', () => {
  it('creates the body on open and destroys it on close, so a reopen starts fresh', async () => {
    BodyProbe.created = BodyProbe.destroyed = 0
    const fixture = TestBed.createComponent(ProbeHost)
    await settle(fixture)
    expect(BodyProbe.created).toBe(0)

    fixture.componentInstance.open.set(true)
    await settle(fixture)
    expect(BodyProbe.created).toBe(1)
    const probe = fixture.debugElement.query((el) => el.componentInstance instanceof BodyProbe)
    probe.componentInstance.clicks = 5

    findButtonByText('Avbryt').click()
    await settle(fixture)
    expect(BodyProbe.destroyed).toBe(1)

    fixture.componentInstance.open.set(true)
    await settle(fixture)
    expect(BodyProbe.created).toBe(2)
    const reopened = fixture.debugElement.query((el) => el.componentInstance instanceof BodyProbe)
    expect(reopened.componentInstance.clicks).toBe(0)
  })
})

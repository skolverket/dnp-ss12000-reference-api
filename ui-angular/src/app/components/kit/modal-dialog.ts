// What AppDialog and AppDrawer share: a native <dialog> rendered by `@if (open())`, shown
// modally as soon as it exists (00 D4; the `dialog` guide).
import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core'
import { moveToasts } from './toast-host'

/** `closedby="any"` is missing in Safari; its click-outside half is restored here. */
const lightDismissFallback = !('closedBy' in HTMLDialogElement.prototype)

/** The modals on screen, oldest first: the scroll lock and the toasts follow the newest. */
const openModals: HTMLDialogElement[] = []
let initialOverflow = ''

/**
 * reka's useBodyScrollLock (shared/useBodyScrollLock.ts), so overlays get the full viewport and
 * the page does not shift. Deviates from prevent-page-scroll-under-modal-dialog (D1 parity).
 * Not reka's `pointer-events: none` on <body>: the modal <dialog> already makes the page inert.
 */
function lockScroll() {
  const body = document.body.style
  initialOverflow = body.overflow
  const scrollbar = window.innerWidth - document.documentElement.clientWidth
  if (scrollbar > 0) {
    body.paddingRight = `${scrollbar}px`
    body.marginRight = '0px'
  }
  body.overflow = 'hidden'
}

function unlockScroll() {
  const body = document.body.style
  body.paddingRight = ''
  body.marginRight = ''
  body.overflow = initialOverflow
}

/**
 * reka FocusScope's mount auto-focus (FocusScope.vue, utils.ts): the first tabbable descendant
 * in DOM order (not disabled, not hidden, tabIndex >= 0) that takes focus, its text selected
 * when it is an input; the container itself when none does.
 */
function focusFirst(container: HTMLElement) {
  for (const element of container.querySelectorAll<HTMLElement>('*')) {
    const skip =
      (element as HTMLButtonElement).disabled ||
      element.hidden ||
      (element instanceof HTMLInputElement && element.type === 'hidden') ||
      element.tabIndex < 0
    if (skip) continue
    element.focus({ preventScroll: true })
    if (document.activeElement !== element) continue
    if (element instanceof HTMLInputElement) element.select()
    return
  }
  container.focus({ preventScroll: true })
}

@Directive({
  selector: 'dialog[app-modal-dialog]',
  host: {
    closedby: 'any',
    '(pointerdown)': 'pressedOutside = isOutside($event)',
    '(pointerup)': 'onPointerUp($event)',
  },
})
export class ModalDialog {
  private readonly dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement
  protected pressedOutside = false

  constructor() {
    const opener = document.activeElement
    afterNextRender(() => {
      this.dialog.showModal()
      if (openModals.push(this.dialog) === 1) lockScroll()
      focusFirst(this.dialog)
      moveToasts(this.dialog)
    })
    inject(DestroyRef).onDestroy(() => {
      const index = openModals.indexOf(this.dialog)
      if (index >= 0) {
        openModals.splice(index, 1)
        if (!openModals.length) unlockScroll()
        moveToasts(openModals.filter((modal) => modal.isConnected).at(-1))
      }
      // The @if removes the dialog without close(), so the browser's own focus return never
      // runs (reka returned focus to the opener on every close). Only when focus was lost.
      if (opener instanceof HTMLElement && document.activeElement === document.body) opener.focus()
    })
  }

  // The backdrop (the dialog is its target) outside the box: not a toast hosted in the dialog.
  protected isOutside(event: PointerEvent): boolean {
    const r = this.dialog.getBoundingClientRect()
    return (
      event.target === this.dialog &&
      (event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom)
    )
  }

  // Press AND release outside, so a text selection dragged onto the backdrop does not close it.
  protected onPointerUp(event: PointerEvent) {
    if (lightDismissFallback && this.pressedOutside && this.isOutside(event)) this.dialog.close()
  }
}

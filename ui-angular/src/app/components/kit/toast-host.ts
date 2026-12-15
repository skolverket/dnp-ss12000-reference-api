// Renders the useToast() queue (rendered once by AppShell). Lifetime is owned by useToast;
// this host only renders and dismisses. Semantic tokens + icon + label, never color alone
// (REQ-UX-17); slide-in via motion tokens (REQ-UX-20).
//
// The ids are repeated and deliberately BARE (`toast`, `toast-message`, `toast-action`,
// `toast-close`): a toast has no business identity, so a test picks one with
// `querySelectorAll('[data-testid="toast"]')[n]` and scopes the rest inside it
// (D23 / UC-INF-74 phase 3). Everything renders IN PLACE, inside this host.
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { t } from '@/i18n'
import { useToast, type ToastItem } from './useToast'

/** reka's default viewport hotkey; the region label names it. */
const HOTKEY = 'F8'

interface Mounted {
  viewport: HTMLElement
  region: HTMLElement
  home: HTMLElement
}

/** The live hosts, oldest first. The oldest (AppShell's; /kit mounts a second) is the one moved. */
const hosts: Mounted[] = []

/**
 * Hosts the toast region inside `modal` (or back in its host when `modal` is undefined), so
 * toasts stay above an open modal and usable there, as they did (00 D4): outside a modal
 * <dialog> they would be inert. Called by ModalDialog with the newest open modal.
 */
export function moveToasts(modal?: HTMLElement) {
  const host = hosts[0]
  const target = modal ?? host?.home
  if (!host || !target || host.region.parentElement === target) return
  // A moved <li> would replay its slide-in; the toasts already showing have played it.
  for (const toast of host.viewport.children) (toast as HTMLElement).style.animation = 'none'
  target.append(host.region)
  // Leaving the document hid the popover; shown again, it is the topmost layer.
  host.viewport.showPopover()
}

@Component({
  selector: 'app-toast-host',
  imports: [LucideDynamicIcon],
  templateUrl: './toast-host.html',
  styleUrl: './toast-host.css',
  host: { '(document:keydown.f8)': 'viewport().nativeElement.focus()' },
})
export class ToastHost {
  protected readonly icons = icons
  protected readonly t = t
  protected readonly hotkey = HOTKEY
  protected readonly toasts = useToast().toasts
  private readonly dismiss = useToast().dismiss
  protected readonly viewport = viewChild.required<ElementRef<HTMLElement>>('viewport')
  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region')

  /**
   * The live region's content: the newest toast while it is on screen (reka's announcer lived
   * inside the toast), keyed by id so a repeated text is announced again.
   */
  private readonly announcedId = signal(0)
  protected readonly announcement = computed(() =>
    this.toasts()
      .filter((toast) => toast.id === this.announcedId())
      .map((toast) => ({ id: toast.id, text: `${t('kit.toast.announce')} ${toast.message}` })),
  )

  constructor() {
    const home = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
    let mounted: Mounted | undefined
    afterNextRender(() => {
      mounted = {
        viewport: this.viewport().nativeElement,
        region: this.region().nativeElement,
        home,
      }
      hosts.push(mounted)
      // popover="manual": in the top layer above page content, and only ever closed by script.
      mounted.viewport.showPopover()
    })
    inject(DestroyRef).onDestroy(() => {
      if (mounted) hosts.splice(hosts.indexOf(mounted), 1)
    })

    // reka read "Avisering <message>" out for every toast (persistent-toast-notifications:
    // the guide's pre-rendered live region).
    effect(() => {
      const newest = this.toasts().at(-1)
      if (newest && newest.id > untracked(this.announcedId)) this.announcedId.set(newest.id)
    })
  }

  protected close(toast: ToastItem, event?: Event) {
    this.keepFocus(event)
    this.dismiss(toast.id)
  }

  protected act(toast: ToastItem, event: Event) {
    toast.action?.onAction()
    this.close(toast, event)
  }

  /**
   * reka ToastRootImpl.handleClose: a close or action click that is not a pointer press
   * (`pointerType === ''`, i.e. the keyboard) moves focus from the toast to the viewport, so it
   * is not lost with the removed toast. Escape passes no event, and did not move it in reka.
   */
  private keepFocus(event?: Event) {
    const toast = (event?.target as Element | undefined)?.closest('li')
    if (
      (event as PointerEvent | undefined)?.pointerType === '' &&
      toast?.contains(document.activeElement)
    )
      this.viewport().nativeElement.focus()
  }
}

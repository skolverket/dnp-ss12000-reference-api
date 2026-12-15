// App shell (UC-INF-04, REQ-UX-10): persistent left-nav + main content area, breadcrumbs
// above the content, and a skip link as the first focusable element (REQ-UX-07).
// Desktop-first; below tablet width the nav collapses to a toggleable overlay drawer (REQ-UX-03).
import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core'
import { NavigationEnd, Router, RouterOutlet } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { ToastHost } from '@/components/kit/toast-host'
import { t } from '@/i18n'
import { AppBreadcrumbs } from './app-breadcrumbs'
import { AppSidebar } from './app-sidebar'
import { LanguageSwitcher } from './language-switcher'
import { ThemeSwitcher } from './theme-switcher'

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    LucideDynamicIcon,
    ToastHost,
    AppBreadcrumbs,
    AppSidebar,
    LanguageSwitcher,
    ThemeSwitcher,
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.css',
  // Vue listened on .shell; the box-less host wraps exactly that element.
  host: { '(keydown)': 'onKeydown($event)' },
})
export class AppShell {
  protected readonly icons = icons
  protected readonly t = t
  protected readonly mainId = 'main-content'

  /** Mobile drawer open state; closes on navigation and Escape (REQ-UX-03/07). */
  protected readonly drawerOpen = signal(false)

  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main')

  constructor() {
    const subscription = inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationEnd) this.drawerOpen.set(false)
    })
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe())
  }

  protected onKeydown(event: KeyboardEvent) {
    // Vue teleported dialogs and select popups to <body>, so their Escape never reached
    // .shell; here they render in place, and their Escape must not also close the nav.
    if (event.key === 'Escape' && !(event.target as Element).closest('dialog, [popover]')) {
      this.drawerOpen.set(false)
    }
  }

  /**
   * `<base href="/ui/">` resolves `#main-content` to `/ui/#main-content`, a navigation away
   * from every route but the root. So the jump is done here: focus moves to <main>
   * (tabindex="-1"), which also scrolls it into view. No ring, as with a native fragment jump.
   */
  protected skipToMain(event: MouseEvent) {
    event.preventDefault()
    this.main().nativeElement.focus({ focusVisible: false } as FocusOptions)
  }
}

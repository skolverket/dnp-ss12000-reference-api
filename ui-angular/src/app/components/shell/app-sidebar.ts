// Persistent left-nav (REQ-UX-10). One lucide icon + text label per item (REQ-UX-19); the
// active item gets aria-current="page" and the brand active style, with vue-router's two
// active classes (link-active.ts). Calm, neutral chrome (REQ-UX-18).
import { Component, input, output } from '@angular/core'
import { RouterLink, RouterLinkActive } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import { navItems } from '@/app.routes'
import { t } from '@/i18n'
import { ErrorInboxBadge } from './error-inbox-badge'
import { VUE_LINK_ACTIVE } from './link-active'
import type { NavInstance } from './nav'
import { SkolverketEnvironmentSwitcher } from './skolverket-environment-switcher'

@Component({
  selector: 'app-sidebar',
  imports: [
    RouterLink,
    RouterLinkActive,
    LucideDynamicIcon,
    ErrorInboxBadge,
    SkolverketEnvironmentSwitcher,
  ],
  templateUrl: './app-sidebar.html',
  styleUrl: './app-sidebar.css',
})
export class AppSidebar {
  /**
   * WHICH of AppShell's two copies of this column this one is (NavInstance in ./nav.ts).
   * REQUIRED, with no default: a default would let a new call site render a second
   * `sidebar-*` set and re-duplicate every id in silence.
   */
  readonly instance = input.required<NavInstance>()

  /** Emitted when a nav item is chosen, so the shell can close the mobile drawer. */
  readonly navigate = output<void>()

  protected readonly t = t
  protected readonly navItems = navItems
  protected readonly linkActive = VUE_LINK_ACTIVE
}

// Semantic badge/chip. Status is icon + label, never color alone (REQ-UX-17).
import { Component, input } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'

/** `<span app-badge variant="error">…</span>`; the host is the badge's <span>. */
@Component({
  selector: 'span[app-badge]',
  imports: [LucideDynamicIcon],
  templateUrl: './app-badge.html',
  styleUrl: './app-badge.css',
  host: {
    class: 'app-badge',
    '[class]': "'app-badge--' + variant()",
  },
})
export class AppBadge {
  protected readonly icons = icons
  readonly variant = input<'error' | 'warning' | 'info' | 'success' | 'neutral'>('neutral')
}

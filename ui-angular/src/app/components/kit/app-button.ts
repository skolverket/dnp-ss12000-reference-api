// The one button pattern (REQ-UX-15/18): `primary` is the only filled style,
// `secondary` is quiet, `danger` is for destructive confirms.
import { Component, booleanAttribute, input } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'

/**
 * `<button app-button variant="primary" type="submit" [loading]="saving()">Save</button>`.
 * The host IS the button, so a caller's `(click)`, `data-testid`, `aria-*` and `class` land on
 * it directly. A disabled or loading button is natively disabled, so it fires no click.
 */
@Component({
  selector: 'button[app-button]',
  imports: [LucideDynamicIcon],
  templateUrl: './app-button.html',
  styleUrl: './app-button.css',
  host: {
    class: 'app-button',
    '[class.app-button--primary]': "variant() === 'primary'",
    '[class.app-button--secondary]': "variant() === 'secondary'",
    '[class.app-button--danger]': "variant() === 'danger'",
    '[attr.type]': 'type()',
    '[disabled]': 'disabled() || loading()',
    '[attr.aria-busy]': 'loading() || null',
  },
})
export class AppButton {
  protected readonly icons = icons
  readonly variant = input<'primary' | 'secondary' | 'danger'>('secondary')
  readonly type = input<'button' | 'submit' | 'reset'>('button')
  readonly disabled = input(false, { transform: booleanAttribute })
  readonly loading = input(false, { transform: booleanAttribute })
}

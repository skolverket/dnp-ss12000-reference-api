// The one empty-state pattern (REQ-UX-22): optional icon, message naming what
// is missing, at most ONE primary action slot.
import { Component, Directive, contentChild, input } from '@angular/core'

/** Vue's `#icon` slot: `<svg app-empty-state-icon [lucideIcon]="icons.Inbox"></svg>`. */
@Directive({ selector: '[app-empty-state-icon]' })
export class EmptyStateIcon {}

/** Vue's `#action` slot: `<button app-button app-empty-state-action>…</button>`. */
@Directive({ selector: '[app-empty-state-action]' })
export class EmptyStateAction {}

@Component({
  selector: 'app-empty-state',
  templateUrl: './empty-state.html',
  styleUrl: './empty-state.css',
})
export class EmptyState {
  readonly message = input.required<string>()
  readonly description = input<string>()

  // The wrappers render only when the slot is filled, as Vue's `v-if="$slots.icon"` did.
  protected readonly icon = contentChild(EmptyStateIcon)
  protected readonly action = contentChild(EmptyStateAction)
}

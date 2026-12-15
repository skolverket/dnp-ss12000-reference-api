// Content-shaped loading blocks (REQ-UX-20). Default: text line(s); `block`
// renders one filled rectangle sized by its container.
import { Component, booleanAttribute, computed, input } from '@angular/core'

/**
 * The host IS the Vue root `div.app-skeleton`: callers size it by class
 * (`<app-skeleton class="detail__skeleton-title" />`), which a wrapper would not receive.
 */
@Component({
  selector: 'app-skeleton',
  templateUrl: './app-skeleton.html',
  styleUrl: './app-skeleton.css',
  host: {
    class: 'app-skeleton',
    '[class.app-skeleton--block]': 'block()',
    'aria-hidden': 'true',
  },
})
export class AppSkeleton {
  readonly lines = input(1)
  readonly block = input(false, { transform: booleanAttribute })

  protected readonly lineNumbers = computed(() =>
    Array.from({ length: this.lines() }, (_, index) => index + 1),
  )
}

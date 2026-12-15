// The one sticky save/cancel bar (REQ-UX-15/21): one primary Save (the only filled
// button — REQ-UX-18) and a quiet Cancel, so the primary action stays reachable on
// long forms. An optional form-level error renders above the actions (the UC-X-01
// 400 seam). All five entity create/edit forms reuse this.
//
// `save`, `cancel` and `form-error` are set HERE, unconditionally, with no prop per form
// (D23 / UC-INF-74 phase 2a), so a create form and its edit twin cannot drift apart. See
// save-bar.ts for the full argument.
import { Component, Directive, booleanAttribute, contentChild, input, output } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { t } from '@/i18n'
import { AppButton } from './app-button'

/** Vue's `#error` slot: `<span app-save-bar-error>…</span>`, shown instead of `error`. */
@Directive({ selector: '[app-save-bar-error]' })
export class SaveBarError {}

@Component({
  selector: 'app-save-bar',
  imports: [AppButton, LucideDynamicIcon],
  templateUrl: './save-bar.html',
  styleUrl: './save-bar.css',
})
export class SaveBar {
  protected readonly icons = icons
  /** Save is disabled while the form is invalid (REQ-VAL-01). */
  readonly saveDisabled = input(false, { transform: booleanAttribute })
  /** Save shows the spinner + blocks re-submits while the write is in flight. */
  readonly loading = input(false, { transform: booleanAttribute })
  /** Form-level error message (e.g. a server 400 routed via onFieldErrors). */
  readonly error = input<string>()
  readonly save = output<void>()
  // Vue's `cancel` event; <app-save-bar> never receives a native `cancel`.
  // eslint-disable-next-line @angular-eslint/no-output-native
  readonly cancel = output<void>()

  protected readonly t = t
  protected readonly errorSlot = contentChild(SaveBarError)
}

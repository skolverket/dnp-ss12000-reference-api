// The one confirm dialog (REQ-UX-15): title, body, secondary action + one
// primary/danger action. A native modal <dialog> supplies focus containment and
// Escape-to-close. `confirm` is emitted only — the caller closes the dialog when its
// work is done. Cancel emits `cancel` and closes; Escape and a click outside only close.
import {
  Component,
  TemplateRef,
  contentChild,
  booleanAttribute,
  input,
  model,
  output,
} from '@angular/core'
import { NgTemplateOutlet } from '@angular/common'
import { t } from '@/i18n'
import { AppButton } from './app-button'
import { ModalDialog } from './modal-dialog'

let nextId = 0

@Component({
  selector: 'app-dialog',
  imports: [NgTemplateOutlet, AppButton, ModalDialog],
  templateUrl: './app-dialog.html',
  styleUrl: './app-dialog.css',
})
export class AppDialog {
  readonly open = model(false)
  readonly title = input.required<string>()
  readonly confirmLabel = input<string>()
  readonly cancelLabel = input<string>()
  /** Destructive confirm: the primary action renders in the danger style. */
  readonly danger = input(false, { transform: booleanAttribute })
  readonly loading = input(false, { transform: booleanAttribute })
  /** Gates the confirm action (e.g. typed-confirmation deletes, UC-ORG-04). */
  readonly confirmDisabled = input(false, { transform: booleanAttribute })
  /**
   * Names THIS dialog (`delete-dialog`), D23 / UC-INF-74 phase 3: the <dialog> carries it and
   * the actions derive `-confirm` / `-cancel`, so the three ids cannot drift apart (and do not
   * collide with SaveBar's bare `cancel`). A prop because a `data-testid` written on
   * <app-dialog> stays on that box-less host, not on the dialog. Opt-in.
   */
  readonly testid = input<string>()
  readonly confirm = output<void>()
  // Vue's `cancel` event; <app-dialog> never receives a native `cancel` (it does not bubble).
  // eslint-disable-next-line @angular-eslint/no-output-native
  readonly cancel = output<void>()

  protected readonly t = t
  /**
   * The body, as `<ng-template>…</ng-template>` content: instantiated when the dialog opens and
   * destroyed when it closes, as reka's DialogContent mounted it (projected nodes would be
   * created eagerly and keep their state).
   */
  protected readonly body = contentChild(TemplateRef, { descendants: false })
  protected readonly titleId = `app-dialog-title-${++nextId}`
  protected readonly bodyId = `app-dialog-body-${nextId}`

  protected actionTestid(action: 'confirm' | 'cancel'): string | null {
    const testid = this.testid()
    return testid ? `${testid}-${action}` : null
  }

  protected onCancel() {
    this.cancel.emit()
    this.open.set(false)
  }
}

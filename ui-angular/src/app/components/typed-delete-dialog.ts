// TypedDeleteDialog — the shared typed-confirmation delete GATE (REQ-UX-08, REQ-UX-15). The
// danger confirm stays disabled until the user types `matchText` EXACTLY (case-sensitive, no
// trim). All copy comes from the caller. It owns ONLY the typed input, reset to '' whenever
// the dialog opens so reopening never starts pre-armed; the view owns write, toast, navigation.
import {
  Component,
  booleanAttribute,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core'
import { AppDialog, FormField, TextInput } from '@/components/kit'

@Component({
  selector: 'app-typed-delete-dialog',
  imports: [AppDialog, FormField, TextInput],
  templateUrl: './typed-delete-dialog.html',
  styleUrl: './typed-delete-dialog.css',
})
export class TypedDeleteDialog {
  readonly open = model(false)
  /** Bind as `[title]`, never a static `title="…"` (it would become a host tooltip). */
  readonly title = input.required<string>()
  readonly body = input.required<string>()
  readonly warning = input.required<string>()
  readonly inputLabel = input.required<string>()
  readonly helper = input.required<string>()
  readonly confirmLabel = input.required<string>()
  readonly cancelLabel = input.required<string>()
  /** The exact string the user must type to arm the danger confirm. */
  readonly matchText = input.required<string>()
  /** In-flight delete: confirm shows a spinner, cancel and the input are disabled. */
  readonly loading = input(false, { transform: booleanAttribute })
  readonly confirm = output<void>()
  // Vue's `cancel` event; this host never receives a native `cancel` (it does not bubble).
  // eslint-disable-next-line @angular-eslint/no-output-native
  readonly cancel = output<void>()

  protected readonly confirmation = signal('')

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.confirmation.set(''))
    })
  }
}

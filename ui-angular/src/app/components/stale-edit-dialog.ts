// The shared stale-edit warning (UC-X-04) — the ONE way the edit views ask what to do
// about a record that changed under them. Three outcomes on a two-action AppDialog:
//   Save anyway  → the CONFIRM, `danger` (it overwrites someone else's saved work)
//   Keep editing → the CANCEL (also Escape / click outside: the safe answer)
//   Reload       → a quiet secondary button in the BODY, next to its consequence
// Zero primaries (REQ-UX-18). Copy is shared (`staleEdit.*`): nothing here is per-entity.
import { Component, model, output } from '@angular/core'
import { AppButton, AppDialog } from '@/components/kit'
import { t } from '@/i18n'

@Component({
  selector: 'app-stale-edit-dialog',
  imports: [AppButton, AppDialog],
  templateUrl: './stale-edit-dialog.html',
  styleUrl: './stale-edit-dialog.css',
})
export class StaleEditDialog {
  readonly open = model(false)
  readonly saveAnyway = output<void>()
  readonly reload = output<void>()

  protected readonly t = t
}

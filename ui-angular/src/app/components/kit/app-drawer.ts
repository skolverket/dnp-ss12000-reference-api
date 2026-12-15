// Right-side panel on the same native modal <dialog> as AppDialog
// (one overlay pattern per job, REQ-UX-15). Token motion (REQ-UX-20).
import { Component, TemplateRef, Directive, contentChild, input, model } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import { NgTemplateOutlet } from '@angular/common'
import * as icons from '@/icons'
import { t } from '@/i18n'
import { ModalDialog } from './modal-dialog'

/** Vue's `#footer` slot: `<div app-drawer-footer>…</div>`; the footer renders only when given. */
@Directive({ selector: '[app-drawer-footer]' })
export class DrawerFooter {}

let nextId = 0

@Component({
  selector: 'app-drawer',
  imports: [NgTemplateOutlet, LucideDynamicIcon, ModalDialog],
  templateUrl: './app-drawer.html',
  styleUrl: './app-drawer.css',
})
export class AppDrawer {
  protected readonly icons = icons
  readonly open = model(false)
  readonly title = input.required<string>()
  /**
   * Names THIS drawer (`error-inbox-drawer`), D23 / UC-INF-74 phase 3: the <dialog> carries it
   * and the close button derives `-close`. A prop for the same reason as `AppDialog.testid`.
   */
  readonly testid = input<string>()

  protected readonly t = t
  /**
   * The body, as `<ng-template>…</ng-template>` content: instantiated when the dialog opens and
   * destroyed when it closes, as reka's DialogContent mounted it (projected nodes would be
   * created eagerly and keep their state).
   */
  protected readonly body = contentChild(TemplateRef, { descendants: false })
  protected readonly footer = contentChild(DrawerFooter)
  protected readonly titleId = `app-drawer-title-${++nextId}`
  protected readonly bodyId = `app-drawer-body-${nextId}`

  protected closeTestid(): string | null {
    const testid = this.testid()
    return testid ? `${testid}-close` : null
  }
}

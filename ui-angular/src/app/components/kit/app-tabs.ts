// The one tabs pattern in kit styling, reproducing reka-ui Tabs' DOM and keyboard (00 D2):
// roving tabindex, arrows (wrapping) and Home/End move focus, and selection follows focus.
// Only the selected panel renders its content; the others stay as empty `hidden` panels.
import {
  Component,
  Directive,
  ElementRef,
  TemplateRef,
  contentChildren,
  inject,
  input,
  model,
  viewChildren,
} from '@angular/core'
import { NgTemplateOutlet } from '@angular/common'
import type { TabDef } from './types'

/** One tab's content: `<ng-template app-tab-panel="logs">…</ng-template>` (Vue's named slot). */
@Directive({ selector: 'ng-template[app-tab-panel]' })
export class AppTabPanel {
  readonly value = input.required<string>({ alias: 'app-tab-panel' })
  readonly template = inject(TemplateRef)
}

let nextId = 0

/**
 * `<app-tabs [tabs]="tabs" [(value)]="active" [ariaLabel]="…">` + one AppTabPanel per tab. The
 * host is reka's TabsRoot div (`.app-tabs`), so a caller's class lands on it. A tab's
 * `data-testid` comes from its TabDef and goes on the tab button.
 */
@Component({
  selector: 'app-tabs',
  imports: [NgTemplateOutlet],
  templateUrl: './app-tabs.html',
  styleUrl: './app-tabs.css',
  host: { class: 'app-tabs', 'data-orientation': 'horizontal' },
})
export class AppTabs {
  readonly tabs = input.required<readonly TabDef[]>()
  /** Accessible name for the tab list. */
  readonly ariaLabel = input<string>()
  readonly value = model<string>()

  protected readonly panels = contentChildren(AppTabPanel)
  private readonly triggers = viewChildren<ElementRef<HTMLButtonElement>>('trigger')
  private readonly idPrefix = `app-tabs-${++nextId}`

  protected triggerId(tab: TabDef) {
    return `${this.idPrefix}-trigger-${tab.value}`
  }

  protected contentId(tab: TabDef) {
    return `${this.idPrefix}-content-${tab.value}`
  }

  protected panelFor(tab: TabDef): TemplateRef<unknown> | null {
    return this.panels().find((panel) => panel.value() === tab.value)?.template ?? null
  }

  /** The one tab in the Tab sequence: the selected one, or the first when none is. */
  protected isTabStop(tab: TabDef, index: number) {
    const selected = this.value()
    return this.tabs().some((t) => t.value === selected) ? tab.value === selected : index === 0
  }

  protected onKeydown(event: KeyboardEvent) {
    const buttons = this.triggers().map((ref) => ref.nativeElement)
    const current = buttons.indexOf(event.target as HTMLButtonElement)
    const moves: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowLeft: current - 1,
      Home: 0,
      End: buttons.length - 1,
    }
    const target = moves[event.key]
    if (target === undefined || current < 0) return
    event.preventDefault()
    // Arrows wrap; focusing a tab selects it (the button's focus handler).
    buttons[(target + buttons.length) % buttons.length].focus()
  }
}

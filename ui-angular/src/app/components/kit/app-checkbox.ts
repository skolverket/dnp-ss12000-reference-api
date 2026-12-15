// The one checkbox (REQ-UX-15), reproducing reka-ui CheckboxRoot's DOM (00 D4): a native
// <button type="button" role="checkbox"> with aria-checked ("mixed" when indeterminate) and
// data-state. Being a real <button> makes it focusable, Space-togglable and labelable by an
// adjacent <label for>; Enter is cancelled, as WAI-ARIA says checkboxes do not activate on it.
//
// Control only, like TextInput and SelectField: the caller owns the label, either a
// <label for="…"> or an `aria-label` (the select-all header cell). Both land on the host.
import { Component, booleanAttribute, computed, input, model } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import type { CheckboxState } from './types'

/**
 * `<button app-checkbox id="cb-x" [(checked)]="state"></button>`. Tri-state model: clicking
 * `'indeterminate'` resolves to `true` (select-all semantics), never to `false`.
 */
@Component({
  selector: 'button[app-checkbox]',
  imports: [LucideDynamicIcon],
  templateUrl: './app-checkbox.html',
  styleUrl: './app-checkbox.css',
  host: {
    type: 'button',
    role: 'checkbox',
    class: 'app-checkbox',
    '[attr.aria-checked]': "checked() === 'indeterminate' ? 'mixed' : checked() ? 'true' : 'false'",
    '[attr.data-state]': 'state()',
    '[disabled]': 'disabled()',
    '[attr.data-disabled]': "disabled() ? '' : null",
    '(click)': 'toggle()',
    '(keydown.enter)': '$event.preventDefault()',
  },
})
export class AppCheckbox {
  protected readonly icons = icons
  readonly checked = model<CheckboxState>(false)
  readonly disabled = input(false, { transform: booleanAttribute })

  protected readonly state = computed(() => {
    const checked = this.checked()
    return checked === 'indeterminate' ? 'indeterminate' : checked ? 'checked' : 'unchecked'
  })

  protected toggle() {
    if (this.disabled()) return
    this.checked.set(this.checked() === 'indeterminate' ? true : !this.checked())
  }
}

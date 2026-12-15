// Token-styled text input. Placeholder is for format examples only, never the
// label (REQ-UX-21) — pair with FormField for the label/helper/error anatomy.
import { Component, model } from '@angular/core'
import { useFormField } from './form-field'

/**
 * `<input app-text-input [(value)]="name" placeholder="…">`. The host IS the
 * input: `type`, `placeholder`, `disabled` and `class` stay native attributes (`type` defaults
 * to `text`, as text-input.ts rendered it). A component (with no template) only so the
 * stylesheet can apply. Inside FormField it takes id/aria/required/testid from FORM_FIELD.
 */
@Component({
  selector: 'input[app-text-input]',
  template: '',
  styleUrl: './text-input.css',
  host: {
    class: 'text-input',
    type: 'text',
    '[value]': 'value()',
    '[attr.aria-invalid]': 'field?.invalid() || null',
    '(input)': 'value.set($any($event.target).value)',
  },
})
export class TextInput {
  readonly value = model<string>('')

  protected readonly field = useFormField()
}

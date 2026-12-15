// The single field anatomy (REQ-UX-21): top-aligned visible label, optional
// helper text, error in `error` tokens, one required-marker convention.
//   <app-form-field label="…" testid="…" [error]="err()">
//     <input app-text-input [(value)]="name" />
//   </app-form-field>
// The projected kit control picks up id, aria-describedby, invalid, required and testid
// from FORM_FIELD (form-field.ts handed the same five to its slot).
import {
  Component,
  ElementRef,
  InjectionToken,
  booleanAttribute,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  type Signal,
} from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'

/**
 * What form-field.ts handed its default slot (`{ id, describedBy, invalid, required, testid }`),
 * provided to the projected control instead. Kit controls `inject(FORM_FIELD, { optional: true })`.
 * `fieldId` (not `id`): `id` is FormField's own optional input; this is the resolved one.
 */
export interface FormFieldContext {
  readonly fieldId: Signal<string>
  readonly describedBy: Signal<string | undefined>
  readonly invalid: Signal<boolean>
  readonly required: Signal<boolean>
  readonly testid: Signal<string | undefined>
}

export const FORM_FIELD = new InjectionToken<FormFieldContext>('FORM_FIELD')

let nextId = 0

@Component({
  selector: 'app-form-field',
  imports: [LucideDynamicIcon],
  templateUrl: './form-field.html',
  styleUrl: './form-field.css',
  providers: [{ provide: FORM_FIELD, useExisting: forwardRef(() => FormField) }],
})
export class FormField implements FormFieldContext {
  protected readonly icons = icons
  readonly label = input.required<string>()
  readonly helper = input<string>()
  readonly error = input<string>()
  readonly required = input(false, { transform: booleanAttribute })
  readonly id = input<string>()
  /**
   * The FIELD this anatomy wraps (`display-name`), D23 / UC-INF-74 phase 2a. The control gets
   * it verbatim and the error paragraph `${testid}-error`. Opt-in: omitted, no id is rendered.
   */
  readonly testid = input<string>()

  private readonly autoId = `form-field-${++nextId}`
  readonly fieldId = computed(() => this.id() ?? this.autoId)
  readonly describedBy = computed(() => {
    const ids: string[] = []
    if (this.helper()) ids.push(`${this.fieldId()}-helper`)
    if (this.error()) ids.push(`${this.fieldId()}-error`)
    return ids.length > 0 ? ids.join(' ') : undefined
  })
  readonly invalid = computed(() => Boolean(this.error()))
  protected readonly errorTestid = computed(() => {
    const testid = this.testid()
    return testid ? `${testid}-error` : null
  })
}

/**
 * For a kit control's constructor: writes the enclosing FormField's id, aria-describedby,
 * data-testid and aria-required (D11) onto the host, and returns the context (or null).
 * Imperative rather than host bindings because outside a FormField a binding would remove the
 * caller's own static `id` / `data-testid`.
 */
export function useFormField(): FormFieldContext | null {
  const field = inject(FORM_FIELD, { optional: true })
  const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  if (field) {
    const written = new Set<string>()
    // Only what the field supplies is written, and only what was written here is removed
    // again: a field without a `testid` must leave the control's own `data-testid` alone.
    const sync = (name: string, value: string | undefined) => {
      if (value !== undefined) {
        el.setAttribute(name, value)
        written.add(name)
      } else if (written.delete(name)) {
        el.removeAttribute(name)
      }
    }
    effect(() => {
      sync('id', field.fieldId())
      sync('aria-describedby', field.describedBy())
      sync('data-testid', field.testid())
      sync('aria-required', field.required() ? 'true' : undefined)
    })
  }
  return field
}

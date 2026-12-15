// UC-DUT-02 (create) — replicates the CANONICAL OrganisationCreateView structure
// (REQ-UX-22): required fields first → "Avancerat" disclosure for the id override
// (REQ-UX-01) → sticky SaveBar (REQ-UX-11/21) with one primary Save (REQ-UX-18) →
// dirty-state guard. What a Duty adds: TWO REQUIRED reference fields picked with the
// canonical ReferencePicker (UC-X-01, REQ-VAL-02/03) — the organisation (`dutyAt`)
// and the `person` — plus one enum SelectField (`dutyRole`).
//
// ⚠ WHICH SCHEMA IS AUTHORITATIVE (UC-INF-27, correction C9). The gateway validates
// writes against `src/main/resources/schema/duty.schema.json`, NOT against the ingest
// OpenAPI. The runtime schema's `required` is `[id, person, dutyAt, dutyRole]`; the ingest
// OpenAPI omits `person`. Product decision D5: the UI requires exactly what the runtime
// schema requires — so `person` gates Save (the full argument is in the Vue original).
//
// Field ORDER is unchanged (REQ-UX-22): `dutyAt` and `dutyRole` lead, `person` follows,
// kept stable so the screen a user learned does not rearrange itself.
import { Component, computed, inject, signal } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import { AppDialog, FormField, SaveBar, SelectField, TextInput } from '@/components/kit'
import * as icons from '@/icons'
import { ReferencePicker } from '@/components/reference-picker'
import { organisationSource, personSource } from '@/components/pickerSources'
import { duties } from '@/api'
import type { Duty } from '@/api'
import { performWrite, useLeaveGuard } from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { dutyErrors, dutyWriteFields, personHasActiveEnrolment, type DutyFields } from './duty-form'
import { dutyRoleOptions } from '@/utils/enumOptions'
import { UUID_V4, newUuid } from '@/utils/uuid'

type Field = 'dutyAt' | 'dutyRole' | 'person' | 'id'

@Component({
  selector: 'app-duty-create-view',
  imports: [
    AppDialog,
    FormField,
    LucideDynamicIcon,
    ReferencePicker,
    SaveBar,
    SelectField,
    TextInput,
  ],
  templateUrl: './duty-create-view.html',
  styleUrl: '../form-view.css',
})
export class DutyCreateView implements LeaveGuarded {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // --- Form state: plain local signals (no form library, matching the org form). ---
  /** The picked organisation ID — required (`dutyAt`). */
  protected readonly dutyAtId = signal('')
  /** Held as a plain string for SelectField binding; cast to DutyRole on submit. */
  protected readonly dutyRole = signal('')
  /**
   * The picked person ID — REQUIRED by duty.schema.json (C9). '' is an INVALID state that
   * blocks Save, never an "omit the key" state.
   */
  protected readonly personId = signal('')
  /** Soft warning: the picked person has an active enrolment. Never blocks Save. */
  protected readonly personEnrolled = signal(false)
  // The id is auto-generated (advanced-only editable, REQ-UX-01).
  protected readonly id = signal(newUuid())

  protected readonly advancedOpen = signal(false)
  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been interacted with — inline errors show on blur (text
  // inputs) / on change (select + picker) AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    dutyAt: false,
    dutyRole: false,
    person: false,
    id: false,
  })
  protected readonly submitAttempted = signal(false)

  // Built ONCE (never inline in the template — a new source object per render would
  // re-trigger the picker's fetches).
  protected readonly orgSource = organisationSource()
  protected readonly peopleSource = personSource()

  // --- Enum SelectField options: VALUES stay the exact contract literals (REQ-UX-13). ---
  protected readonly dutyRoleOptions = computed(dutyRoleOptions)

  // Dirty once any field diverges from its initial value. The auto-generated id is
  // the baseline, so an untouched form is clean and leaves freely (REQ-UX-11).
  private readonly initialId = this.id()
  private readonly dirty = computed(
    () =>
      this.dutyAtId() !== '' ||
      this.dutyRole() !== '' ||
      this.personId() !== '' ||
      this.id() !== this.initialId,
  )

  // Dirty-state navigation guard (REQ-UX-11). `markSaved()` after a successful save
  // suppresses the prompt on the post-save navigation to the detail page.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  private readonly fields = computed<DutyFields>(() => ({
    dutyAtId: this.dutyAtId(),
    dutyRole: this.dutyRole(),
    personId: this.personId(),
  }))

  // --- Validation (REQ-VAL-01): duty.schema.json requires `[id, person, dutyAt, dutyRole]`,
  // so all four are hard requirements here. ---
  private readonly errors = computed(() => dutyErrors('createForm', this.fields()))
  protected readonly dutyAtError = computed(() => this.errors().dutyAt)
  protected readonly dutyRoleError = computed(() => this.errors().dutyRole)
  protected readonly personError = computed(() => this.errors().person)
  protected readonly idError = computed(() =>
    UUID_V4.test(this.id().trim()) ? '' : t('duties.createForm.errors.idFormat'),
  )

  protected readonly isValid = computed(
    () => !this.dutyAtError() && !this.dutyRoleError() && !this.personError() && !this.idError(),
  )

  /** Show a field's error only after it was touched or a submit was attempted. */
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  // A select/picker has no meaningful blur, so a value change marks it touched.
  protected setDutyAt(value: string | undefined) {
    this.dutyAtId.set(value ?? '')
    this.touch('dutyAt')
  }
  protected setDutyRole(value: string | undefined) {
    this.dutyRole.set(value ?? '')
    this.touch('dutyRole')
  }
  protected async setPerson(value: string | undefined) {
    const id = value ?? ''
    this.personId.set(id)
    this.touch('person')
    this.personEnrolled.set(false)
    const enrolled = await personHasActiveEnrolment(id)
    // A slower answer for an earlier pick must not label the current one.
    if (this.personId() === id) this.personEnrolled.set(enrolled)
  }

  /** Vue `@click.prevent="advancedOpen = !advancedOpen"`: the signal, not the UA, owns `open`. */
  protected toggleAdvanced(event: Event) {
    event.preventDefault()
    this.advancedOpen.update((open) => !open)
  }

  protected goToList() {
    void this.router.navigate(['/duties'])
  }

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    if (!this.isValid()) return

    this.saving.set(true)
    const newId = this.id().trim()

    // NO `meta` here, deliberately (UC-DUT-02): it is server-owned and required by neither
    // schema.
    const duty: Duty = { id: newId, ...dutyWriteFields(this.fields()) }

    const ok = await performWrite({
      action: () => duties.create([duty]),
      successMessage: t('duties.createForm.created'),
      errorOptions: {
        // UC-X-01 seam: the gateway's 400 body carries NO field information, so its message
        // is rendered in the SaveBar (never guessed onto a field) and the toast suppressed.
        onFieldErrors: (errors) => {
          this.formError.set(errors._form ?? '')
          return true
        },
      },
    })
    this.saving.set(false)

    if (ok) {
      this.leaveGuard.markSaved()
      void this.router.navigate(['/duties', newId])
    }
  }
}

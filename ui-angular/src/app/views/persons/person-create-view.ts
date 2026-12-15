// UC-PER-03 (create) — the composite person create form. Mirrors the CANONICAL
// OrganisationCreateView structure (required fields first → "Avancerat" disclosure
// for the id override → sticky SaveBar with one primary Save → dirty-state guard),
// adding what a Person needs: a single EPPN, a grouped civicNo (value +
// nationality) with a NON-blocking personnummer warning, optional email rows,
// optional enrolment rows (created in the SAME POST — no create → edit round trip), and
// enum SelectFields (securityMarking, email type). Enum VALUES are the exact
// Swedish literals from the contract (REQ-UX-13); only their labels are localised.
//
// ONE EPPN PER PERSON (product rule): eduPersonPrincipalNames is an ARRAY on the
// wire (SS 12000, minItems: 1 — see src/app/api/types.ts, which deliberately keeps
// `string[]`), but this product allows exactly one value, so this form offers ONE
// input and submits a one-element array. There is no add/remove and therefore no
// within-form duplicate to check.
//
// The full rationale for every rule below (D5, D17, D25, UC-X-06 live probes) is written out
// in the Vue original, ui-old/src/views/persons/PersonCreateView.vue, and is not repeated here.
import { Component, computed, inject, signal } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import { AppButton, AppDialog, FormField, SaveBar, SelectField, TextInput } from '@/components/kit'
import * as icons from '@/icons'
import { ReferencePicker } from '@/components/reference-picker'
import { organisationSource } from '@/components/pickerSources'
import { persons } from '@/api'
import type { Person, SecurityMarking } from '@/api'
import { performWrite, useLeaveGuard } from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { normalizeCivicNo } from '@/utils/personnummer'
import { toExternalIdentifiers, type ExternalIdentifierRow } from '@/utils/externalIdentifier'
import {
  newEnrolmentRow,
  enroledAtError,
  schoolTypeError,
  schoolYearError,
  educationCodeError,
  enrolmentRowValid,
  showsSchoolYear,
  showsEducationCode,
  toEnrolments,
  type EnrolmentRow,
} from '@/utils/enrolment'
import {
  civicNoError,
  civicNoWarning,
  emailTypeError,
  emailTypeOptions,
  emailValueError,
  enrolmentErrorMessage,
  eppnError,
  externalIdentifierContextError,
  externalIdentifierValueError,
  nationalityError,
  newEmailRow,
  newExternalIdentifierRow,
  patchRow,
  securityMarkingOptions,
  shownRowError,
  toEmails,
  type EmailRow,
} from './person-form'
import { schoolTypeOptions } from '@/utils/enumOptions'
import { UUID_V4, newUuid } from '@/utils/uuid'

type Field = 'givenName' | 'familyName' | 'eppn' | 'civicNoValue' | 'nationality' | 'id'

@Component({
  selector: 'app-person-create-view',
  imports: [
    AppButton,
    AppDialog,
    FormField,
    ReferencePicker,
    SaveBar,
    SelectField,
    TextInput,
    LucideDynamicIcon,
  ],
  templateUrl: './person-create-view.html',
  styleUrls: ['../form-view.css', './person-form.css'],
})
export class PersonCreateView implements LeaveGuarded {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // --- Multi-row helpers: rows carry a stable `key` so add/remove keeps each input
  // bound to the right row (index keys would rebind on splice). ---
  private rowKeySeq = 0
  private nextKey() {
    return this.rowKeySeq++
  }

  // --- Form state: plain local signals (no form library, matching the org form). ---
  protected readonly givenName = signal('')
  protected readonly middleName = signal('')
  protected readonly familyName = signal('')
  protected readonly eppn = signal('')
  protected readonly civicNoValue = signal('')
  protected readonly nationality = signal('SE')
  protected readonly emailRows = signal<EmailRow[]>([])
  // Enrolments created together with the person (UC-PER-03/05); rules in src/app/utils/enrolment.ts.
  protected readonly enrolmentRows = signal<EnrolmentRow[]>([])
  // UC-X-06; the row type and triplet rule live in src/app/utils/externalIdentifier.ts.
  protected readonly externalIdentifierRows = signal<ExternalIdentifierRow[]>([])
  protected readonly securityMarking = signal<SecurityMarking>('Ingen')
  // The id is auto-generated (advanced-only editable, REQ-UX-01).
  protected readonly id = signal(newUuid())

  // ONE source instance shared by every enrolment row (a new object would drop the picker cache).
  protected readonly orgSource = organisationSource()

  protected readonly advancedOpen = signal(false)
  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which single fields have been blurred — inline errors show on blur AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    givenName: false,
    familyName: false,
    eppn: false,
    civicNoValue: false,
    nationality: false,
    id: false,
  })
  protected readonly submitAttempted = signal(false)

  // --- Enum SelectField options: VALUES stay exact Swedish literals (REQ-UX-13). ---
  protected readonly securityMarkingOptions = computed(securityMarkingOptions)
  protected readonly emailTypeOptions = computed(emailTypeOptions)
  protected readonly schoolTypeOptions = computed(schoolTypeOptions)

  // Dirty once any field diverges from its initial value. The auto-generated id and
  // the 'SE'/'Ingen' defaults are the baseline, so an untouched form leaves freely (REQ-UX-11).
  private readonly initialId = this.id()
  private readonly dirty = computed(
    () =>
      this.givenName() !== '' ||
      this.middleName() !== '' ||
      this.familyName() !== '' ||
      this.eppn() !== '' ||
      this.civicNoValue() !== '' ||
      this.nationality() !== 'SE' ||
      this.emailRows().length > 0 ||
      this.enrolmentRows().length > 0 ||
      this.externalIdentifierRows().length > 0 ||
      this.securityMarking() !== 'Ingen' ||
      this.id() !== this.initialId,
  )

  // `markSaved()` after a successful save suppresses the prompt on the post-save navigation.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  // --- Validation (REQ-VAL-01). ---
  protected readonly givenNameError = computed(() =>
    this.givenName().trim() === '' ? t('persons.createForm.errors.givenNameRequired') : '',
  )
  protected readonly familyNameError = computed(() =>
    this.familyName().trim() === '' ? t('persons.createForm.errors.familyNameRequired') : '',
  )

  // EPPN, civicNo, nationality, email, external-identifier and enrolment rules: person-form.ts.
  protected readonly eppnError = computed(() => eppnError('createForm', this.eppn()))
  protected readonly civicNoValueError = computed(() =>
    civicNoError('createForm', this.civicNoValue()),
  )
  protected readonly nationalityError = computed(() =>
    nationalityError('createForm', this.nationality()),
  )
  private readonly civicNoWarning = computed(() =>
    civicNoWarning('createForm', this.civicNoValue()),
  )
  private readonly emailsValid = computed(() =>
    this.emailRows().every(
      (row) => !emailValueError('createForm', row) && !emailTypeError('createForm', row),
    ),
  )
  private readonly externalIdentifiersValid = computed(() =>
    this.externalIdentifierRows().every(
      (row) =>
        !externalIdentifierContextError('createForm', row) &&
        !externalIdentifierValueError('createForm', row),
    ),
  )
  private readonly enrolmentsValid = computed(() => this.enrolmentRows().every(enrolmentRowValid))

  protected readonly idError = computed(() =>
    UUID_V4.test(this.id().trim()) ? '' : t('persons.createForm.errors.idFormat'),
  )

  // The personnummer warning is deliberately EXCLUDED — it must not block.
  protected readonly isValid = computed(
    () =>
      !this.givenNameError() &&
      !this.familyNameError() &&
      !this.eppnError() &&
      !this.civicNoValueError() &&
      !this.nationalityError() &&
      this.emailsValid() &&
      this.enrolmentsValid() &&
      this.externalIdentifiersValid() &&
      !this.idError(),
  )

  // --- Show helpers: gate inline messages behind blur/submit. ---
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }
  protected readonly civicNoWarningShown = computed(() =>
    this.civicNoWarning() && (this.touched().civicNoValue || this.submitAttempted())
      ? this.civicNoWarning()
      : '',
  )
  protected shownEmailValueError(row: EmailRow): string {
    return shownRowError(row, emailValueError('createForm', row), this.submitAttempted())
  }
  protected shownEmailTypeError(row: EmailRow): string {
    return shownRowError(row, emailTypeError('createForm', row), this.submitAttempted())
  }
  protected shownEnrolmentError(row: EnrolmentRow, key: string): string {
    return shownRowError(row, enrolmentErrorMessage('createForm', key), this.submitAttempted())
  }
  protected shownExternalIdentifierContextError(row: ExternalIdentifierRow): string {
    const message = externalIdentifierContextError('createForm', row)
    return shownRowError(row, message, this.submitAttempted())
  }
  protected shownExternalIdentifierValueError(row: ExternalIdentifierRow): string {
    const message = externalIdentifierValueError('createForm', row)
    return shownRowError(row, message, this.submitAttempted())
  }

  protected readonly enroledAtError = enroledAtError
  protected readonly schoolTypeError = schoolTypeError
  protected readonly schoolYearError = schoolYearError
  protected readonly educationCodeError = educationCodeError
  protected readonly showsSchoolYear = showsSchoolYear
  protected readonly showsEducationCode = showsEducationCode

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  // --- Row add/remove and per-row edits. ---
  protected addEmail() {
    this.emailRows.update((rows) => [...rows, newEmailRow(this.nextKey())])
  }
  protected removeEmail(index: number) {
    this.emailRows.update((rows) => rows.filter((_, i) => i !== index))
  }
  protected patchEmail(row: EmailRow, patch: Partial<EmailRow>) {
    this.emailRows.update((rows) => patchRow(rows, row.key, patch))
  }
  protected addEnrolment() {
    this.enrolmentRows.update((rows) => [...rows, newEnrolmentRow(this.nextKey())])
  }
  protected removeEnrolment(index: number) {
    this.enrolmentRows.update((rows) => rows.filter((_, i) => i !== index))
  }
  protected patchEnrolment(row: EnrolmentRow, patch: Partial<EnrolmentRow>) {
    this.enrolmentRows.update((rows) => patchRow(rows, row.key, patch))
  }
  // Picker/select changes set the value AND mark the row touched, so a required-field
  // error surfaces after the user has interacted with it.
  protected setEnroledAt(row: EnrolmentRow, value: string | undefined) {
    this.patchEnrolment(row, { enroledAt: value ?? '', touched: true })
  }
  protected setSchoolType(row: EnrolmentRow, value: string | undefined) {
    this.patchEnrolment(row, { schoolType: value ?? '', touched: true })
  }
  protected setSecurityMarking(value: string | undefined) {
    this.securityMarking.set((value ?? 'Ingen') as SecurityMarking)
  }
  protected addExternalIdentifier() {
    this.externalIdentifierRows.update((rows) => [
      ...rows,
      newExternalIdentifierRow(this.nextKey()),
    ])
  }
  protected removeExternalIdentifier(index: number) {
    this.externalIdentifierRows.update((rows) => rows.filter((_, i) => i !== index))
  }
  protected patchExternalIdentifier(
    row: ExternalIdentifierRow,
    patch: Partial<ExternalIdentifierRow>,
  ) {
    this.externalIdentifierRows.update((rows) => patchRow(rows, row.key, patch))
  }
  protected setGloballyUnique(row: ExternalIdentifierRow, event: Event) {
    this.patchExternalIdentifier(row, {
      globallyUnique: (event.target as HTMLInputElement).checked,
    })
  }

  /** Vue `@click.prevent="advancedOpen = !advancedOpen"`: the signal, not the UA, owns `open`. */
  protected toggleAdvanced(event: Event) {
    event.preventDefault()
    this.advancedOpen.update((open) => !open)
  }

  protected goToList() {
    void this.router.navigate(['/persons'])
  }

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    if (!this.isValid()) return

    this.saving.set(true)
    const newId = this.id().trim()

    const person: Person = {
      id: newId,
      givenName: this.givenName().trim(),
      familyName: this.familyName().trim(),
      // ONE EPPN, sent as a one-element ARRAY (wire `string[]`, minItems: 1).
      eduPersonPrincipalNames: [this.eppn().trim()],
      // civicNo is ALWAYS present. D25: `|| 'SE'` resolves the empty case at PAYLOAD
      // ASSEMBLY, so the input stays visibly empty. The hyphen is stripped (normalizeCivicNo).
      civicNo: {
        value: normalizeCivicNo(this.civicNoValue()),
        nationality: this.nationality().trim() || 'SE',
      },
      // securityMarking is ALWAYS sent (defaults to 'Ingen').
      securityMarking: this.securityMarking(),
    }

    // Omit empty optionals: middleName only when non-empty…
    const middle = this.middleName().trim()
    if (middle) person.middleName = middle

    // …emails only when ≥1 present row exists (present rows are valid by isValid)…
    const emails = toEmails(this.emailRows())
    if (emails.length > 0) person.emails = emails

    // …enrolments, in the SAME POST as the person…
    const enrolments = toEnrolments(this.enrolmentRows())
    if (enrolments.length > 0) person.enrolments = enrolments

    // …and externalIdentifiers only for COMPLETE rows. Never `null`: the gateway 400s it.
    const externalIdentifiers = toExternalIdentifiers(this.externalIdentifierRows())
    if (externalIdentifiers.length > 0) person.externalIdentifiers = externalIdentifiers

    const ok = await performWrite({
      action: () => persons.create([person]),
      successMessage: t('persons.createForm.created'),
      errorOptions: {
        // UC-X-01 seam: render a 400's message as a form-level error in the SaveBar
        // and suppress the toast (returning true).
        onFieldErrors: (errors) => {
          this.formError.set(errors._form ?? '')
          return true
        },
      },
    })
    this.saving.set(false)

    if (ok) {
      this.leaveGuard.markSaved()
      void this.router.navigate(['/persons', newId])
    }
  }
}

// UC-PER-04 (edit) — load a person, edit their data, and PUT with the id
// unchanged. Combines the two canonical patterns:
//   - OrganisationEditView (UC-ORG-03): load → prefill → skeleton / not-found
//     fallback, dynamic breadcrumb, useLeaveGuard, performWrite + onFieldErrors,
//     and a full-object-spread PUT that strips `meta` (readOnly-on-write) so no
//     server field is dropped (no data loss, REQ-UX-11).
//   - PersonCreateView (UC-PER-03): the composite person fields — a single EPPN,
//     email rows, the civicNo group, the securityMarking select and the soft
//     (non-blocking) personnummer warning.
//
// THE EPPN PRESERVATION RULE (product decision):
// This product allows exactly ONE EPPN per person, so the form offers ONE input.
// But `eduPersonPrincipalNames` is an ARRAY on the wire (SS 12000, minItems: 1 —
// src/api/types.ts deliberately keeps `string[]`) and a record already in the DB
// may legitimately hold several. A naive single input would load the first and
// SILENTLY DROP the rest on save — data loss, and exactly the class of silent
// wrong result this project treats as worse than a loud error. So: the FIRST
// value is editable, the remainder is held in `eppnRemainder` and re-appended in
// its ORIGINAL ORDER on save, and a visible notice tells the user how many extra
// EPPNs the record carries that the form is not showing.
// This is the same shape as the group-roster preservation rule in the group
// detail view ("the server returned round-trip untouched; replace ONLY …").
//
// THE civicNo POLICY IN AN EDIT FORM (tech-lead decision):
// Prefilling the raw personnummer into a text input would bypass UC-PER-02's
// masking/reveal policy. So for ALL persons (protected AND 'Ingen') this
// form NEVER prefills or displays the raw civicNo.value. It shows the MASKED
// value as read-only text plus a quiet "Ändra personnummer" button. Clicking it
// swaps in an EMPTY input for a NEW value (required non-empty once in replace
// mode; the soft Luhn warning applies); "Avbryt ändring" discards the typed value
// and returns to the masked display. On save, if the user never entered replace
// mode (or cancelled it), the LOADED raw value round-trips into the payload
// unchanged — without ever having been displayed; a typed new value replaces it.
// civicNo.nationality is a normal editable field (not sensitive). There is NO
// reveal control here — revealing lives on the detail page (UC-PER-02) only.
import { Component, computed, inject, input, signal, type OnInit } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppButton,
  AppDialog,
  AppSkeleton,
  EmptyState,
  EmptyStateAction,
  FormField,
  SaveBar,
  SelectField,
  TextInput,
} from '@/components/kit'
import * as icons from '@/icons'
import { ReferencePicker } from '@/components/reference-picker'
import { StaleEditDialog } from '@/components/stale-edit-dialog'
import { organisationSource } from '@/components/pickerSources'
import { duties, persons } from '@/api'
import type { Person, SecurityMarking } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useLeaveGuard,
  useStaleEditGuard,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { normalizeCivicNo } from '@/utils/personnummer'
import { maskCivicNo, personFullName } from '@/utils/format'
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

// Enrolment sub-form rows (UC-PER-05, REQ-UX-21): the row type, the validation rules
// and the payload builder live in src/utils/enrolment.ts, shared with PersonCreateView —
// see that file for why the rules are not inlined twice.

// Snapshot of the prefilled values, captured at load — the baseline for dirty
// tracking so an untouched form is clean and leaves freely (REQ-UX-11). Rows are
// compared by content (their current values), not identity.
interface EnrolmentSnapshot {
  enroledAt: string
  schoolType: string
  schoolYear: string
  educationCode: string
  cancelled: boolean
}
interface ExternalIdentifierSnapshot {
  context: string
  value: string
  globallyUnique: boolean
}
interface Snapshot {
  givenName: string
  middleName: string
  familyName: string
  /** Only the EDITABLE EPPN — the held remainder cannot change, so it cannot dirty. */
  eppn: string
  emails: { value: string; type: string }[]
  enrolments: EnrolmentSnapshot[]
  externalIdentifiers: ExternalIdentifierSnapshot[]
  securityMarking: SecurityMarking
  nationality: string
}

type Field = 'givenName' | 'familyName' | 'eppn' | 'nationality' | 'civicNo'

// Content view of an enrolment row for the load-snapshot dirty comparison.
function enrolmentSnapshot(row: EnrolmentRow): EnrolmentSnapshot {
  return {
    enroledAt: row.enroledAt,
    schoolType: row.schoolType,
    schoolYear: row.schoolYear,
    educationCode: row.educationCode,
    cancelled: row.cancelled,
  }
}

// Content view of an external-identifier row for the same dirty comparison. `original`
// is excluded on purpose: it never changes, so it cannot dirty anything.
function externalIdentifierSnapshot(row: ExternalIdentifierRow): ExternalIdentifierSnapshot {
  return { context: row.context, value: row.value, globallyUnique: row.globallyUnique }
}

@Component({
  selector: 'app-person-edit-view',
  imports: [
    AppButton,
    AppDialog,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    FormField,
    SaveBar,
    SelectField,
    TextInput,
    ReferencePicker,
    StaleEditDialog,
    LucideDynamicIcon,
  ],
  templateUrl: './person-edit-view.html',
  styleUrls: ['../form-view.css', './person-form.css', './person-edit-view.css'],
})
export class PersonEditView implements LeaveGuarded, OnInit {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  private readonly breadcrumb = useBreadcrumbLabel()

  protected readonly showsSchoolYear = showsSchoolYear
  protected readonly showsEducationCode = showsEducationCode

  // --- Multi-row helpers: rows carry a stable `key` so add/remove keeps each input
  // bound to the right row (index keys would rebind on splice). ---
  private rowKeySeq = 0
  private nextKey() {
    return this.rowKeySeq++
  }

  // The full person as loaded from the server. Kept whole so the PUT can spread it
  // and preserve fields this form does not edit — anything the API grows that this
  // form has never heard of — untouched (no data loss).
  protected readonly loaded = signal<Person | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)

  // --- Form state: the editable fields, prefilled from the loaded record. ---
  protected readonly givenName = signal('')
  protected readonly middleName = signal('')
  protected readonly familyName = signal('')
  // The ONE editable EPPN (position 0 of the loaded array)…
  protected readonly eppn = signal('')
  // …and every value after it, held UNEDITED so the save can re-append them in
  // order (PRESERVATION RULE above). Never rendered as inputs, never reordered.
  private readonly eppnRemainder = signal<string[]>([])
  protected readonly emailRows = signal<EmailRow[]>([])
  protected readonly enrolmentRows = signal<EnrolmentRow[]>([])
  // The soft "student OR staff" check: does this person hold a duty? Client-side and
  // advisory only — the gateway does not enforce it, so it never blocks Save.
  private readonly hasDuty = signal(false)
  protected readonly enrolmentDutyWarning = computed(
    () => this.hasDuty() && this.enrolmentRows().some((row) => !row.cancelled),
  )
  // UC-X-06. The row TYPE and the triplet rule live in src/utils/externalIdentifier.ts,
  // shared with PersonCreateView — see that file for why the rule is not inlined twice.
  protected readonly externalIdentifierRows = signal<ExternalIdentifierRow[]>([])
  protected readonly securityMarking = signal<SecurityMarking>('Ingen')
  protected readonly nationality = signal('SE')

  // enroledAt is picked with the canonical searchable ReferencePicker (UC-X-01,
  // REQ-VAL-03). ONE source instance is shared by every enrolment row (a source
  // built inline in the template would be a new object per render). The picker owns
  // its own fetching, paging, failure/retry and the dependency-order empty state —
  // this view no longer fetches organisations at all.
  protected readonly orgSource = organisationSource()

  // civicNo replace-flow state (POLICY). `replaceMode` off = show masked value +
  // "Ändra"; on = show an empty input for a NEW value. The raw loaded value is
  // never placed in `civicNoReplacement`.
  protected readonly replaceMode = signal(false)
  protected readonly civicNoReplacement = signal('')

  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which single fields have been blurred — inline errors show on blur AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    givenName: false,
    familyName: false,
    eppn: false,
    nationality: false,
    civicNo: false,
  })
  protected readonly submitAttempted = signal(false)

  private readonly initial = signal<Snapshot | null>(null)

  // Vue loads on mount ONLY (no watch on the param): reproduced.
  ngOnInit() {
    void this.load(this.id())
  }

  private async load(id: string) {
    this.loading.set(true)
    this.failed.set(false)
    this.loaded.set(null)
    this.initial.set(null)
    this.replaceMode.set(false)
    this.civicNoReplacement.set('')
    this.breadcrumb.set(null)
    this.hasDuty.set(false)
    // Not awaited and never fatal: a failed duty read must not cost the user the form.
    void duties.list({ person: id, limit: 1 }).then(
      (page) => this.hasDuty.set(page.data.length > 0),
      () => {},
    )
    try {
      const person = await persons.get(id)
      this.loaded.set(person)
      this.givenName.set(person.givenName)
      this.middleName.set(person.middleName ?? '')
      this.familyName.set(person.familyName)
      // PRESERVATION RULE: the FIRST EPPN is editable; anything after it is held
      // aside and re-appended verbatim on save. `?? []` also covers the (contract-
      // illegal but defensively handled) missing/empty array — the input then
      // starts empty and the required-field error applies.
      const loadedEppns = person.eduPersonPrincipalNames ?? []
      this.eppn.set(loadedEppns[0] ?? '')
      this.eppnRemainder.set(loadedEppns.slice(1))
      this.emailRows.set(
        (person.emails ?? []).map((email) => ({
          key: this.nextKey(),
          value: email.value,
          // `?? ''` because the WIRE type is optional (email.schema.json leaves `type` out
          // of `required` and allows `null`). '' is this row's "nothing selected" state,
          // which makes the select show its placeholder rather than binding `null` into it.
          type: email.type ?? '',
          // …and D17 remembers WHICH '' this is. `== null` covers both wire spellings of
          // absence (key missing, and explicit `null`). A loaded `type: ""` is deliberately
          // NOT exempt: the schema allows the empty string as a value.
          typeAbsentOnLoad: email.type == null,
          touched: false,
        })),
      )
      // One enrolment row per loaded enrolment; each keeps its ORIGINAL object for
      // the per-row preservation rule on save (UC-PER-05). No default empty row —
      // enrolments are optional; the add button seeds new ones.
      this.enrolmentRows.set(
        (person.enrolments ?? []).map((enrolment) => ({
          key: this.nextKey(),
          original: enrolment,
          enroledAt: enrolment.enroledAt?.id ?? '',
          schoolType: enrolment.schoolType ?? '',
          schoolYear: enrolment.schoolYear != null ? String(enrolment.schoolYear) : '',
          educationCode: enrolment.educationCode ?? '',
          cancelled: enrolment.cancelled ?? false,
          touched: false,
        })),
      )
      // One row per loaded external identifier (UC-X-06), each keeping its ORIGINAL object
      // so save spreads it and overrides only the three edited fields. `globallyUnique` is
      // read with `=== true` rather than `?? false`: a loaded `false` must stay `false`,
      // which is a SET value the server accepts.
      this.externalIdentifierRows.set(
        (person.externalIdentifiers ?? []).map((identifier) => ({
          key: this.nextKey(),
          original: identifier,
          context: identifier.context ?? '',
          value: identifier.value ?? '',
          globallyUnique: identifier.globallyUnique === true,
          touched: false,
        })),
      )
      this.securityMarking.set(person.securityMarking ?? 'Ingen')
      // nationality is a normal editable field; the raw civicNo.value is NOT
      // prefilled (POLICY) — only its nationality.
      this.nationality.set(person.civicNo?.nationality ?? 'SE')

      this.initial.set({
        givenName: this.givenName(),
        middleName: this.middleName(),
        familyName: this.familyName(),
        eppn: this.eppn(),
        emails: this.emailRows().map((r) => ({ value: r.value, type: r.type })),
        enrolments: this.enrolmentRows().map(enrolmentSnapshot),
        externalIdentifiers: this.externalIdentifierRows().map(externalIdentifierSnapshot),
        securityMarking: this.securityMarking(),
        nationality: this.nationality(),
      })

      // Publish the dynamic breadcrumb label (Personer › {full name} › Redigera).
      this.breadcrumb.set(personFullName(person))
    } catch (error) {
      this.failed.set(true)
      presentError(error)
    } finally {
      this.loading.set(false)
    }
  }

  // --- Enum SelectField options: VALUES stay exact Swedish literals (REQ-UX-13),
  // labels come from the shared i18n catalogs. ---
  protected readonly securityMarkingOptions = computed(securityMarkingOptions)
  protected readonly emailTypeOptions = computed(emailTypeOptions)
  protected readonly schoolTypeOptions = computed(schoolTypeOptions)

  // The masked civicNo shown read-only when NOT replacing (POLICY) — always a
  // masked form, honouring securityMarking; the raw value never reaches the DOM.
  protected readonly maskedCivicNo = computed(() => {
    const loaded = this.loaded()
    return loaded ? maskCivicNo(loaded.civicNo?.value, loaded.securityMarking) : ''
  })

  // --- Validation (REQ-VAL-01). ---
  protected readonly givenNameError = computed(() =>
    this.givenName().trim() === '' ? t('persons.editForm.errors.givenNameRequired') : '',
  )
  protected readonly familyNameError = computed(() =>
    this.familyName().trim() === '' ? t('persons.editForm.errors.familyNameRequired') : '',
  )

  // EPPN, civicNo, nationality, email, external-identifier and enrolment rules: person-form.ts.
  protected readonly eppnError = computed(() => eppnError('editForm', this.eppn()))

  // The visible notice for the held remainder: the user must be able to SEE that
  // the record carries more EPPNs than the form shows (PRESERVATION RULE).
  protected readonly eppnPreservedNotice = computed(() =>
    this.eppnRemainder().length > 0
      ? t('persons.editForm.eppn.preservedNotice', { count: this.eppnRemainder().length })
      : '',
  )

  // A LOADED person is never short a nationality (`load()` coerces with `?? 'SE'`), so the
  // only route to an empty field is the USER CLEARING IT.
  protected readonly nationalityError = computed(() =>
    nationalityError('editForm', this.nationality()),
  )

  // civicNo replacement is validated ONLY once in replace mode; otherwise the loaded value
  // round-trips and there is nothing to validate here. Same for the soft warning.
  protected readonly civicNoReplacementError = computed(() =>
    this.replaceMode() ? civicNoError('editForm', this.civicNoReplacement()) : '',
  )
  private readonly civicNoWarning = computed(() =>
    this.replaceMode() ? civicNoWarning('editForm', this.civicNoReplacement()) : '',
  )

  private readonly emailsValid = computed(() =>
    this.emailRows().every(
      (row) => !emailValueError('editForm', row) && !emailTypeError('editForm', row),
    ),
  )
  private readonly enrolmentsValid = computed(() => this.enrolmentRows().every(enrolmentRowValid))
  private readonly externalIdentifiersValid = computed(() =>
    this.externalIdentifierRows().every(
      (row) =>
        !externalIdentifierContextError('editForm', row) &&
        !externalIdentifierValueError('editForm', row),
    ),
  )

  // The personnummer warning is deliberately EXCLUDED — it must not block submit.
  protected readonly isValid = computed(
    () =>
      !this.givenNameError() &&
      !this.familyNameError() &&
      !this.eppnError() &&
      !this.nationalityError() &&
      this.emailsValid() &&
      this.enrolmentsValid() &&
      this.externalIdentifiersValid() &&
      !this.civicNoReplacementError(),
  )

  // Dirty relative to the loaded snapshot; rows compared by content. Entering
  // replace mode is only dirty once a new value is actually typed (an untouched
  // form — including a cancelled replace — is clean).
  private readonly dirty = computed(() => {
    const i = this.initial()
    if (!i) return false
    const emailsChanged =
      JSON.stringify(this.emailRows().map((r) => ({ value: r.value, type: r.type }))) !==
      JSON.stringify(i.emails)
    const enrolmentsChanged =
      JSON.stringify(this.enrolmentRows().map(enrolmentSnapshot)) !== JSON.stringify(i.enrolments)
    const externalIdentifiersChanged =
      JSON.stringify(this.externalIdentifierRows().map(externalIdentifierSnapshot)) !==
      JSON.stringify(i.externalIdentifiers)
    return (
      this.givenName() !== i.givenName ||
      this.middleName() !== i.middleName ||
      this.familyName() !== i.familyName ||
      this.eppn() !== i.eppn ||
      emailsChanged ||
      enrolmentsChanged ||
      externalIdentifiersChanged ||
      this.securityMarking() !== i.securityMarking ||
      this.nationality() !== i.nationality ||
      (this.replaceMode() && this.civicNoReplacement().trim() !== '')
    )
  })

  // Dirty-state navigation guard (REQ-UX-11), shared with every entity form.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  // --- Show helpers: gate inline messages behind blur/submit. ---
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }
  protected readonly civicNoWarningShown = computed(() =>
    this.civicNoWarning() && (this.touched().civicNo || this.submitAttempted())
      ? this.civicNoWarning()
      : '',
  )
  protected shownEmailValueError(row: EmailRow): string {
    return shownRowError(row, emailValueError('editForm', row), this.submitAttempted())
  }
  protected shownEmailTypeError(row: EmailRow): string {
    return shownRowError(row, emailTypeError('editForm', row), this.submitAttempted())
  }
  protected shownEnroledAtError(row: EnrolmentRow): string {
    return this.shownEnrolmentError(row, enroledAtError(row))
  }
  protected shownSchoolTypeError(row: EnrolmentRow): string {
    return this.shownEnrolmentError(row, schoolTypeError(row))
  }
  protected shownSchoolYearError(row: EnrolmentRow): string {
    return this.shownEnrolmentError(row, schoolYearError(row))
  }
  protected shownEducationCodeError(row: EnrolmentRow): string {
    return this.shownEnrolmentError(row, educationCodeError(row))
  }
  private shownEnrolmentError(row: EnrolmentRow, key: string): string {
    return shownRowError(row, enrolmentErrorMessage('editForm', key), this.submitAttempted())
  }
  protected shownExternalIdentifierContextError(row: ExternalIdentifierRow): string {
    const message = externalIdentifierContextError('editForm', row)
    return shownRowError(row, message, this.submitAttempted())
  }
  protected shownExternalIdentifierValueError(row: ExternalIdentifierRow): string {
    const message = externalIdentifierValueError('editForm', row)
    return shownRowError(row, message, this.submitAttempted())
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  // --- civicNo replace-flow controls. ---
  protected startReplace() {
    this.replaceMode.set(true)
    this.civicNoReplacement.set('')
    this.touched.update((touched) => ({ ...touched, civicNo: false }))
  }
  protected cancelReplace() {
    this.replaceMode.set(false)
    this.civicNoReplacement.set('')
    this.touched.update((touched) => ({ ...touched, civicNo: false }))
  }

  // --- Row edits, add/remove. ---
  protected patchEmail(row: EmailRow, patch: Partial<EmailRow>) {
    this.emailRows.update((rows) => patchRow(rows, row.key, patch))
  }
  protected patchEnrolment(row: EnrolmentRow, patch: Partial<EnrolmentRow>) {
    this.enrolmentRows.update((rows) => patchRow(rows, row.key, patch))
  }
  protected patchExternalIdentifier(
    row: ExternalIdentifierRow,
    patch: Partial<ExternalIdentifierRow>,
  ) {
    this.externalIdentifierRows.update((rows) => patchRow(rows, row.key, patch))
  }
  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked
  }

  protected addEmail() {
    this.emailRows.update((rows) => [...rows, newEmailRow(this.nextKey())])
  }
  protected removeEmail(index: number) {
    this.emailRows.update((rows) => rows.filter((_, i) => i !== index))
  }
  protected addEnrolment() {
    this.enrolmentRows.update((rows) => [...rows, newEnrolmentRow(this.nextKey())])
  }
  protected removeEnrolment(index: number) {
    this.enrolmentRows.update((rows) => rows.filter((_, i) => i !== index))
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
  // SelectField/ReferencePicker report a new value; set it AND mark the row touched
  // so a required-field error surfaces after the user has interacted with it.
  protected setEnroledAt(row: EnrolmentRow, value: string | undefined) {
    this.patchEnrolment(row, { enroledAt: value ?? '', touched: true })
  }
  protected setSchoolType(row: EnrolmentRow, value: string | undefined) {
    this.patchEnrolment(row, { schoolType: value ?? '', touched: true })
  }
  protected setSecurityMarking(value: string | undefined) {
    this.securityMarking.set((value ?? 'Ingen') as SecurityMarking)
  }

  protected goToDetail() {
    void this.router.navigate(['/persons', this.id()])
  }

  protected goBack() {
    void this.router.navigate(['/persons'])
  }

  // Stale-edit protection (UC-X-04). The re-GET + `meta.modified` comparison lives in
  // the SHARED guard; this view only supplies the three entity-specific callbacks.
  // It runs on SAVE ONLY — never on keystroke, and never on a submit that failed
  // validation — so it costs exactly ONE extra `GET /persons/{id}` per valid save attempt.
  //
  // ⚠ The re-GET response is used ONLY for its `meta.modified`. Nothing from it is
  // prefilled into the form: the raw `civicNo.value` is deliberately never displayed
  // (POLICY), and it keeps round-tripping from the ORIGINAL `loaded` record that the guard
  // hands back to `doSave`, not from the fresh copy.
  protected readonly staleGuard = useStaleEditGuard<Person>({
    refetch: () => persons.get(this.id()),
    save: (loadedPerson) => this.doSave(loadedPerson),
    reload: () => this.load(this.id()),
  })

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    const loaded = this.loaded()
    if (!this.isValid() || !loaded) return

    await this.staleGuard.submit(loaded)
  }

  /** The write itself. Reached once the stale check passes, or via "save anyway". */
  private async doSave(loadedPerson: Person) {
    this.saving.set(true)

    // EPPN PRESERVATION RULE (see the header comment): the edited value goes back
    // in POSITION 0 and the untouched remainder follows in its ORIGINAL ORDER, so a
    // record that arrived with 3 EPPNs leaves with 3. isValid guarantees position 0 is
    // non-empty, so the array always satisfies the schema's minItems: 1.
    const eduPersonPrincipalNames = [this.eppn().trim(), ...this.eppnRemainder()]

    // Present rows only; a typeless loaded email keeps its type omitted (D17, `toEmails`).
    const emails = toEmails(this.emailRows())

    // civicNo (POLICY): a typed replacement wins; otherwise the LOADED raw value
    // round-trips unchanged — it was never displayed.
    const civicNoValue =
      this.replaceMode() && this.civicNoReplacement().trim() !== ''
        ? normalizeCivicNo(this.civicNoReplacement())
        : loadedPerson.civicNo.value

    // No data loss: start from the COMPLETE loaded person so any server field this form
    // does not edit round-trips untouched. Override only the edited fields. `meta` is
    // readOnly-on-write — strip it from the PUT body.
    const fullObject: Person = {
      ...loadedPerson,
      givenName: this.givenName().trim(),
      familyName: this.familyName().trim(),
      eduPersonPrincipalNames,
      // D25: `|| 'SE'` resolves the empty case at PAYLOAD ASSEMBLY, so a cleared input stays
      // visibly cleared and nothing snaps back mid-edit.
      civicNo: { value: civicNoValue, nationality: this.nationality().trim() || 'SE' },
      securityMarking: this.securityMarking(),
    }
    delete fullObject.meta

    // middleName: set when non-empty, else remove the (possibly loaded) key.
    const middle = this.middleName().trim()
    if (middle) fullObject.middleName = middle
    else delete fullObject.middleName

    // emails: a PUT replaces the whole document, so an empty set must OMIT the key
    // (sending nothing removes them), not send []. Pruned/emptied rows delete emails.
    if (emails.length > 0) fullObject.emails = emails
    else delete fullObject.emails

    // enrolments (UC-PER-05): built from the present rows per the PRESERVATION rule
    // (`toEnrolments`) — each row spreads its ORIGINAL loaded enrolment and overrides only
    // the edited fields. Like emails, an empty set OMITS the key.
    const enrolments = toEnrolments(this.enrolmentRows())
    if (enrolments.length > 0) fullObject.enrolments = enrolments
    else delete fullObject.enrolments

    // externalIdentifiers (UC-X-06): COMPLETE rows only (`toExternalIdentifiers`). An empty
    // set must be a DELETE and never `externalIdentifiers: null` — an explicit null is
    // rejected 400 by the gateway, while the absent key is accepted 201.
    const externalIdentifiers = toExternalIdentifiers(this.externalIdentifierRows())
    if (externalIdentifiers.length > 0) fullObject.externalIdentifiers = externalIdentifiers
    else delete fullObject.externalIdentifiers

    const ok = await performWrite({
      action: () => persons.update([fullObject]),
      successMessage: t('persons.editForm.updated'),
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
      this.goToDetail()
    }
  }
}

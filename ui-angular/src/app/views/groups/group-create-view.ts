// UC-GRP-02 (create) — replicates the CANONICAL OrganisationCreateView structure
// (REQ-UX-22): required fields first → "Avancerat" disclosure for the id override
// (REQ-UX-01) → sticky SaveBar (REQ-UX-11/21) with one primary Save (REQ-UX-18) →
// dirty-state guard. What a Group adds: two REQUIRED enum SelectFields (groupType,
// schoolType) and the `organisation` reference, picked with the canonical
// ReferencePicker (UC-X-01, REQ-VAL-02/03) so only existing organisations are
// selectable and the dependency-order empty state comes for free.
//
// ⚠ WHICH SCHEMA IS AUTHORITATIVE (UC-INF-27, correction C9). The gateway validates
// every write against `src/main/resources/schema/group.schema.json` — NOT against the
// ingest OpenAPI. The two DISAGREE about `schoolType`: the OpenAPI leaves it optional, the
// runtime schema lists it in `required`. Product decision D5: require in the UI exactly
// what the RUNTIME schema requires, and fabricate nothing. Full argument in the Vue original
// (group-create-view.ts).
import { Component, computed, effect, inject, signal, untracked } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import { AppButton, AppDialog, FormField, SaveBar, SelectField, TextInput } from '@/components/kit'
import * as icons from '@/icons'
import { ReferencePicker } from '@/components/reference-picker'
import { organisationSource, personSource, type PickerOption } from '@/components/pickerSources'
import { groups } from '@/api'
import type { Group } from '@/api'
import {
  membersNotEnrolledIn,
  performWrite,
  useLeaveGuard,
  useMultiReferenceEditor,
  useSchoolTypeCheck,
  type MultiReferenceRow,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { groupErrors, groupWriteFields, type GroupFields } from './group-form'
import { groupTypeOptions, schoolTypeOptions } from '@/utils/enumOptions'
import { UUID_V4, newUuid } from '@/utils/uuid'

type Field = 'displayName' | 'groupType' | 'schoolType' | 'organisation' | 'id'

@Component({
  selector: 'app-group-create-view',
  imports: [
    AppButton,
    AppDialog,
    FormField,
    LucideDynamicIcon,
    ReferencePicker,
    SaveBar,
    SelectField,
    TextInput,
  ],
  templateUrl: './group-create-view.html',
  // activity-form.css carries the picked-rows list this form shares with the activity forms.
  styleUrls: ['../form-view.css', '../activities/activity-form.css'],
})
export class GroupCreateView implements LeaveGuarded {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // --- Form state: plain local signals (no form library, matching the org form). ---
  protected readonly displayName = signal('')
  /** Held as a plain string for SelectField binding; cast to GroupType on submit. */
  protected readonly groupType = signal('')
  /**
   * REQUIRED by `src/main/resources/schema/group.schema.json` (the ingest OpenAPI still says
   * optional — C9). '' is therefore an INVALID state that blocks Save, never "omit the key".
   */
  protected readonly schoolType = signal('')
  /** The picked organisation ID — the ONLY value the ReferencePicker produces. */
  protected readonly organisationId = signal('')
  // Skolverket's open data about the chosen school unit: its school types, and (soft,
  // NON-blocking) the mismatch when this group's school type is not one of them.
  private readonly schoolTypeCheck = useSchoolTypeCheck(
    () => this.organisationId(),
    () => this.schoolType(),
  )
  /** Holds the unit's school types when they mismatch, otherwise null. */
  protected readonly schoolTypeMismatch = this.schoolTypeCheck.mismatch
  /** The school type this form filled in from the school unit; '' while it has filled none. */
  private inheritedSchoolType = ''
  /** Names the unit's school types, which is all there is to inherit when it has several. */
  protected readonly schoolTypeHelper = computed(() => {
    const types = this.schoolTypeCheck.unitSchoolTypes()
    const helper = t('groups.createForm.schoolTypeHelper')
    // On a mismatch the warning names them itself.
    return types?.length && !this.schoolTypeMismatch()
      ? `${helper} ${t('groups.schoolTypesOfUnit', { schoolTypes: types.join(', ') })}`
      : helper
  })

  constructor() {
    // INHERIT: a school unit with exactly ONE school type at Skolverket decides the group's,
    // unless the user already chose one. Several, none, a code this app does not know, or no
    // answer at all (open data unreachable): the user chooses, as before.
    effect(() => {
      const types = this.schoolTypeCheck.unitSchoolTypes()
      untracked(() => {
        if (types?.length !== 1 || this.schoolType() !== '') return
        if (!this.schoolTypeOptions().some((option) => option.value === types[0])) return
        this.inheritedSchoolType = types[0]
        this.schoolType.set(types[0])
      })
    })
  }
  /** OPTIONAL initial roster — each row becomes `{ person: { id } }` on the wire. */
  protected readonly members = useMultiReferenceEditor<MultiReferenceRow>()
  /** What the picker said of each picked person's enrolments (their school types), by id. */
  private readonly memberSchoolTypes = signal<Record<string, string[] | undefined>>({})
  /** Soft, NON-blocking: the picked members with no enrolment in this group's school type. */
  protected readonly membersNotEnrolled = computed(() =>
    membersNotEnrolledIn(this.members.rows(), this.memberSchoolTypes(), this.schoolType()),
  )
  protected addMember(option: PickerOption | null) {
    if (option)
      this.memberSchoolTypes.update((types) => ({ ...types, [option.id]: option.schoolTypes }))
    this.members.add(option)
  }
  // The id is auto-generated (advanced-only editable, REQ-UX-01).
  protected readonly id = signal(newUuid())

  protected readonly advancedOpen = signal(false)
  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been interacted with — inline errors show on blur (text
  // inputs) / on change (select + picker) AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    displayName: false,
    groupType: false,
    schoolType: false,
    organisation: false,
    id: false,
  })
  protected readonly submitAttempted = signal(false)

  // Built ONCE as a field (never inline in the template — a new source object per render
  // would re-trigger the picker's fetches).
  protected readonly orgSource = organisationSource()
  protected readonly peopleSource = personSource()

  // --- Enum SelectField options: VALUES stay the exact contract literals
  // (REQ-UX-13), labels come from the shared i18n catalogs. ---
  protected readonly groupTypeOptions = computed(groupTypeOptions)
  protected readonly schoolTypeOptions = computed(schoolTypeOptions)

  // Dirty once any field diverges from its initial value. The auto-generated id is
  // the baseline, so an untouched form is clean and leaves freely (REQ-UX-11).
  private readonly initialId = this.id()
  private readonly dirty = computed(
    () =>
      this.displayName() !== '' ||
      this.groupType() !== '' ||
      this.schoolType() !== '' ||
      this.organisationId() !== '' ||
      this.members.rows().length > 0 ||
      this.id() !== this.initialId,
  )

  // Dirty-state navigation guard (REQ-UX-11). `markSaved()` after a successful save
  // suppresses the prompt on the post-save navigation to the detail page.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  private readonly fields = computed<GroupFields>(() => ({
    displayName: this.displayName(),
    groupType: this.groupType(),
    schoolType: this.schoolType(),
    organisationId: this.organisationId(),
  }))

  // --- Validation (REQ-VAL-01): required displayName, groupType, schoolType,
  // organisation, id — exactly the `required` list of group.schema.json. ---
  private readonly errors = computed(() => groupErrors('createForm', this.fields()))
  protected readonly displayNameError = computed(() => this.errors().displayName)
  protected readonly groupTypeError = computed(() => this.errors().groupType)
  protected readonly schoolTypeError = computed(() => this.errors().schoolType)
  protected readonly organisationError = computed(() => this.errors().organisation)
  protected readonly idError = computed(() =>
    UUID_V4.test(this.id().trim()) ? '' : t('groups.createForm.errors.idFormat'),
  )

  protected readonly isValid = computed(
    () =>
      !this.displayNameError() &&
      !this.groupTypeError() &&
      !this.schoolTypeError() &&
      !this.organisationError() &&
      !this.idError(),
  )

  /** Show a field's error only after it was touched or a submit was attempted. */
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  // A select/picker has no meaningful blur, so a value change marks it touched
  // (same convention as the enrolment rows in PersonEditView).
  protected setGroupType(value: string | undefined) {
    this.groupType.set(value ?? '')
    this.touch('groupType')
  }
  protected setSchoolType(value: string | undefined) {
    // The user's own choice from here on, so no longer the form's to clear with the unit.
    this.inheritedSchoolType = ''
    this.schoolType.set(value ?? '')
    this.touch('schoolType')
  }
  protected setOrganisation(value: string | undefined) {
    // An inherited school type belonged to the school unit being left.
    if (this.schoolType() === this.inheritedSchoolType) this.schoolType.set('')
    this.organisationId.set(value ?? '')
    this.touch('organisation')
  }

  /** Vue `@click.prevent="advancedOpen = !advancedOpen"`: the signal, not the UA, owns `open`. */
  protected toggleAdvanced(event: Event) {
    event.preventDefault()
    this.advancedOpen.update((open) => !open)
  }

  protected goToList() {
    void this.router.navigate(['/groups'])
  }

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    if (!this.isValid()) return

    this.saving.set(true)
    const newId = this.id().trim()

    // ⚠ `meta` is sent for CONFORMANCE with the ingest OpenAPI (which lists it in
    // `Group.required`), not because the validating group.schema.json needs it — a write
    // without it is accepted, and the gateway rebuilds `meta` on save regardless. So a 400
    // here is some OTHER field's problem. Full explanation in the Vue original.
    const now = new Date().toISOString()
    const group: Group = {
      id: newId,
      meta: { created: now, modified: now },
      ...groupWriteFields(this.fields()),
    }
    // `groupMemberships` is OPTIONAL in group.schema.json: sent only when members were picked,
    // in the same `{ person: { id } }` shape the member editor on GroupDetailView writes
    // (UC-GRP-03), which stays the place to change the roster afterwards.
    const picked = this.members.rows()
    if (picked.length > 0)
      group.groupMemberships = picked.map((row) => ({ person: { id: row.id } }))

    const ok = await performWrite({
      action: () => groups.create([group]),
      successMessage: t('groups.createForm.created'),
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
      void this.router.navigate(['/groups', newId])
    }
  }
}

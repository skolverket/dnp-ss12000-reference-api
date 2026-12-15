// UC-ACT-02 (create) — replicates the CANONICAL OrganisationCreateView structure (REQ-UX-22):
// required fields first → "Avancerat" disclosure for the id override (REQ-UX-01) → sticky
// SaveBar (REQ-UX-11/21) with one primary Save (REQ-UX-18) → dirty-state guard.
//
// What an Activity adds: `groups` (required, non-empty — D33) and `teachers` (optional, duty
// references) are multi-reference editors (UC-GRP-03 shape, useMultiReferenceEditor), both
// SCOPED to the chosen organisation and disabled until there is one (UC-INF-10); and
// `parentActivity` is the Skolverket activity id (UC-ACT-03) — an identifier in an EXTERNAL
// system, never a reference to an activity here. It is one value with two controls: a picker
// over Skolverket's live open-data list (useSkolverketActivities), and the text input for an
// id that list does not have or cannot currently serve.
//
// Required set = the runtime schema `activity.schema.json` (`[id, displayName, groups,
// organisation, activityType, parentActivity]`), not the ingest OpenAPI (C9, product decision
// D5: fabricate nothing). The full argument lives in the Vue original (activity-create-view.ts).
import { Component, computed, inject, signal } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { AppButton, AppDialog, FormField, SaveBar, SelectField, TextInput } from '@/components/kit'
import { ReferencePicker } from '@/components/reference-picker'
import { dutySource, organisationSource, type PickerOption } from '@/components/pickerSources'
import { activities } from '@/api'
import type { Activity } from '@/api'
import {
  performWrite,
  useGroupSchoolTypeCheck,
  useLeaveGuard,
  useMultiReferenceEditor,
  useSchoolTypeCheck,
  useSkolverketActivities,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import {
  activityFields,
  activityGroupSource,
  activityTypeError,
  displayNameError,
  groupsRequiredError,
  organisationError,
  parentActivityError,
} from './activity-form'
import { activityTypeOptions } from '@/utils/enumOptions'
import { UUID_V4, newUuid } from '@/utils/uuid'

/** One editor row: the picked id plus the picker's label (cosmetic, never on the wire). */
interface RefRow {
  id: string
  label: string
}

type Field = 'displayName' | 'groups' | 'organisation' | 'activityType' | 'parentActivity' | 'id'

@Component({
  selector: 'app-activity-create-view',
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
  templateUrl: './activity-create-view.html',
  styleUrls: ['../form-view.css', './activity-form.css'],
})
export class ActivityCreateView implements LeaveGuarded {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // --- Form state: plain local signals (no form library, matching the other forms). ---
  protected readonly displayName = signal('')
  /** Plain string for the select; '' is an INVALID state that blocks Save (required, C9). */
  protected readonly activityType = signal('')
  /** `groups` is REQUIRED and NON-EMPTY (D33) — see `groupsError`. */
  protected readonly groups = useMultiReferenceEditor<RefRow>()
  /** OPTIONAL — each row becomes `{ duty: { id } }` on the wire. */
  protected readonly teachers = useMultiReferenceEditor<RefRow>()
  /** The picked organisation ID — required. */
  protected readonly organisationId = signal('')
  /** The Skolverket activity id, TYPED — the single input for a required field (UC-ACT-03). */
  protected readonly parentActivityId = signal('')
  // Skolverket's live list (open data): its picker fills the id above, and names it back.
  protected readonly skolverket = useSkolverketActivities()
  protected readonly skolverketActivity = computed(() =>
    this.skolverket.find(this.parentActivityId()),
  )
  // Soft, NON-blocking: a Skolverket test activity is for ONE school type. Both checks ask
  // only once such an activity is known, so a form without one makes no extra request.
  protected readonly parentSchoolType = computed(() => this.skolverketActivity()?.schoolType ?? '')
  /** The school unit's school types (per Skolverket) when the test's is not among them. */
  protected readonly unitSchoolTypeMismatch = useSchoolTypeCheck(
    () => (this.parentSchoolType() === '' ? '' : this.organisationId()),
    this.parentSchoolType,
  ).mismatch
  /** The picked groups of another school type than the test's, as "name (school type)". */
  protected readonly groupsOfOtherSchoolType = useGroupSchoolTypeCheck(
    () => this.groups.rows(),
    this.parentSchoolType,
  )
  // The id is auto-generated (advanced-only editable, REQ-UX-01).
  protected readonly id = signal(newUuid())

  protected readonly advancedOpen = signal(false)
  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been interacted with — inline errors show on blur (text inputs) /
  // on change (select, picker, list edit) AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    displayName: false,
    groups: false,
    organisation: false,
    activityType: false,
    parentActivity: false,
    id: false,
  })
  protected readonly submitAttempted = signal(false)

  // Picker sources: never inline in the template (ReferencePicker's usage rule). UC-INF-10 —
  // groups and duties are SCOPED server-side to the chosen organisation; a `computed` is new
  // only when `organisationId` moves. `|| undefined` says "no scope" in the factory's own
  // vocabulary; what really prevents an unscoped query is that both pickers are DISABLED
  // while `organisationId` is ''.
  protected readonly groupPickerSource = computed(() => activityGroupSource(this.organisationId()))
  protected readonly dutyPickerSource = computed(() =>
    dutySource(this.organisationId() || undefined),
  )
  protected readonly orgPickerSource = organisationSource()

  /** UC-INF-10 — which lists the LAST organisation change emptied (drives the notice). */
  protected readonly clearedByOrgChange = signal({ groups: false, teachers: false })
  protected readonly orgChangeCleared = computed(
    () => this.clearedByOrgChange().groups || this.clearedByOrgChange().teachers,
  )

  /**
   * UC-INF-10 — drop every pick that belonged to the organisation being LEFT, and say so.
   * Clearing (not flagging) because flagging needs one fetch per row (the refused N+1). Only
   * called when leaving a NON-EMPTY organisation: the disabled pickers keep "rows non-empty ⇒
   * organisation non-empty" true, so '' → organisation has nothing to orphan.
   */
  private clearOrganisationScopedPicks() {
    const hadGroups = this.groups.rows().length > 0
    const hadTeachers = this.teachers.rows().length > 0
    this.clearedByOrgChange.set({ groups: hadGroups, teachers: hadTeachers })
    if (!hadGroups && !hadTeachers) return
    // Through `setRows`, so both duplicate notices go with the rows they named.
    this.groups.setRows([])
    this.teachers.setRows([])
    // Emptying `groups` arms its error on the change itself (see `removeGroup`).
    if (hadGroups) this.touch('groups')
  }

  // --- Enum select options: VALUES stay the exact contract literals (REQ-UX-13). ---
  protected readonly activityTypeOptions = computed(activityTypeOptions)

  // UC-INF-10 — while the two org-scoped pickers are disabled, their helper says WHY (the
  // helper is wired into aria-describedby, so it reaches a screen-reader user too).
  protected readonly groupsHelper = computed(() =>
    this.organisationId() === ''
      ? t('activities.orgScope.pickOrganisationFirst')
      : t('activities.createForm.groupsHelper'),
  )
  protected readonly teachersHelper = computed(() =>
    this.organisationId() === ''
      ? t('activities.orgScope.pickOrganisationFirst')
      : t('activities.createForm.teachersHelper'),
  )

  // Dirty once any field diverges from its initial value. The auto-generated id is the
  // baseline, so an untouched form is clean and leaves freely (REQ-UX-11).
  private readonly initialId = this.id()
  private readonly dirty = computed(
    () =>
      this.displayName() !== '' ||
      this.activityType() !== '' ||
      this.groups.rows().length > 0 ||
      this.teachers.rows().length > 0 ||
      this.organisationId() !== '' ||
      this.parentActivityId() !== '' ||
      this.id() !== this.initialId,
  )

  // Dirty-state navigation guard (REQ-UX-11). `markSaved()` after a successful save
  // suppresses the prompt on the post-save navigation to the detail page.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  // --- Validation (REQ-VAL-01): all six runtime-schema `required` fields gate Save;
  // `teachers` is the ONE optional field. ---
  protected readonly displayNameError = computed(() =>
    displayNameError(this.displayName(), 'createForm'),
  )
  protected readonly groupsError = computed(() =>
    groupsRequiredError(this.groups.rows(), 'createForm'),
  )
  protected readonly organisationError = computed(() =>
    organisationError(this.organisationId(), 'createForm'),
  )
  protected readonly activityTypeError = computed(() =>
    activityTypeError(this.activityType(), 'createForm'),
  )
  protected readonly parentActivityError = computed(() =>
    parentActivityError(this.parentActivityId(), 'createForm'),
  )
  /** Soft, NON-blocking: a well-formed id that the LOADED Skolverket list does not have. */
  protected readonly parentActivityUnknown = computed(
    () => this.skolverket.loaded() && !this.parentActivityError() && !this.skolverketActivity(),
  )
  protected readonly idError = computed(() =>
    UUID_V4.test(this.id().trim()) ? '' : t('activities.createForm.errors.idFormat'),
  )
  protected readonly isValid = computed(
    () =>
      !this.displayNameError() &&
      !this.groupsError() &&
      !this.organisationError() &&
      !this.activityTypeError() &&
      !this.parentActivityError() &&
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

  /**
   * UC-INF-10 — the ONE path that changes the organisation. A change of VALUE is required
   * (re-picking the same one describes no new scope); `previous !== ''` is the invariant guard.
   */
  protected setOrganisation(value: string | undefined) {
    const next = value ?? ''
    const previous = this.organisationId()
    if (previous !== '' && next !== previous) this.clearOrganisationScopedPicks()
    this.organisationId.set(next)
    this.touch('organisation')
  }

  protected setActivityType(value: string | undefined) {
    this.activityType.set(value ?? '')
    this.touch('activityType')
  }

  /** A pick (or a clear) in the Skolverket picker writes the SAME id the text input edits. */
  protected setParentActivity(value: string | undefined) {
    this.parentActivityId.set(value ?? '')
    this.touch('parentActivity')
  }

  // The `groups` editor's transitions, wrapped ONLY to mark the field touched: an empty list
  // has no blur to hang its error on, so an add or a remove is the interaction.
  protected onGroupSelected(option: PickerOption | null) {
    this.groups.add(option)
    this.touch('groups')
  }

  protected removeGroup(index: number) {
    this.groups.remove(index)
    // Removing the last group raises the error immediately (D33).
    this.touch('groups')
  }

  /** Vue `@click.prevent="advancedOpen = !advancedOpen"`: the signal, not the UA, owns `open`. */
  protected toggleAdvanced(event: Event) {
    event.preventDefault()
    this.advancedOpen.update((open) => !open)
  }

  protected goToList() {
    void this.router.navigate(['/activities'])
  }

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    if (!this.isValid()) return

    this.saving.set(true)
    const newId = this.id().trim()

    // NO `meta` (server-owned; GroupCreateView's is not the pattern).
    const activity: Activity = {
      id: newId,
      ...activityFields({
        displayName: this.displayName(),
        groups: this.groups.rows(),
        organisationId: this.organisationId(),
        activityType: this.activityType(),
        parentActivityId: this.parentActivityId(),
      }),
    }

    // EMPTY `teachers` IS OMITTED, not sent as `[]`: a POST has no prior state to overwrite.
    if (this.teachers.rows().length > 0) {
      activity.teachers = this.teachers.rows().map((row) => ({ duty: { id: row.id } }))
    }

    const ok = await performWrite({
      action: () => activities.create([activity]),
      successMessage: t('activities.createForm.created'),
      errorOptions: {
        // UC-X-01 seam: the gateway's 400 body carries NO field information, so its message
        // is rendered form-level in the SaveBar (toast suppressed by returning true).
        onFieldErrors: (errors) => {
          this.formError.set(errors._form ?? '')
          return true
        },
      },
    })
    this.saving.set(false)

    if (ok) {
      this.leaveGuard.markSaved()
      void this.router.navigate(['/activities', newId])
    }
  }
}

// UC-ACT-04 (edit) — load an activity, edit its six mutable fields, and PUT with the id
// unchanged. Same recipe as OrganisationEditView (load → prefill → loading skeleton /
// not-found fallback → full-object-spread PUT → SaveBar with the onFieldErrors seam → dirty
// guard → read-only id), with the activity-specific fields of the create form (two
// MULTI-reference editors + one single picker + one enum SelectField + a typed id).
//
// The Vue original (ui-old/src/views/activities/ActivityEditView.vue) carries the full argument
// for every rule below; the comments here keep the load-bearing WHY only:
//   - `activity.schema.json` (what the gateway validates) requires
//     [id, displayName, groups, organisation, activityType, parentActivity] with
//     `minItems: 1` on groups (C9, D5, D33); the ingest OpenAPI is the wrong authority.
//   - reference NAMES are resolved inside the loading window, so the rows never paint UUIDs.
//   - `teachers` is the one optional field and an emptied list goes out as `[]` (PUT is a
//     full replace; an omitted key could read as "leave them alone").
//   - `parentActivity` is Skolverket's id: prefilled verbatim, round-trips byte-for-byte.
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
import {
  dutySource,
  organisationSource,
  seedLabel,
  type PickerOption,
} from '@/components/pickerSources'
import { activities } from '@/api'
import type { Activity, DutyAssignment, GroupType } from '@/api'
import {
  performWrite,
  presentError,
  useActivityReferences,
  useBreadcrumbLabel,
  useGroupSchoolTypeCheck,
  useLeaveGuard,
  useMultiReferenceEditor,
  useSchoolTypeCheck,
  useSkolverketActivities,
  useStaleEditGuard,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import {
  ACTIVITY_GROUP_TYPE,
  activityFields,
  activityGroupSource,
  activityTypeError,
  displayNameError,
  groupsRequiredError,
  organisationError,
  parentActivityError,
} from './activity-form'
import { activityTypeOptions } from '@/utils/enumOptions'

/** One row of a multi-reference editor. `label`/`groupType` never reach the wire. */
interface RefRow {
  id: string
  label: string
  /** D34 — a LOADED group row's resolved type (undefined when unknown). */
  groupType?: GroupType
  /** A LOADED teacher row's ORIGINAL DutyAssignment, sent back as it came (no data loss). */
  assignment?: DutyAssignment
}

type Field = 'displayName' | 'groups' | 'organisation' | 'activityType' | 'parentActivity'

/** Load snapshot — the dirty baseline (REQ-UX-11). */
interface Snapshot {
  displayName: string
  activityType: string
  groupKey: string
  teacherKey: string
  organisationId: string
  parentActivityId: string
}

/** A collection's identity for dirty tracking: its row ids, in order ('|' cannot be in a UUID). */
function idKey(rows: readonly RefRow[]): string {
  return rows.map((row) => row.id).join('|')
}

/** D34 — a row whose RESOLVED type is known and wrong. Unknown is not wrong. */
function isWrongGroupType(row: RefRow): boolean {
  return row.groupType !== undefined && row.groupType !== ACTIVITY_GROUP_TYPE
}

@Component({
  selector: 'app-activity-edit-view',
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
  templateUrl: './activity-edit-view.html',
  styleUrls: ['../form-view.css', './activity-form.css', './activity-edit-view.css'],
})
export class ActivityEditView implements LeaveGuarded, OnInit {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  private readonly breadcrumb = useBreadcrumbLabel()

  // The full activity as loaded, kept WHOLE so the PUT can spread it (REQ-UX-11).
  protected readonly loaded = signal<Activity | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)

  // --- Form state, prefilled from the loaded record. ---
  protected readonly displayName = signal('')
  /** Plain string for the SelectField; '' blocks Save (required, UC-INF-27). */
  protected readonly activityType = signal('')
  protected readonly groups = useMultiReferenceEditor<RefRow>()
  protected readonly teachers = useMultiReferenceEditor<RefRow>()
  protected readonly organisationId = signal('')
  protected readonly parentActivityId = signal('')
  // Skolverket's live list (open data): its picker fills the id above, and names it back.
  protected readonly skolverket = useSkolverketActivities()
  protected readonly skolverketActivity = computed(() =>
    this.skolverket.find(this.parentActivityId()),
  )
  /** Soft, NON-blocking: a well-formed id that the LOADED Skolverket list does not have. */
  protected readonly parentActivityUnknown = computed(
    () => this.skolverket.loaded() && !this.parentActivityError() && !this.skolverketActivity(),
  )
  // Soft, NON-blocking: a Skolverket test activity is for ONE school type. Both checks ask
  // only once such an activity is known, so a form without one makes no extra request.
  protected readonly parentSchoolType = computed(() => this.skolverketActivity()?.schoolType ?? '')
  /** The school unit's school types (per Skolverket) when the test's is not among them. */
  protected readonly unitSchoolTypeMismatch = useSchoolTypeCheck(
    () => (this.parentSchoolType() === '' ? '' : this.organisationId()),
    this.parentSchoolType,
  ).mismatch
  /** The linked groups of another school type than the test's, as "name (school type)". */
  protected readonly groupsOfOtherSchoolType = useGroupSchoolTypeCheck(
    () => this.groups.rows(),
    this.parentSchoolType,
  )

  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Inline errors show on blur (text) / on change (picker, list edit) AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    displayName: false,
    groups: false,
    organisation: false,
    activityType: false,
    parentActivity: false,
  })
  protected readonly submitAttempted = signal(false)

  // Picker sources: built once / as computeds, never inline (ReferencePicker's usage rule).
  // UC-INF-10: groups and duties are SCOPED to the organisation; D34 adds the group type.
  protected readonly groupPickerSource = computed(() => activityGroupSource(this.organisationId()))
  protected readonly dutyPickerSource = computed(() =>
    dutySource(this.organisationId() || undefined),
  )
  protected readonly orgPickerSource = organisationSource()

  /** UC-INF-10 — which lists the LAST organisation change emptied (reset per load). */
  protected readonly clearedByOrgChange = signal({ groups: false, teachers: false })
  protected readonly orgChangeCleared = computed(
    () => this.clearedByOrgChange().groups || this.clearedByOrgChange().teachers,
  )

  // Same composable as the list and detail screens: one resolution precedence.
  private readonly references = useActivityReferences()
  protected readonly referencesFailed = this.references.failed

  private readonly initial = signal<Snapshot | null>(null)

  /** UC-INF-31 — required fields ABSENT IN THE RECORD AS LOADED (captured once per load). */
  protected readonly missingAtLoad = signal({ activityType: false, parentActivity: false })
  protected readonly loadedIncomplete = computed(
    () => this.missingAtLoad().activityType || this.missingAtLoad().parentActivity,
  )

  // Vue loads on mount ONLY (no watch on the param, 01 §11.7): reproduced.
  ngOnInit() {
    void this.load(this.id())
  }

  /**
   * UC-INF-10 — drop every pick of the organisation being LEFT. Only `setOrganisation`
   * calls this; `load()` sets the organisation directly, so prefill never wipes the rows.
   */
  private clearOrganisationScopedPicks() {
    const hadGroups = this.groups.rows().length > 0
    const hadTeachers = this.teachers.rows().length > 0
    this.clearedByOrgChange.set({ groups: hadGroups, teachers: hadTeachers })
    if (!hadGroups && !hadTeachers) return
    this.groups.setRows([])
    this.teachers.setRows([])
    // Emptying `groups` arms its error at once: the user is destroying data that exists.
    if (hadGroups) this.touch('groups')
  }

  private async load(id: string) {
    this.loading.set(true)
    this.failed.set(false)
    this.loaded.set(null)
    this.initial.set(null)
    this.missingAtLoad.set({ activityType: false, parentActivity: false })
    this.clearedByOrgChange.set({ groups: false, teachers: false })
    this.breadcrumb.set(null)
    try {
      const activity = await activities.get(id)

      // Names resolved BEFORE the form is revealed; `resolveAll` never rejects.
      await this.references.resolveAll([activity])

      this.displayName.set(activity.displayName)
      this.activityType.set(activity.activityType ?? '')
      this.organisationId.set(activity.organisation.id)

      this.missingAtLoad.set({
        activityType: this.activityType() === '',
        parentActivity: (activity.parentActivity?.id ?? '') === '',
      })

      this.parentActivityId.set(activity.parentActivity?.id ?? '')
      // Through `setRows` (UC-INF-47): replacing the rows also clears the duplicate notice.
      this.groups.setRows(
        activity.groups.map((group) => ({
          id: group.id,
          label: this.references.groupLabel(group),
          groupType: this.references.groupTypeOf(group),
        })),
      )
      // D34 — a loaded wrong-type group is the RECORD's fault: say so at once.
      if (this.groups.rows().some(isWrongGroupType)) this.touch('groups')
      this.teachers.setRows(
        (activity.teachers ?? []).map((assignment) => ({
          id: assignment.duty.id,
          label: this.references.teacherLabel(assignment),
          assignment,
        })),
      )

      this.initial.set({
        displayName: this.displayName(),
        activityType: this.activityType(),
        groupKey: idKey(this.groups.rows()),
        teacherKey: idKey(this.teachers.rows()),
        organisationId: this.organisationId(),
        parentActivityId: this.parentActivityId(),
      })

      // Flipped LAST: this reveals the form.
      this.loaded.set(activity)

      // Aktiviteter › {LOADED name} › Redigera.
      this.breadcrumb.set(activity.displayName)
    } catch (error) {
      this.failed.set(true)
      presentError(error)
    } finally {
      this.loading.set(false)
    }
  }

  protected readonly activityTypeOptions = computed(activityTypeOptions)

  // UC-INF-10 — while the scoped pickers are disabled, their helper says WHY.
  protected readonly groupsHelper = computed(() =>
    this.organisationId() === ''
      ? t('activities.orgScope.pickOrganisationFirst')
      : t('activities.editForm.groupsHelper'),
  )
  protected readonly teachersHelper = computed(() =>
    this.organisationId() === ''
      ? t('activities.orgScope.pickOrganisationFirst')
      : t('activities.editForm.teachersHelper'),
  )

  protected readonly organisationSelectedLabel = computed(() =>
    seedLabel(
      this.loaded()?.organisation,
      this.organisationId(),
      this.references.organisationLabel,
    ),
  )

  // --- Validation (REQ-VAL-01): five fields gate Save. ---
  protected readonly displayNameError = computed(() =>
    displayNameError(this.displayName(), 'editForm'),
  )
  protected readonly groupsError = computed(() => {
    const rows = this.groups.rows()
    const required = groupsRequiredError(rows, 'editForm')
    if (required) return required
    // D34 (edit only: a picked row never carries a type) — the offending rows are NAMED, so
    // the user knows which to remove.
    const wrong = rows.filter(isWrongGroupType)
    if (wrong.length === 0) return ''
    return t('activities.editForm.errors.groupsWrongType', {
      names: wrong.map((row) => row.label).join(', '),
    })
  })
  protected readonly organisationError = computed(() =>
    organisationError(this.organisationId(), 'editForm'),
  )
  protected readonly activityTypeError = computed(() =>
    activityTypeError(this.activityType(), 'editForm'),
  )
  protected readonly parentActivityError = computed(() =>
    parentActivityError(this.parentActivityId(), 'editForm'),
  )

  protected readonly isValid = computed(
    () =>
      !this.displayNameError() &&
      !this.groupsError() &&
      !this.organisationError() &&
      !this.activityTypeError() &&
      !this.parentActivityError(),
  )

  // Dirty relative to the LOAD SNAPSHOT; a null snapshot (skeleton / error) stays clean.
  private readonly dirty = computed(() => {
    const i = this.initial()
    if (!i) return false
    return (
      this.displayName() !== i.displayName ||
      this.activityType() !== i.activityType ||
      idKey(this.groups.rows()) !== i.groupKey ||
      idKey(this.teachers.rows()) !== i.teacherKey ||
      this.organisationId() !== i.organisationId ||
      this.parentActivityId() !== i.parentActivityId
    )
  })

  // Dirty-state navigation guard (REQ-UX-11), shared with every entity form.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  /** Show a field's error only after it was touched or a submit was attempted. */
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  /**
   * UC-INF-10 — the ONE path by which a USER changes the organisation. A change of VALUE is
   * required: re-picking the same organisation must not destroy the loaded rows.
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

  // The `groups` transitions mark the field touched: a list has no blur to hang it on.
  protected onGroupSelected(option: PickerOption | null) {
    this.groups.add(option)
    this.touch('groups')
  }

  protected removeGroup(index: number) {
    this.groups.remove(index)
    // On EDIT removing the last group arms the error immediately (D33).
    this.touch('groups')
  }

  protected goToDetail() {
    void this.router.navigate(['/activities', this.id()])
  }

  protected goBack() {
    void this.router.navigate(['/activities'])
  }

  // Stale-edit protection (UC-X-04): ONE extra GET per valid save; reload re-runs `load()`
  // (the asked-id registry means the lookups do not repeat).
  protected readonly staleGuard = useStaleEditGuard<Activity>({
    refetch: () => activities.get(this.id()),
    save: (loadedActivity) => this.doSave(loadedActivity),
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
  private async doSave(loadedActivity: Activity) {
    this.saving.set(true)

    // NO DATA LOSS: spread the COMPLETE loaded object, override only the edited fields.
    // Kept teachers go out as their ORIGINAL assignment.
    const fullObject: Activity = {
      ...loadedActivity,
      ...activityFields({
        displayName: this.displayName(),
        groups: this.groups.rows(),
        organisationId: this.organisationId(),
        activityType: this.activityType(),
        parentActivityId: this.parentActivityId(),
      }),
      // ALWAYS sent, `[]` when emptied (full-replace PUT; see the header).
      teachers: this.teachers.rows().map((row) => row.assignment ?? { duty: { id: row.id } }),
    }
    // `meta` is readOnly/server-owned: stripped.
    delete fullObject.meta

    const ok = await performWrite({
      action: () => activities.update([fullObject]),
      successMessage: t('activities.editForm.updated'),
      errorOptions: {
        // UC-X-01 seam: the 400 carries no field information, so it is rendered form-level
        // in the SaveBar and the toast is suppressed (returning true).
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

// UC-GRP-04 (edit) — load a group, edit its four mutable fields, and PUT with the
// id unchanged. Same recipe as the canonical OrganisationEditView (load → prefill
// → loading skeleton / not-found fallback → full-object-spread PUT → SaveBar with
// the onFieldErrors seam → dirty guard → read-only id), with the group-specific
// fields of GroupCreateView (two enum selects + the organisation ReferencePicker).
//
// What this screen does NOT own: `groupMemberships`. They are managed inline on
// the detail page (UC-GRP-03), so here they must simply round-trip untouched —
// which the full-object spread below guarantees.
//
// ⚠ WHICH SCHEMA IS AUTHORITATIVE (UC-INF-27, correction C9): the gateway validates writes
// against `src/main/resources/schema/group.schema.json`, which lists `schoolType` in
// `required` (the ingest OpenAPI says optional). Hence no clear button and the key is sent
// unconditionally.
//
// UC-INF-31: a group stored WITHOUT a `schoolType` opens with a form-level notice explaining
// that the RECORD arrived incomplete, instead of only "Skolform krävs." (which reads as the
// user's own mistake). See `schoolTypeMissingAtLoad`. Full argument in the Vue original.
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
import { groups } from '@/api'
import type { Group } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useLeaveGuard,
  useSchoolTypeCheck,
  useStaleEditGuard,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { groupErrors, groupWriteFields, type GroupFields } from './group-form'
import { groupTypeOptions, schoolTypeOptions } from '@/utils/enumOptions'

type Field = 'displayName' | 'groupType' | 'schoolType' | 'organisation'

@Component({
  selector: 'app-group-edit-view',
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
  templateUrl: './group-edit-view.html',
  styleUrl: '../form-view.css',
})
export class GroupEditView implements LeaveGuarded, OnInit {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  private readonly breadcrumb = useBreadcrumbLabel()

  // The full group as loaded from the server. Kept WHOLE so the PUT can spread it
  // and preserve every field this form does not edit — `groupMemberships` above
  // all (no data loss, REQ-UX-11).
  protected readonly loaded = signal<Group | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)

  // --- Form state: the editable fields, prefilled from the loaded record. ---
  protected readonly displayName = signal('')
  /** Held as a plain string for SelectField binding; cast to GroupType on submit. */
  protected readonly groupType = signal('')
  /** REQUIRED by group.schema.json (C9). '' is an INVALID state, never "remove the key". */
  protected readonly schoolType = signal('')
  /** The picked organisation ID — the ONLY value the ReferencePicker produces. */
  protected readonly organisationId = signal('')
  // Soft, NON-blocking: Skolverket's open data does not list this school type for the chosen
  // school unit. Holds the unit's school types when they mismatch, otherwise null.
  protected readonly schoolTypeMismatch = useSchoolTypeCheck(
    () => this.organisationId(),
    () => this.schoolType(),
  ).mismatch
  /**
   * Display text for the already-selected organisation (the picker's `selectedLabel`), from
   * the loaded `ObjectReference.displayName` when the server expanded it. '' MEANS "no name
   * known" (UC-INF-22) — never put the id here as a stand-in.
   */
  protected readonly organisationLabel = signal('')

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
  })
  protected readonly submitAttempted = signal(false)

  // Built ONCE as a field (never inline in the template — a new source object per render
  // would re-trigger the picker's fetches).
  protected readonly orgSource = organisationSource()

  private readonly fields = computed<GroupFields>(() => ({
    displayName: this.displayName(),
    groupType: this.groupType(),
    schoolType: this.schoolType(),
    organisationId: this.organisationId(),
  }))

  // Snapshot of the prefilled values, captured at load — the baseline for dirty
  // tracking so an untouched form is clean and leaves freely (REQ-UX-11).
  private readonly initial = signal<GroupFields | null>(null)

  /**
   * UC-INF-31 — was `schoolType` ABSENT IN THE RECORD AS LOADED? A property of the RECORD:
   * captured ONCE per load and NEVER recomputed from `schoolType()`, so it persists after
   * the user picks and clears a value, and never appears when the user empties a field that
   * arrived filled.
   */
  protected readonly schoolTypeMissingAtLoad = signal(false)

  // Vue loads on mount ONLY (no watch on the param, unlike the detail view): reproduced.
  ngOnInit() {
    void this.load(this.id())
  }

  private async load(id: string) {
    this.loading.set(true)
    this.failed.set(false)
    this.loaded.set(null)
    this.initial.set(null)
    // Cleared with the rest of the per-load state, so a reload (UC-X-04) re-derives it
    // from the FRESH record rather than carrying the previous verdict over.
    this.schoolTypeMissingAtLoad.set(false)
    this.breadcrumb.set(null)
    try {
      const group = await groups.get(id)
      this.loaded.set(group)
      this.displayName.set(group.displayName)
      this.groupType.set(group.groupType)
      this.schoolType.set(group.schoolType ?? '')
      // Read off the RECORD, before any user input exists to confuse it with.
      this.schoolTypeMissingAtLoad.set(this.schoolType() === '')
      this.organisationId.set(group.organisation.id)
      this.organisationLabel.set(group.organisation.displayName ?? '')
      this.initial.set(this.fields())
      // Publish the dynamic breadcrumb label (Grupper › {displayName} › Redigera).
      this.breadcrumb.set(group.displayName)
    } catch (error) {
      this.failed.set(true)
      presentError(error)
    } finally {
      this.loading.set(false)
    }
  }

  // --- Enum SelectField options: VALUES stay the exact contract literals
  // (REQ-UX-13), labels come from the shared i18n catalogs. ---
  protected readonly groupTypeOptions = computed(groupTypeOptions)
  protected readonly schoolTypeOptions = computed(schoolTypeOptions)

  // --- Validation (REQ-VAL-01): the `required` list of group.schema.json minus `id`
  // (not editable here). ---
  private readonly errors = computed(() => groupErrors('editForm', this.fields()))
  protected readonly displayNameError = computed(() => this.errors().displayName)
  protected readonly groupTypeError = computed(() => this.errors().groupType)
  protected readonly schoolTypeError = computed(() => this.errors().schoolType)
  protected readonly organisationError = computed(() => this.errors().organisation)

  protected readonly isValid = computed(
    () =>
      !this.displayNameError() &&
      !this.groupTypeError() &&
      !this.schoolTypeError() &&
      !this.organisationError(),
  )

  // Dirty relative to the LOAD SNAPSHOT: an unchanged form is clean and leaves
  // freely (REQ-UX-11). A null snapshot (skeleton / error) stays clean.
  private readonly dirty = computed(() => {
    const i = this.initial()
    if (!i) return false
    return (
      this.displayName() !== i.displayName ||
      this.groupType() !== i.groupType ||
      this.schoolType() !== i.schoolType ||
      this.organisationId() !== i.organisationId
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

  // A select/picker has no meaningful blur, so a value change marks it touched
  // (same convention as GroupCreateView).
  protected setGroupType(value: string | undefined) {
    this.groupType.set(value ?? '')
    this.touch('groupType')
  }
  protected setSchoolType(value: string | undefined) {
    this.schoolType.set(value ?? '')
    this.touch('schoolType')
  }
  protected setOrganisation(value: string | undefined) {
    this.organisationId.set(value ?? '')
    this.touch('organisation')
  }

  protected goToDetail() {
    void this.router.navigate(['/groups', this.id()])
  }

  protected goBack() {
    void this.router.navigate(['/groups'])
  }

  // Stale-edit protection (UC-X-04): the re-GET + `meta.modified` comparison lives in the
  // SHARED guard and runs on SAVE ONLY, so it costs exactly ONE extra GET per valid save.
  // Groups SEND `meta` (see doSave), but the guard compares two SERVER reads, so the
  // client-stamped `modified` never enters the comparison.
  protected readonly staleGuard = useStaleEditGuard<Group>({
    refetch: () => groups.get(this.id()),
    save: (loadedGroup) => this.doSave(loadedGroup),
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
  private async doSave(loadedGroup: Group) {
    this.saving.set(true)

    // NO DATA LOSS: start from the COMPLETE loaded object, then override only the edited
    // fields. `groupMemberships` is deliberately NOT touched (UC-GRP-03 owns the roster).
    // ⚠ `meta` follows the group rule: loaded `created`, `modified` stamped now — inert,
    // sent for ingest-OpenAPI conformance (see group-create-view.ts).
    const now = new Date().toISOString()
    const fullObject: Group = {
      ...loadedGroup,
      ...groupWriteFields(this.fields()),
      meta: { created: loadedGroup.meta?.created ?? now, modified: now },
    }

    const ok = await performWrite({
      action: () => groups.update([fullObject]),
      successMessage: t('groups.editForm.updated'),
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

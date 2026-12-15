// UC-DUT-03 (edit) — load a duty, edit its three mutable fields, and PUT with the
// id unchanged. Same recipe as the canonical OrganisationEditView (load → prefill
// → loading skeleton / not-found fallback → full-object-spread PUT → SaveBar with
// the onFieldErrors seam → dirty guard → read-only id), with the duty-specific
// fields of DutyCreateView (two ReferencePickers + one enum SelectField).
//
// Field ORDER matches the create form (REQ-UX-22): `dutyAt`, `dutyRole`, `person`.
//
// ⚠ WHICH SCHEMA IS AUTHORITATIVE (UC-INF-27, correction C9): duty.schema.json requires
// `[id, person, dutyAt, dutyRole]`, so `person` gates Save and is sent unconditionally.
// UC-INF-31: a duty stored WITHOUT a person says so with a form-level notice
// (`personMissingAtLoad`) instead of only the bare "Person krävs.".
//
// TWO things this screen solves that the create form does not (full notes in the Vue
// original):
//   (a) SEEDING THE PICKERS WITH NAMES. A loaded duty's references usually carry NO
//       displayName on ingest (REQ-BE-02), so the names come from `useDutyReferences` —
//       the SAME batch lookups the duties list and detail use — and are awaited INSIDE
//       the loading window (see `load`). Loading costs THREE calls at most.
//   (b) RE-POINTING `person` — the picker's own clear undoes a mis-pick, after which the
//       field is invalid and Save is blocked, exactly as on `dutyAt`.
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
} from '@/components/kit'
import * as icons from '@/icons'
import { ReferencePicker } from '@/components/reference-picker'
import { StaleEditDialog } from '@/components/stale-edit-dialog'
import { organisationSource, personSource, seedLabel } from '@/components/pickerSources'
import { duties } from '@/api'
import type { Duty } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useDutyReferences,
  useLeaveGuard,
  useStaleEditGuard,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t, te } from '@/i18n'
import { enumLabel } from '@/utils/enumLabel'
import { dutyErrors, dutyWriteFields, personHasActiveEnrolment, type DutyFields } from './duty-form'
import { dutyRoleOptions } from '@/utils/enumOptions'

type Field = 'dutyAt' | 'dutyRole' | 'person'

@Component({
  selector: 'app-duty-edit-view',
  imports: [
    AppButton,
    AppDialog,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    FormField,
    LucideDynamicIcon,
    ReferencePicker,
    SaveBar,
    SelectField,
    StaleEditDialog,
  ],
  templateUrl: './duty-edit-view.html',
  styleUrls: ['../form-view.css', './duty-edit-view.css'],
})
export class DutyEditView implements LeaveGuarded, OnInit {
  protected readonly icons = icons
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  private readonly breadcrumb = useBreadcrumbLabel()

  // The full duty as loaded from the server. Kept WHOLE so the PUT can spread it and
  // preserve every field this form does not edit (no data loss, REQ-UX-11).
  protected readonly loaded = signal<Duty | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)

  // --- Form state: the editable fields, prefilled from the loaded record. ---
  /** The picked organisation ID — required (`dutyAt`). */
  protected readonly dutyAtId = signal('')
  /** Held as a plain string for SelectField binding; cast to DutyRole on submit. */
  protected readonly dutyRole = signal('')
  /** The picked person ID — REQUIRED (C9). '' blocks Save, never "remove the key". */
  protected readonly personId = signal('')
  // Soft warning: a NEWLY picked person has an active enrolment. Never blocks Save.
  // shortcut: checked on pick only, not for the person the duty loaded with; check in
  // load() too if existing conflicts should be flagged (one more GET per load).
  protected readonly personEnrolled = signal(false)

  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been interacted with — inline errors show on change (select +
  // picker) AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    dutyAt: false,
    dutyRole: false,
    person: false,
  })
  protected readonly submitAttempted = signal(false)

  // Built ONCE (a new source object per render would re-trigger the picker's fetches).
  protected readonly orgSource = organisationSource()
  protected readonly peopleSource = personSource()

  // Reference-name resolution: the SAME composable the list and detail screens use.
  private readonly references = useDutyReferences()
  protected readonly referencesFailed = this.references.failed

  private readonly fields = computed<DutyFields>(() => ({
    dutyAtId: this.dutyAtId(),
    dutyRole: this.dutyRole(),
    personId: this.personId(),
  }))

  // Snapshot of the prefilled values, captured at load — the baseline for dirty tracking.
  private readonly initial = signal<DutyFields | null>(null)

  /**
   * UC-INF-31 — was `person` ABSENT IN THE RECORD AS LOADED? A property of the RECORD:
   * captured ONCE per load and NEVER recomputed from `personId`, so a duty that arrived
   * without a person stays "incomplete as loaded" even after a pick and a clear, while
   * one that arrived WITH a person never shows the notice, however the user empties it.
   */
  protected readonly personMissingAtLoad = signal(false)

  // Vue loads on mount ONLY (no watch on the param — quirk 01 §11.7): reproduced.
  ngOnInit() {
    void this.load(this.id())
  }

  private async load(id: string) {
    this.loading.set(true)
    this.failed.set(false)
    this.loaded.set(null)
    this.initial.set(null)
    // Cleared with the rest of the per-load state, so a reload (UC-X-04) re-derives it.
    this.personMissingAtLoad.set(false)
    this.personEnrolled.set(false)
    this.breadcrumb.set(null)
    try {
      const duty = await duties.get(id)
      this.dutyAtId.set(duty.dutyAt.id)
      this.dutyRole.set(duty.dutyRole)
      this.personId.set(duty.person?.id ?? '')
      // Read off the RECORD, before any user input exists to confuse it with.
      this.personMissingAtLoad.set(this.personId() === '')
      this.initial.set(this.fields())

      // ⚠ The reference NAMES are resolved BEFORE the form is revealed, so the pickers
      // mount with the label in hand and the form is never briefly wrong. `resolve` never
      // rejects (a failure surfaces through `referencesFailed`), so a degraded lookup
      // cannot turn a good record into the not-found page.
      await this.references.resolve([duty])

      // Flipped LAST: this is what reveals the form.
      this.loaded.set(duty)

      // Dynamic breadcrumb (REQ-UX-10): the LOADED role's label (a Duty has no name), via
      // `enumLabel` so an unknown wire role reads as the raw value (UC-INF-45).
      this.breadcrumb.set(enumLabel({ t, te }, 'duties.dutyRole', duty.dutyRole))
    } catch (error) {
      this.failed.set(true)
      presentError(error)
    } finally {
      this.loading.set(false)
    }
  }

  // --- Enum SelectField options: VALUES stay the exact contract literals (REQ-UX-13). ---
  protected readonly dutyRoleOptions = computed(dutyRoleOptions)

  protected readonly dutyAtSelectedLabel = computed(() =>
    seedLabel(this.loaded()?.dutyAt, this.dutyAtId(), this.references.organisationLabel),
  )
  protected readonly personSelectedLabel = computed(() =>
    seedLabel(this.loaded()?.person, this.personId(), this.references.personLabel),
  )

  // --- Validation (REQ-VAL-01): the id is not editable here, so these three are the hard
  // requirements of duty.schema.json. ---
  private readonly errors = computed(() => dutyErrors('editForm', this.fields()))
  protected readonly dutyAtError = computed(() => this.errors().dutyAt)
  protected readonly dutyRoleError = computed(() => this.errors().dutyRole)
  protected readonly personError = computed(() => this.errors().person)

  protected readonly isValid = computed(
    () => !this.dutyAtError() && !this.dutyRoleError() && !this.personError(),
  )

  // Dirty relative to the LOAD SNAPSHOT: an unchanged form is clean and leaves
  // freely (REQ-UX-11). A null snapshot (skeleton / error) stays clean.
  private readonly dirty = computed(() => {
    const i = this.initial()
    if (!i) return false
    return (
      this.dutyAtId() !== i.dutyAtId ||
      this.dutyRole() !== i.dutyRole ||
      this.personId() !== i.personId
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

  private touch(field: Field) {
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

  protected goToDetail() {
    void this.router.navigate(['/duties', this.id()])
  }

  protected goBack() {
    void this.router.navigate(['/duties'])
  }

  // Stale-edit protection (UC-X-04): runs on SAVE ONLY and costs ONE extra GET — it does
  // NOT repeat the reference lookups. `reload` re-runs `load()` in full to put correct
  // NAMES back; the same `useDutyReferences` instance reuses names it already holds.
  protected readonly staleGuard = useStaleEditGuard<Duty>({
    refetch: () => duties.get(this.id()),
    save: (loadedDuty) => this.doSave(loadedDuty),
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
  private async doSave(loadedDuty: Duty) {
    this.saving.set(true)

    // NO DATA LOSS: start from the COMPLETE loaded object, then override only the edited
    // fields. `meta` is STRIPPED (server-owned, required by neither schema). The `id` comes
    // from the spread and is never rewritten (PUT is an upsert keyed by id).
    const fullObject: Duty = { ...loadedDuty, ...dutyWriteFields(this.fields()) }
    delete fullObject.meta

    const ok = await performWrite({
      action: () => duties.update([fullObject]),
      successMessage: t('duties.editForm.updated'),
      errorOptions: {
        // UC-X-01 seam: the 400 body carries NO field information, so its message goes to
        // the SaveBar (never guessed onto a field) and the toast is suppressed.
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

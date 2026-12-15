// UC-ORG-03 (edit) — load an organisation, edit the two mutable fields, and PUT
// with the id unchanged. Mirrors the canonical create form (validation, SaveBar,
// dirty-guard, performWrite + onFieldErrors seam) but: prefills from the loaded
// record, shows a loading skeleton / not-found fallback like the detail view,
// renders `id` read-only (no Advanced disclosure), and — critically — preserves every
// field the server returned so a save never drops data (REQ-UX-11 / no data loss).
import { Component, computed, inject, input, signal, type OnInit } from '@angular/core'
import { Router } from '@angular/router'
import {
  AppButton,
  AppDialog,
  AppSkeleton,
  EmptyState,
  EmptyStateAction,
  FormField,
  SaveBar,
  TextInput,
} from '@/components/kit'
import { StaleEditDialog } from '@/components/stale-edit-dialog'
import { organisations } from '@/api'
import type { Organisation } from '@/api'
import {
  performWrite,
  presentError,
  useBreadcrumbLabel,
  useLeaveGuard,
  useStaleEditGuard,
} from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'

type Field = 'displayName' | 'schoolUnitCode'

@Component({
  selector: 'app-organisation-edit-view',
  imports: [
    AppButton,
    AppDialog,
    AppSkeleton,
    EmptyState,
    EmptyStateAction,
    FormField,
    SaveBar,
    TextInput,
    StaleEditDialog,
  ],
  templateUrl: './organisation-edit-view.html',
  styleUrl: '../form-view.css',
})
export class OrganisationEditView implements LeaveGuarded, OnInit {
  /** Route param `:id` (withComponentInputBinding). */
  readonly id = input.required<string>()

  private readonly router = inject(Router)
  protected readonly t = t
  private readonly breadcrumb = useBreadcrumbLabel()

  // The full organisation as loaded from the server. Kept whole so the PUT can
  // spread it and preserve fields this form does not edit (no data loss).
  protected readonly loaded = signal<Organisation | null>(null)
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)

  // --- Form state: the two editable fields, prefilled from the loaded record. ---
  protected readonly displayName = signal('')
  protected readonly schoolUnitCode = signal('')

  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been blurred — inline errors show on blur AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    displayName: false,
    schoolUnitCode: false,
  })
  protected readonly submitAttempted = signal(false)

  // Vue loads on mount ONLY (no watch on the param, unlike the detail view): reproduced.
  ngOnInit() {
    void this.load(this.id())
  }

  private async load(id: string) {
    this.loading.set(true)
    this.failed.set(false)
    this.loaded.set(null)
    this.breadcrumb.set(null)
    try {
      const org = await organisations.get(id)
      this.loaded.set(org)
      // LOAD TOLERATES AN ABSENT NAME; SAVE STILL REQUIRES ONE (see `displayNameError`).
      // `displayName` is optional in organisation.schema.json; without the `?? ''` the
      // `.trim()` in `displayNameError` threw and the whole screen rendered blank.
      this.displayName.set(org.displayName ?? '')
      this.schoolUnitCode.set(org.schoolUnitCode)
      // Organisationer › {displayName} › Redigera; `null` for a nameless record.
      this.breadcrumb.set(org.displayName ?? null)
    } catch (error) {
      this.failed.set(true)
      presentError(error)
    } finally {
      this.loading.set(false)
    }
  }

  // --- Validation (REQ-VAL-01): required non-empty (same as create). ---
  //
  // ⚠ Stricter than organisation.schema.json (`required: [id, schoolUnitCode]`), permitted by
  // D5, and applied to a LOADED nameless record too: loading tolerates the absence, saving
  // still demands a name (a nameless organisation is unusable across five surfaces; see
  // OrganisationCreateView and the Vue original for the full argument). `id` is not validated:
  // it is read-only and round-trips via the spread in `doSave`.
  protected readonly displayNameError = computed(() =>
    this.displayName().trim() === '' ? t('organisations.editForm.errors.displayNameRequired') : '',
  )
  protected readonly schoolUnitCodeError = computed(() =>
    this.schoolUnitCode().trim() === ''
      ? t('organisations.editForm.errors.schoolUnitCodeRequired')
      : '',
  )

  protected readonly isValid = computed(
    () => !this.displayNameError() && !this.schoolUnitCodeError(),
  )

  // Dirty relative to the LOADED values: an unchanged form is clean and leaves
  // freely (REQ-UX-11). Guards against a null load (skeleton/error) staying clean.
  private readonly dirty = computed(() => {
    const loaded = this.loaded()
    if (!loaded) return false
    return (
      // ⚠ The `?? ''` MIRRORS the one in `load`: a nameless record loads as '' while
      // `loaded.displayName` stays undefined, and a bare `!==` would call it DIRTY.
      this.displayName() !== (loaded.displayName ?? '') ||
      this.schoolUnitCode() !== loaded.schoolUnitCode
    )
  })

  // Dirty-state navigation guard (REQ-UX-11), shared with the create form.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  /** Show a field's error only after it was blurred or a submit was attempted. */
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  protected goToDetail() {
    void this.router.navigate(['/organisations', this.id()])
  }

  protected goBack() {
    void this.router.navigate(['/organisations'])
  }

  // Stale-edit protection (UC-X-04): the re-GET + `meta.modified` comparison lives in the
  // SHARED guard. It runs on SAVE ONLY (never on keystroke, never on a submit that failed
  // validation), so it costs exactly ONE extra GET per valid save attempt. Comparing against
  // `loaded()` is deliberate: that is the very object the payload spreads.
  protected readonly staleGuard = useStaleEditGuard<Organisation>({
    refetch: () => organisations.get(this.id()),
    save: (loadedOrg) => this.doSave(loadedOrg),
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
  private async doSave(loadedOrg: Organisation) {
    this.saving.set(true)

    // No data loss: start from the COMPLETE loaded object (keeps `id` and any fields the
    // server returned that this form doesn't edit), then override only the two edited
    // fields. `meta` is readOnly-on-write — strip it from the PUT body.
    const fullObject: Organisation = {
      ...loadedOrg,
      displayName: this.displayName().trim(),
      schoolUnitCode: this.schoolUnitCode().trim(),
    }
    delete fullObject.meta

    const ok = await performWrite({
      action: () => organisations.update([fullObject]),
      successMessage: t('organisations.editForm.updated'),
      errorOptions: {
        // UC-X-01 seam: render a 400's message as a form-level error in the
        // SaveBar and suppress the toast (returning true).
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

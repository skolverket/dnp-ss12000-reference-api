// UC-ORG-02 (create) — the CANONICAL entity CREATE form. The other four entity
// create forms (persons/groups/duties/activities) replicate this exact structure
// (REQ-UX-22): required fields first → "Avancerat" disclosure for the id override
// (REQ-UX-01 progressive disclosure) → sticky SaveBar (REQ-UX-11/21) with one
// primary Save (REQ-UX-18). Dirty-state guard confirms before leaving unsaved
// changes. Copy their conventions; do not reinvent.
import { Component, computed, inject, signal } from '@angular/core'
import { Router } from '@angular/router'
import { AppDialog, FormField, SaveBar, TextInput } from '@/components/kit'
import { organisations } from '@/api'
import { performWrite, useLeaveGuard } from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { t } from '@/i18n'
import { UUID_V4, newUuid } from '@/utils/uuid'

type Field = 'displayName' | 'schoolUnitCode' | 'id'

@Component({
  selector: 'app-organisation-create-view',
  imports: [AppDialog, FormField, SaveBar, TextInput],
  templateUrl: './organisation-create-view.html',
  styleUrl: '../form-view.css',
})
export class OrganisationCreateView implements LeaveGuarded {
  private readonly router = inject(Router)
  protected readonly t = t

  // --- Form state: plain local signals (no form library, REQ) ---
  protected readonly displayName = signal('')
  protected readonly schoolUnitCode = signal('')
  // The id is auto-generated (advanced-only editable, REQ-UX-01).
  protected readonly id = signal(newUuid())

  protected readonly advancedOpen = signal(false)
  protected readonly saving = signal(false)
  // Form-level error rendered in the SaveBar slot (server 400 via onFieldErrors).
  protected readonly formError = signal('')

  // Which fields have been blurred — inline errors show on blur AND on submit.
  private readonly touched = signal<Record<Field, boolean>>({
    displayName: false,
    schoolUnitCode: false,
    id: false,
  })
  protected readonly submitAttempted = signal(false)

  // Dirty once any field diverges from its initial value. The auto-generated id is
  // the baseline, so an untouched form is clean and leaves freely (REQ-UX-11).
  private readonly initialId = this.id()
  private readonly dirty = computed(
    () => this.displayName() !== '' || this.schoolUnitCode() !== '' || this.id() !== this.initialId,
  )

  // Dirty-state navigation guard (REQ-UX-11), shared with the edit form. `markSaved()` after
  // a successful save suppresses the prompt on the post-save navigation to the detail page.
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  /** canDeactivate (leaveGuard): holds the navigation while the form is dirty. */
  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  // --- Validation (REQ-VAL-01): required non-empty + UUID v4 for a manual id. ---
  //
  // ⚠ THIS FORM REQUIRES MORE THAN THE VALIDATOR DOES, AND THAT IS DELIBERATE (D5: the runtime
  // schema is a FLOOR, not a ceiling). organisation.schema.json requires only
  // `[id, schoolUnitCode]`, but `displayName` gates Save anyway: an organisation is IDENTIFIED
  // by it everywhere it is referenced (picker label and name search in pickerSources.ts, the
  // list's primary sortable column, the detail h1 and breadcrumb), so a nameless one renders
  // blank in all of them. The full argument is in the Vue original (organisation-create-view.ts).
  //
  // `idError` is a FORMAT check on the advanced override, NOT a required-field claim.
  protected readonly displayNameError = computed(() =>
    this.displayName().trim() === ''
      ? t('organisations.createForm.errors.displayNameRequired')
      : '',
  )
  protected readonly schoolUnitCodeError = computed(() =>
    this.schoolUnitCode().trim() === ''
      ? t('organisations.createForm.errors.schoolUnitCodeRequired')
      : '',
  )
  protected readonly idError = computed(() =>
    UUID_V4.test(this.id().trim()) ? '' : t('organisations.createForm.errors.idFormat'),
  )

  protected readonly isValid = computed(
    () => !this.displayNameError() && !this.schoolUnitCodeError() && !this.idError(),
  )

  /** Show a field's error only after it was blurred or a submit was attempted. */
  protected shownError(field: Field, message: string): string {
    if (!message) return ''
    return this.touched()[field] || this.submitAttempted() ? message : ''
  }

  protected touch(field: Field) {
    this.touched.update((touched) => ({ ...touched, [field]: true }))
  }

  /** Vue `@click.prevent="advancedOpen = !advancedOpen"`: the signal, not the UA, owns `open`. */
  protected toggleAdvanced(event: Event) {
    event.preventDefault()
    this.advancedOpen.update((open) => !open)
  }

  protected goToList() {
    void this.router.navigate(['/organisations'])
  }

  protected async onSubmit(event: Event) {
    event.preventDefault()
    this.submitAttempted.set(true)
    this.formError.set('')
    if (!this.isValid()) return

    this.saving.set(true)
    const newId = this.id().trim()
    const ok = await performWrite({
      action: () =>
        organisations.create([
          {
            id: newId,
            displayName: this.displayName().trim(),
            schoolUnitCode: this.schoolUnitCode().trim(),
          },
        ]),
      successMessage: t('organisations.createForm.created'),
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
      void this.router.navigate(['/organisations', newId])
    }
  }
}

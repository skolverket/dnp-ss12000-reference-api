// UC-PER-07 (bulk import) — CSV template → upload → column mapping →
// validate-only dry-run → chunked import → per-chunk failure report →
// resubmit-only-failed. The pure logic (template CSV, parse, auto-map, chunk,
// payload build) lives in @/utils/personImport so this view stays a thin
// orchestrator; per-row validation runs here because it needs i18n messages.
//
// State machine (kept simple, no store): idle → mapped → validated → importing
// → done. A resubmit re-enters importing → done.
//
// REQ-UX-09 (civicNo protection): the raw personnummer lives ONLY inside each
// row's `raw` cell map. It is surfaced solely through maskCivicNo in the preview
// and never rendered raw or logged — the chunk-failure handler logs code+status
// only, never the payload.
import { Component, computed, inject, signal } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppBadge,
  AppButton,
  AppDialog,
  DataTable,
  DataTableRowActions,
  FormField,
  SelectField,
  TextInput,
  useToast,
} from '@/components/kit'
import * as icons from '@/icons'
import type { DataTableColumn, SelectOption } from '@/components/kit'
import { ApiError, persons } from '@/api'
import type { SecurityMarking } from '@/api'
import { useLeaveGuard } from '@/composables'
import type { LeaveGuarded } from '@/leave-guard'
import { hasValidCivicNoCharacters, shouldWarnPersonnummer } from '@/utils/personnummer'
import { maskCivicNo } from '@/utils/format'
import {
  buildPerson,
  buildTemplateCsv,
  autoMap,
  chunk,
  clampChunkSize,
  DEFAULT_CHUNK_SIZE,
  EMAIL_TYPES,
  EPPN_SEPARATOR,
  IMPORT_FIELDS,
  missingRequiredMappings,
  parseCsv,
  REQUIRED_FIELDS,
  resolveValue,
  SECURITY_MARKINGS,
  UNMAPPED,
  type FieldMapping,
  type ImportField,
} from '@/utils/personImport'
import { EPPN_MAX_LENGTH, EPPN_RE } from '@/utils/eppn'
import { newUuid } from '@/utils/uuid'
import { t } from '@/i18n'

// Pragmatic email + alpha-2 formats — the SAME rules as PersonCreateView (REQ-VAL-01).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ALPHA2_RE = /^[A-Za-z]{2}$/

type Phase = 'idle' | 'mapped' | 'validated' | 'importing' | 'done'

interface ImportRow {
  /** Generated at parse time and STABLE across dry-run/import/resubmit, so a
   *  resubmit re-POSTs the SAME id — an idempotent (upsert-by-id) safe retry. */
  id: string
  /** 1-based display row number. */
  index: number
  /** Parsed cells keyed by file header. Holds civicNo — NEVER rendered raw. */
  raw: Record<string, string>
  /** Translated validation errors (block import) and soft warnings (do not). */
  errors: string[]
  warnings: string[]
  /** Import outcome. */
  imported: boolean
  failed: boolean
  failMessage: string
}

interface RowDisplay {
  variant: 'error' | 'warning' | 'success'
  label: string
  messages: string[]
}

// Read via FileReader (works in every target browser) and decode the bytes here. Excel on
// Windows saves plain "CSV" in Windows-1252, not UTF-8; `readAsText` would turn every å/ä/ö
// in such a file into U+FFFD and the row would still look valid. So: strict UTF-8 first,
// Windows-1252 when the bytes are not UTF-8. We never log the file contents (REQ-UX-09).
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const bytes = reader.result as ArrayBuffer
      try {
        resolve(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      } catch {
        resolve(new TextDecoder('windows-1252').decode(bytes))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsArrayBuffer(file)
  })
}

function rowStatus(row: ImportRow): 'error' | 'warning' | 'valid' {
  if (row.errors.length > 0) return 'error'
  if (row.warnings.length > 0) return 'warning'
  return 'valid'
}

/**
 * `mapping-<field as kebab-case>` — the id of ONE column-mapping select (D23 / UC-INF-74
 * phase 2b-ii). The field name is a compile-time constant that is also the CSV template's
 * header, so it is a stable business value. The kebab transform is DataTable.columnTestid's,
 * character for character. No row-container id: a mapping row holds exactly ONE control.
 */
function mappingTestid(field: ImportField): string {
  return `mapping-${field.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
}

@Component({
  selector: 'app-person-import-view',
  imports: [
    AppBadge,
    AppButton,
    AppDialog,
    DataTable,
    DataTableRowActions,
    FormField,
    SelectField,
    TextInput,
    LucideDynamicIcon,
  ],
  templateUrl: './person-import-view.html',
  styleUrls: ['../form-view.css', './person-import-view.css'],
})
export class PersonImportView implements LeaveGuarded {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t
  protected readonly IMPORT_FIELDS = IMPORT_FIELDS
  protected readonly mappingTestid = mappingTestid

  protected readonly phase = signal<Phase>('idle')
  protected readonly fileName = signal('')
  private readonly fileHeaders = signal<string[]>([])
  // Rows are replaced, never mutated in place: a new object is what tells the preview
  // table that a row's status changed (Vue tracked the in-place writes deeply).
  protected readonly rows = signal<ImportRow[]>([])
  protected readonly mapping = signal<FieldMapping>({} as FieldMapping)
  protected readonly parseError = signal('')
  protected readonly chunkSizeRaw = signal(String(DEFAULT_CHUNK_SIZE))
  protected readonly progress = signal<{ current: number; total: number } | null>(null)

  // --- Leave guard (REQ-UX-11): dirty while an import is in flight OR while parsed
  // rows exist that are not all imported. A fully successful import clears it (and
  // markSaved() suppresses the prompt on the link back to the list). ---
  private readonly dirty = computed(
    () =>
      this.phase() === 'importing' ||
      (this.rows().length > 0 && !this.rows().every((r) => r.imported)),
  )
  protected readonly leaveGuard = useLeaveGuard(() => this.dirty())

  canLeave(): boolean | Promise<boolean> {
    return this.leaveGuard.canLeave()
  }

  // --- Step 1: template download. ---
  protected downloadTemplate() {
    const csv = buildTemplateCsv()
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'personer-import-mall.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  // --- Step 2: file upload + parse. ---
  protected async onFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return

    this.parseError.set('')
    this.fileName.set(file.name)

    let text: string
    try {
      text = await readFileText(file)
    } catch {
      this.parseError.set(t('persons.import.upload.parseError'))
      return
    }
    // Allow re-selecting the same file to re-trigger `change`.
    input.value = ''

    const parsed = parseCsv(text)
    if (parsed.records.length === 0) {
      this.parseError.set(t('persons.import.upload.empty'))
      this.rows.set([])
      this.phase.set('idle')
      return
    }

    this.fileHeaders.set(parsed.headers)
    this.mapping.set(autoMap(parsed.headers))
    this.rows.set(
      parsed.records.map((raw, i) => ({
        id: newUuid(),
        index: i + 1,
        raw,
        errors: [],
        warnings: [],
        imported: false,
        failed: false,
        failMessage: '',
      })),
    )
    this.progress.set(null)
    this.phase.set('mapped')
  }

  // --- Step 3: column mapping. ---
  protected readonly headerOptions = computed<SelectOption[]>(() => [
    { value: UNMAPPED, label: t('persons.import.mapping.none') },
    ...this.fileHeaders().map((header) => ({ value: header, label: header })),
  ])
  protected readonly requiredFieldSet = new Set<ImportField>(REQUIRED_FIELDS)

  protected onMappingChange(field: ImportField, value: string | undefined) {
    this.mapping.set({ ...this.mapping(), [field]: value ?? UNMAPPED })
    // A mapping change invalidates any prior dry-run — go back a step.
    if (this.phase() === 'validated') this.phase.set('mapped')
  }

  protected readonly missingRequired = computed(() => missingRequiredMappings(this.mapping()))
  protected readonly missingRequiredLabel = computed(() =>
    t('persons.import.mapping.missingRequired', {
      fields: this.missingRequired()
        .map((f) => t(`persons.import.mapping.fields.${f}`))
        .join(', '),
    }),
  )
  protected readonly canValidate = computed(
    () => this.rows().length > 0 && this.missingRequired().length === 0,
  )

  // --- Step 4: validate-only dry-run (nothing is submitted here). ---
  private validateRow(row: ImportRow, firstSeenEppn: Map<string, number>): ImportRow {
    const errors: string[] = []
    const warnings: string[] = []
    const mapping = this.mapping()
    const value = (field: ImportField) => resolveValue(row.raw, mapping, field)

    if (value('givenName') === '') errors.push(t('persons.import.rowErrors.givenNameRequired'))
    if (value('familyName') === '') errors.push(t('persons.import.rowErrors.familyNameRequired'))

    // ONE EPPN per person (product rule): the cell holds exactly one value.
    const eppn = value('eduPersonPrincipalNames')
    if (eppn === '') {
      errors.push(t('persons.import.rowErrors.eppnRequired'))
    } else if (eppn.includes(EPPN_SEPARATOR)) {
      // A ';' cell is REJECTED, never silently truncated to its first value —
      // that would discard data the user explicitly typed.
      errors.push(t('persons.import.rowErrors.eppnSingleOnly'))
    } else if (!EPPN_RE.test(eppn)) {
      errors.push(t('persons.import.rowErrors.eppnFormat'))
    } else if ((firstSeenEppn.get(eppn) ?? row.index) < row.index) {
      // File-wide uniqueness: an EPPN first seen on an EARLIER row (REQ-VAL-01,
      // matching the "later row carries the error" convention).
      errors.push(t('persons.import.rowErrors.eppnDuplicateInFile'))
    } else if (eppn.length > EPPN_MAX_LENGTH) {
      errors.push(t('persons.import.rowErrors.eppnLength', { max: EPPN_MAX_LENGTH }))
    }

    const civic = value('civicNo')
    if (civic === '') {
      errors.push(t('persons.import.rowErrors.civicNoRequired'))
    } else if (!hasValidCivicNoCharacters(civic)) {
      errors.push(t('persons.import.rowErrors.civicNoFormat'))
    } else if (shouldWarnPersonnummer(civic)) {
      // Soft warning only (TF-numbers exempt) — never blocks import (policy, UC-PER-03).
      warnings.push(t('persons.import.rowWarnings.civicNo'))
    }

    const nationality = value('nationality')
    if (nationality !== '' && !ALPHA2_RE.test(nationality)) {
      errors.push(t('persons.import.rowErrors.nationalityFormat'))
    }

    const email = value('email')
    if (email !== '') {
      if (!EMAIL_RE.test(email)) errors.push(t('persons.import.rowErrors.emailFormat'))
      const type = value('emailType')
      if (type === '') {
        errors.push(t('persons.import.rowErrors.emailTypeRequired'))
      } else if (!EMAIL_TYPES.includes(type as (typeof EMAIL_TYPES)[number])) {
        errors.push(t('persons.import.rowErrors.emailTypeInvalid'))
      }
    }

    const securityMarking = value('securityMarking')
    if (securityMarking !== '' && !SECURITY_MARKINGS.includes(securityMarking as SecurityMarking)) {
      errors.push(t('persons.import.rowErrors.securityMarkingInvalid'))
    }

    return { ...row, errors, warnings }
  }

  protected runDryRun() {
    if (!this.canValidate()) return
    // First occurrence of each EPPN across the file (one candidate value per row).
    const firstSeenEppn = new Map<string, number>()
    for (const row of this.rows()) {
      const eppn = resolveValue(row.raw, this.mapping(), 'eduPersonPrincipalNames')
      // Only a well-formed SINGLE value joins the cross-row comparison: a ';' cell
      // already carries its own row error and its raw text is not one EPPN.
      if (eppn === '' || eppn.includes(EPPN_SEPARATOR)) continue
      if (!firstSeenEppn.has(eppn)) firstSeenEppn.set(eppn, row.index)
    }
    this.rows.set(this.rows().map((row) => this.validateRow(row, firstSeenEppn)))
    this.phase.set('validated')
  }

  // --- Row status + display. ---
  protected rowDisplay(row: ImportRow): RowDisplay {
    if (row.failed) {
      return {
        variant: 'error',
        label: t('persons.import.status.failed'),
        messages: [row.failMessage],
      }
    }
    if (row.imported) {
      return { variant: 'success', label: t('persons.import.status.imported'), messages: [] }
    }
    const status = rowStatus(row)
    if (status === 'error') {
      return { variant: 'error', label: t('persons.import.status.error'), messages: row.errors }
    }
    if (status === 'warning') {
      return {
        variant: 'warning',
        label: t('persons.import.status.warning'),
        messages: row.warnings,
      }
    }
    return { variant: 'success', label: t('persons.import.status.valid'), messages: [] }
  }

  protected readonly counts = computed(() => {
    let valid = 0
    let warnings = 0
    let errors = 0
    for (const row of this.rows()) {
      const status = rowStatus(row)
      if (status === 'error') errors++
      else if (status === 'warning') warnings++
      else valid++
    }
    return { valid, warnings, errors }
  })

  // --- Preview DataTable. civicNo is ALWAYS masked (REQ-UX-09) — the raw value is
  // never bound. The status badge + messages ride the single row-level slot. ---
  protected readonly previewColumns = computed<DataTableColumn<ImportRow>[]>(() => {
    const mapping = this.mapping()
    const rowName = (row: ImportRow) =>
      [
        resolveValue(row.raw, mapping, 'givenName'),
        resolveValue(row.raw, mapping, 'middleName'),
        resolveValue(row.raw, mapping, 'familyName'),
      ]
        .filter((part) => part !== '')
        .join(' ')
    const rowMaskedCivic = (row: ImportRow) => {
      const marking = (resolveValue(row.raw, mapping, 'securityMarking') ||
        'Ingen') as SecurityMarking
      return maskCivicNo(resolveValue(row.raw, mapping, 'civicNo'), marking)
    }
    return [
      {
        key: 'index',
        label: t('persons.import.preview.columns.row'),
        numeric: true,
        width: '4rem',
        accessor: (row) => row.index,
      },
      { key: 'name', label: t('persons.import.preview.columns.name'), accessor: rowName },
      {
        key: 'civicNo',
        label: t('persons.import.preview.columns.civicNo'),
        numeric: true,
        accessor: rowMaskedCivic,
      },
    ]
  })
  protected readonly previewRowKey = (row: ImportRow) => row.id

  // --- Step 5: chunked import. ---
  protected readonly importableRows = computed(() =>
    this.rows().filter((row) => row.errors.length === 0),
  )
  protected readonly failedRows = computed(() => this.rows().filter((row) => row.failed))
  protected readonly createdCount = computed(() => this.rows().filter((row) => row.imported).length)
  // Quirk kept (01 §11.6): blocked while ANY row has errors, although only error-free rows
  // would be sent.
  protected readonly canImport = computed(
    () => this.phase() !== 'importing' && this.rows().length > 0 && this.counts().errors === 0,
  )

  protected normalizeChunkSize() {
    this.chunkSizeRaw.set(String(clampChunkSize(Number(this.chunkSizeRaw()))))
  }

  /** Replace the rows of `group` with copies carrying `patch`. */
  private patchRows(group: ImportRow[], patch: Partial<ImportRow>) {
    const ids = new Set(group.map((row) => row.id))
    this.rows.set(this.rows().map((row) => (ids.has(row.id) ? { ...row, ...patch } : row)))
  }

  /**
   * Send `target` rows in sequential chunks. A chunk's ApiError marks ALL its rows
   * failed with the server message; REMAINING CHUNKS STILL PROCESS. Never logs the
   * payload/civicNo (REQ-UX-09) — code+status only.
   */
  private async runImport(target: ImportRow[]) {
    this.phase.set('importing')
    this.normalizeChunkSize()
    const size = clampChunkSize(Number(this.chunkSizeRaw()))
    const groups = chunk(target, size)
    this.progress.set({ current: 0, total: groups.length })

    for (let i = 0; i < groups.length; i++) {
      this.progress.set({ current: i + 1, total: groups.length })
      const group = groups[i]
      try {
        await persons.create(group.map((row) => buildPerson(row.id, row.raw, this.mapping())))
        this.patchRows(group, { imported: true, failed: false, failMessage: '' })
      } catch (error) {
        const message =
          error instanceof ApiError
            ? (error.body?.message ?? t('errors.generic'))
            : t('errors.generic')
        if (error instanceof ApiError) {
          console.error(`Import chunk failed: code=${error.code ?? 'none'} status=${error.status}`)
        } else {
          console.error('Import chunk failed: non-API error')
        }
        this.patchRows(group, { failed: true, imported: false, failMessage: message })
      }
    }

    this.progress.set(null)
    this.phase.set('done')

    if (this.rows().every((row) => row.imported)) {
      // Everything created (UC-X-07 success). markSaved() so the leave guard does
      // not prompt on the link back to the list.
      useToast().success(t('persons.import.done.allImported'))
      this.leaveGuard.markSaved()
    }
  }

  protected startImport() {
    if (!this.canImport()) return
    void this.runImport(this.importableRows())
  }

  protected resubmitFailed() {
    const failed = this.failedRows()
    if (failed.length === 0) return
    // Clear flags so a successful resubmit removes them; ids are unchanged (same
    // stable UUIDs → idempotent upsert-by-id retry).
    this.patchRows(failed, { failed: false, failMessage: '' })
    void this.runImport(failed)
  }

  protected goToList() {
    void this.router.navigate(['/persons'])
  }
}

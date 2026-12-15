// UC-DUT-01 (list) — replicates the CANONICAL organisation/person/group list screen
// (REQ-UX-22: filters row → DataTable (client-side sort, cursor paging) → load-more).
// Duties add ONE server-side filter (dutyRole, §7.1) on top of the honest
// client-side text filter; the list state lives in useDutiesList.
//
// The screen carries EXACTLY ONE filled button (REQ-UX-18): the create action
// added by UC-DUT-02. It lives in the header when rows exist and moves into the
// empty state when none do — never both at once (the UC-GRP-01/02 pattern).
//
// A `Duty` has no name of its own: `person` and `dutyAt` are named by the two batch
// lookups the composable issues per page (the UC-GRP-06 pattern twice). Those run
// AFTER the rows are applied, so the table's own `loading` skeleton is already gone
// while the names are still in flight — those cells show a quiet placeholder for the
// duration, never the reference's raw id. See personCell for why.
import { Component, computed, inject, type OnInit } from '@angular/core'
import { Router } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppButton,
  DataTable,
  EmptyState,
  EmptyStateAction,
  EmptyStateIcon,
  FormField,
  SelectField,
  TextInput,
} from '@/components/kit'
import * as icons from '@/icons'
import type { DataTableColumn, SortState } from '@/components/kit'
import { ListLoadError } from '@/components/list-load-error'
import type { Duty, DutyRole } from '@/api'
import { useDutiesList } from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'
import { dutyRoleOptions } from '@/utils/enumOptions'

// UC-INF-45: the table's `dutyRole` accessor is fed by `row.dutyRole` off the WIRE, unbounded:
// duty.schema.json declares the field as a plain string with no enum. `enumLabel` covers that.
// (The filter options are the bounded, app-owned list in utils/enumOptions.ts.)
function dutyRoleLabel(value: DutyRole): string {
  return enumLabel({ t, te }, 'duties.dutyRole', value)
}

@Component({
  selector: 'app-duty-list-view',
  imports: [
    AppButton,
    DataTable,
    EmptyState,
    EmptyStateAction,
    EmptyStateIcon,
    FormField,
    SelectField,
    TextInput,
    ListLoadError,
    LucideDynamicIcon,
  ],
  templateUrl: './duty-list-view.html',
  styleUrl: '../list-view.css',
})
export class DutyListView implements OnInit {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // Vue destructured these; the template reads them as `list.x()`.
  protected readonly list = useDutiesList()

  ngOnInit() {
    void this.list.load()
  }

  // The filter select has NO empty-value item (reka-ui forbade an empty item value);
  // "Alla roller" is the placeholder and the "Rensa filter" button restores the
  // unfiltered list.
  protected readonly dutyRoleOptions = computed(dutyRoleOptions)

  /**
   * The person cell. Four distinct states, because three would otherwise collapse into
   * "a UUID": no person → '—'; lookup still running → a quiet text placeholder (layout
   * stability: a short word occupies the same line box as a name), NEVER the id;
   * resolved / embedded name → the name; asked about but omitted → the `unresolved`
   * marker. The `!row.person` guard stays: a read is not schema-validated.
   */
  private personCell(row: Duty): string {
    if (!row.person) return '—'
    if (this.list.isPersonNamePending(row.person)) return t('duties.resolving')
    const label = this.list.personLabel(row.person)
    return this.list.isPersonMissing(row.person) ? t('duties.unresolved', { value: label }) : label
  }

  /** The dutyAt cell. `dutyAt` is required, so there is no "no organisation" case. */
  private organisationCell(row: Duty): string {
    if (this.list.isOrganisationNamePending(row.dutyAt)) return t('duties.resolving')
    const label = this.list.organisationLabel(row.dutyAt)
    return this.list.isOrganisationMissing(row.dutyAt)
      ? t('duties.unresolved', { value: label })
      : label
  }

  // person, dutyAt and meta.modified are sortable, both directions, CLIENT-SIDE over the
  // loaded rows (UC-INF-09 / D1); the two reference columns sort by their RESOLVED LABEL
  // (useDutiesList owns that mapping). dutyRole is NOT sortable: it has its own server-side
  // filter (§7.1). meta.modified is numeric for tabular-figure alignment (REQ-UX-16).
  protected readonly columns = computed<DataTableColumn<Duty>[]>(() => [
    {
      key: 'person',
      label: t('duties.columns.person'),
      sortable: true,
      accessor: (row) => this.personCell(row),
    },
    {
      key: 'dutyAt',
      label: t('duties.columns.dutyAt'),
      sortable: true,
      accessor: (row) => this.organisationCell(row),
    },
    {
      key: 'dutyRole',
      label: t('duties.columns.dutyRole'),
      accessor: (row) => dutyRoleLabel(row.dutyRole),
    },
    {
      key: 'meta.modified',
      label: t('duties.columns.modified'),
      numeric: true,
      sortable: true,
      accessor: (row) => formatDateTime(row.meta?.modified),
    },
  ])

  protected readonly rowKey = (row: Duty) => row.id

  // No duties exist at all (distinct from a filter hiding rows): the empty state then
  // carries the single primary create action (UC-DUT-02). `!failed` is the UC-INF-29 fix:
  // a FAILED load left `totalLoaded === 0` and must not claim that no duties exist.
  protected readonly isEmpty = computed(
    () =>
      !this.list.loading() &&
      !this.list.failed() &&
      this.list.totalLoaded() === 0 &&
      !this.list.hasActiveFilter(),
  )

  protected onSort(next: SortState) {
    this.list.setSort(next)
  }

  /**
   * Where a row goes, read TWICE: DataTable renders it as a real link in the first cell
   * (UC-INF-46) and the whole-row mouse click below reuses it. One definition, so the
   * link and the click can never disagree.
   */
  protected readonly rowTo = (row: Duty) => ['/duties', row.id]

  protected onRowClick(row: Duty) {
    void this.router.navigate(this.rowTo(row))
  }

  protected goToCreate() {
    void this.router.navigate(['/duties/new'])
  }
}

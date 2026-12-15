// UC-ORG-01 (list) — the CANONICAL entity-list screen. Persons, groups, duties
// and activities replicate this layout (REQ-UX-22: structural identity), so keep
// it clean: filters row → DataTable (client-side sort, cursor paging) → load-more.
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
  TextInput,
} from '@/components/kit'
import * as icons from '@/icons'
import type { DataTableColumn, SortState } from '@/components/kit'
import { ListLoadError } from '@/components/list-load-error'
import type { Organisation } from '@/api'
import { useOrganisationsList } from '@/composables'
import { formatDateTime } from '@/utils/format'
import { t } from '@/i18n'

@Component({
  selector: 'app-organisation-list-view',
  imports: [
    AppButton,
    DataTable,
    EmptyState,
    EmptyStateAction,
    EmptyStateIcon,
    FormField,
    TextInput,
    ListLoadError,
    LucideDynamicIcon,
  ],
  templateUrl: './organisation-list-view.html',
  styleUrl: '../list-view.css',
})
export class OrganisationListView implements OnInit {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // Vue destructured these; the template reads them as `list.x()`.
  protected readonly list = useOrganisationsList()

  ngOnInit() {
    void this.list.load()
  }

  // The two text-bearing columns are sortable, both directions, CLIENT-SIDE over the
  // loaded rows (UC-INF-09 / D1 — the composable owns the comparator and the value
  // each column sorts by). `schoolUnitCode` stays unsorted: it is a code, not a name,
  // and no use case asks to order by it. `meta.modified` renders as `YYYY-MM-DD HH:mm` and
  // is flagged numeric for tabular-figure alignment (REQ-UX-16).
  protected readonly columns = computed<DataTableColumn<Organisation>[]>(() => [
    { key: 'displayName', label: t('organisations.columns.displayName'), sortable: true },
    { key: 'schoolUnitCode', label: t('organisations.columns.schoolUnitCode') },
    {
      key: 'meta.modified',
      label: t('organisations.columns.modified'),
      numeric: true,
      sortable: true,
      accessor: (row) => formatDateTime(row.meta?.modified),
    },
  ])

  protected readonly rowKey = (row: Organisation) => row.id

  // No organisations exist at all (distinct from a filter hiding rows): the
  // dependency-order empty state carries the single primary create action
  // (REQ-UX-22 / UC-X-01), so the header button is hidden to keep exactly one
  // primary button on screen (REQ-UX-18). A filter-induced empty result keeps the
  // filters + table visible (the DataTable shows its own empty message) so the
  // user can clear the filter.
  //
  // `!failed` is the UC-INF-29 fix: a FAILED load leaves `totalLoaded === 0`, and a load
  // that failed supports no claim either way.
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
  protected readonly rowTo = (row: Organisation) => ['/organisations', row.id]

  protected onRowClick(row: Organisation) {
    void this.router.navigate(this.rowTo(row))
  }

  protected goToCreate() {
    void this.router.navigate(['/organisations/new'])
  }
}

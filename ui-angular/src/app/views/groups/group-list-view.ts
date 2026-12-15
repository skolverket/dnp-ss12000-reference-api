// UC-GRP-01 (list) — replicates the CANONICAL organisation/person list screen
// (REQ-UX-22: filters row → DataTable (client-side sort, cursor paging) →
// load-more).
// Groups add ONE server-side filter (groupType, §7.1) on top of the honest
// client-side text filter; the list state lives in useGroupsList.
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
import type { Group, GroupType } from '@/api'
import { useGroupsList } from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'
import { groupTypeOptions } from '@/utils/enumOptions'

// UC-INF-45: the table's `groupType` accessor is fed by `row.groupType` off the WIRE, and
// `enumLabel` covers that. Defence in depth: group.schema.json gives `groupType` an `enum`,
// but a validated WRITE says nothing about a READ. (The filter options are the bounded,
// app-owned list in utils/enumOptions.ts, which the i18nEnumCoverage spec keeps LOUD.)
function groupTypeLabel(value: GroupType): string {
  return enumLabel({ t, te }, 'groups.groupType', value)
}

@Component({
  selector: 'app-group-list-view',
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
  templateUrl: './group-list-view.html',
  styleUrl: '../list-view.css',
})
export class GroupListView implements OnInit {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // Vue destructured these; the template reads them as `list.x()`.
  protected readonly list = useGroupsList()

  ngOnInit() {
    void this.list.load()
  }

  // The filter select has NO empty-value item (reka-ui forbade an empty item value);
  // "Alla grupptyper" is the placeholder and "Rensa filter" restores the unfiltered list.
  protected readonly groupTypeOptions = computed(groupTypeOptions)

  // `displayName` and `meta.modified` are sortable, both directions, CLIENT-SIDE over the
  // loaded rows (UC-INF-09 / D1). groupType has its own server-side filter and the members
  // count is a number (the shared comparator is text-only), so neither is offered as a sort.
  // members count and meta.modified are numeric for tabular-figure alignment (REQ-UX-16).
  protected readonly columns = computed<DataTableColumn<Group>[]>(() => [
    { key: 'displayName', label: t('groups.columns.displayName'), sortable: true },
    {
      key: 'groupType',
      label: t('groups.columns.groupType'),
      accessor: (row) => groupTypeLabel(row.groupType),
    },
    {
      key: 'members',
      label: t('groups.columns.members'),
      numeric: true,
      accessor: (row) => row.groupMemberships?.length ?? 0,
    },
    {
      key: 'meta.modified',
      label: t('groups.columns.modified'),
      numeric: true,
      sortable: true,
      accessor: (row) => formatDateTime(row.meta?.modified),
    },
  ])

  protected readonly rowKey = (row: Group) => row.id

  // No groups exist at all (distinct from a filter hiding rows): the empty state then
  // carries the single primary create action (UC-GRP-02). `!failed` is the UC-INF-29 fix:
  // a FAILED load leaves `totalLoaded === 0`, which supports no claim either way.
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
  protected readonly rowTo = (row: Group) => ['/groups', row.id]

  protected onRowClick(row: Group) {
    void this.router.navigate(this.rowTo(row))
  }

  protected goToCreate() {
    void this.router.navigate(['/groups/new'])
  }
}

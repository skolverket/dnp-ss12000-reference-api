// UC-ACT-01 (list) — replicates the CANONICAL organisation/person/group/duty list
// screen (REQ-UX-22: filters row → DataTable (client-side sort, cursor paging) →
// load-more). Activities add ONE server-side filter (organisation, §7.1) on top of
// the honest client-side text filter; the list state lives in useActivitiesList.
//
// REQ-UX-18 — exactly one filled button per screen: "Ny aktivitet", in the header while
// there are rows, and in the empty state instead (never both).
//
// WHAT THIS LIST RESOLVES, AND WHAT IT DELIBERATELY DOES NOT: an `Activity` HAS its own
// `displayName`, so a row's identity costs nothing. The only reference resolved per page is
// `organisation` — ONE batch lookup whatever N is. `groups` and `teachers` are shown as
// COUNTS: naming a teacher is TWO SEQUENTIAL round trips (a teacher is a DUTY), which the
// detail page pays once for one activity. See useActivityReferences.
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
import { ReferencePicker } from '@/components/reference-picker'
import { organisationSource } from '@/components/pickerSources'
import type { Activity } from '@/api'
import { useActivitiesList } from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

@Component({
  selector: 'app-activity-list-view',
  imports: [
    AppButton,
    DataTable,
    EmptyState,
    EmptyStateAction,
    EmptyStateIcon,
    FormField,
    TextInput,
    ListLoadError,
    ReferencePicker,
    LucideDynamicIcon,
  ],
  templateUrl: './activity-list-view.html',
  styleUrl: '../list-view.css',
})
export class ActivityListView implements OnInit {
  protected readonly icons = icons
  private readonly router = inject(Router)
  protected readonly t = t

  // Vue destructured these; the template reads them as `list.x()`.
  protected readonly list = useActivitiesList()

  ngOnInit() {
    void this.list.load()
  }

  // Built ONCE, never inline in the template: a new source object per render would
  // re-trigger the picker's fetches (ReferencePicker's documented usage rule).
  protected readonly organisationPickerSource = organisationSource()

  /**
   * The organisation cell: three states that would otherwise collapse into "a UUID" —
   * lookup in flight → a quiet placeholder (never the id; a short word keeps the row's
   * line box stable), resolved / embedded name → the name, asked about but omitted → the
   * explicit `unresolved` marker.
   */
  private organisationCell(row: Activity): string {
    if (this.list.isOrganisationNamePending(row.organisation)) return t('activities.resolving')
    const label = this.list.organisationLabel(row.organisation)
    return this.list.isOrganisationMissing(row.organisation)
      ? t('activities.unresolved', { value: label })
      : label
  }

  /**
   * `activityType` is OPTIONAL (§5); via `enumLabel` because the value came off the WIRE
   * (UC-INF-45): the em dash means "no type reported", and an unlisted type reads as itself.
   */
  private activityTypeCell(row: Activity): string {
    return row.activityType
      ? enumLabel({ t, te }, 'activities.activityType', row.activityType)
      : '—'
  }

  // The four text-bearing columns sort CLIENT-SIDE over the loaded rows (UC-INF-09 / D1);
  // the composable owns what each sorts by (organisation by its RESOLVED label, activityType
  // by its localised label). The two COUNT columns are numeric and not sortable: the shared
  // comparator is text-only. 0 is legitimate in both (`groups: []` validates, D26).
  protected readonly columns = computed<DataTableColumn<Activity>[]>(() => [
    {
      key: 'displayName',
      label: t('activities.columns.displayName'),
      sortable: true,
      accessor: (row) => row.displayName,
    },
    {
      key: 'activityType',
      label: t('activities.columns.activityType'),
      sortable: true,
      accessor: (row) => this.activityTypeCell(row),
    },
    {
      key: 'schoolUnit',
      label: t('activities.columns.organisation'),
      sortable: true,
      accessor: (row) => this.organisationCell(row),
    },
    {
      key: 'groups',
      label: t('activities.columns.groups'),
      numeric: true,
      accessor: (row) => row.groups.length,
    },
    {
      key: 'teachers',
      label: t('activities.columns.teachers'),
      numeric: true,
      accessor: (row) => (row.teachers ?? []).length,
    },
    {
      key: 'meta.modified',
      label: t('activities.columns.modified'),
      numeric: true,
      sortable: true,
      accessor: (row) => formatDateTime(row.meta?.modified),
    },
  ])

  protected readonly rowKey = (row: Activity) => row.id

  // No activities exist at all (distinct from a filter hiding rows): the empty state then
  // carries the single primary create action (UC-ACT-02). `!failed` is the UC-INF-29 fix.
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

  /** Where a row goes, read TWICE: the first cell's link and the whole-row click (UC-INF-46). */
  protected readonly rowTo = (row: Activity) => ['/activities', row.id]

  protected onRowClick(row: Activity) {
    void this.router.navigate(this.rowTo(row))
  }

  protected goToCreate() {
    void this.router.navigate(['/activities/new'])
  }
}

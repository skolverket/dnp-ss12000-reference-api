// UC-MON-02 — synchronization statistics. Follows the canonical list screen
// (REQ-UX-22: DataTable with client-side sort + cursor paging → load-more); the list
// state and the chart aggregation live in useStatisticsList.
//
// Like UC-MON-01 this screen has ZERO filled buttons (REQ-UX-18): statistics are read-only.
//
// TWO representations of the same data: the TABLE is one row per reported entry; the CHART
// totals the counts per resourceType across the loaded entries. The chart is HTML + CSS, and
// that IS its accessibility treatment: every label and number is real text, and only the
// bar geometry (track + fill) is `aria-hidden`. No `role="img"`, no charting dependency.
import { Component, computed, type OnInit } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { AppButton, DataTable, EmptyState, EmptyStateIcon } from '@/components/kit'
import type { DataTableColumn, SortState } from '@/components/kit'
import { ListLoadError } from '@/components/list-load-error'
import type { StatisticsEntry } from '@/api'
import {
  useStatisticsList,
  STATISTICS_COUNT_KEYS,
  type StatisticsCountKey,
  type StatisticsRow,
} from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

/** The blank cell treatment, shared with the log list and the five entity lists. */
const BLANK = '—'

@Component({
  selector: 'app-statistics-list-view',
  imports: [AppButton, DataTable, EmptyState, EmptyStateIcon, ListLoadError, LucideDynamicIcon],
  templateUrl: './statistics-list-view.html',
  styleUrls: ['../list-view.css', './statistics-list-view.css'],
})
export class StatisticsListView implements OnInit {
  protected readonly icons = icons
  protected readonly t = t

  protected readonly list = useStatisticsList()

  ngOnInit() {
    void this.list.load()
  }

  /** `formatDateTime` returns '' for a missing or unparseable timestamp — the same rows `untimedCount` counts. */
  private timeCell(entry: StatisticsEntry): string {
    return formatDateTime(entry.timeOfOccurance) || BLANK
  }

  /**
   * The five columns of the spec. The three counts are `numeric` AND `sortable` (by
   * magnitude, see useStatisticsList's sortValue). `resourceType` goes through `enumLabel`
   * (UC-INF-45) so the cell, the sort and the chart label are one string.
   */
  protected readonly columns = computed<DataTableColumn<StatisticsRow>[]>(() => [
    {
      key: 'resourceType',
      label: t('statistics.columns.resourceType'),
      sortable: true,
      width: '24%',
      accessor: (row) => enumLabel({ t, te }, 'enums.resourceType', row.entry.resourceType),
    },
    ...STATISTICS_COUNT_KEYS.map((key) => ({
      key,
      label: t(`statistics.columns.${key}`),
      sortable: true,
      numeric: true,
      width: '16%',
      accessor: (row: StatisticsRow) => row.entry[key],
    })),
    {
      key: 'timeOfOccurance',
      label: t('statistics.columns.timeOfOccurance'),
      sortable: true,
      numeric: true,
      width: '28%',
      accessor: (row) => this.timeCell(row.entry),
    },
  ])

  /** Keyed on the row's LOAD ORDER (useStatisticsList's `keyedRows`): no id on the wire. */
  protected readonly rowKey = (row: StatisticsRow) => row.key

  /** No statistics at all (there is no filter). `!failed` is the UC-INF-29 fix. */
  protected readonly isEmpty = computed(
    () => !this.list.loading() && !this.list.failed() && this.list.totalLoaded() === 0,
  )

  /** The chart needs loaded rows; while the first page is in flight the table's skeleton speaks. */
  protected readonly showChart = computed(
    () => !this.list.loading() && this.list.chartGroups().length > 0,
  )

  /** `chart-bar-<count key, kebab-cased>` — the same vocabulary as DataTable's `cell-new-count`. */
  protected barTestid(key: StatisticsCountKey): string {
    return `chart-bar-${key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
  }

  /** Bar length against the largest single bar; an all-zero result must not divide 0/0. */
  protected barWidth(value: number): string {
    if (this.list.chartMax() <= 0) return '0%'
    return `${(value / this.list.chartMax()) * 100}%`
  }

  /** What the totals cover in TIME: only rows with a readable `timeOfOccurance` span it. */
  protected readonly chartWindow = computed(() => {
    const span = this.list.timeSpan()
    return span
      ? t('statistics.chart.window', {
          from: formatDateTime(span.from),
          to: formatDateTime(span.to),
        })
      : t('statistics.chart.windowUnknown')
  })

  protected onSort(next: SortState) {
    this.list.setSort(next)
  }
}

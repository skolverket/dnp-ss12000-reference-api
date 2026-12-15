// UC-MON-01 (list) — provisioning logs. Follows the canonical list screen
// (REQ-UX-22: filters row → DataTable (client-side sort, cursor paging) → load-more);
// the list state lives in useLogList.
//
// ONE deliberate departure from the five entity lists: ZERO filled buttons (REQ-UX-18).
// A log is read-only — nothing to create, nothing to save — so the empty state carries no
// action either.
import { Component, computed, type OnInit } from '@angular/core'
import { RouterLink } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import {
  AppBadge,
  AppButton,
  DataTable,
  DataTableCell,
  EmptyState,
  EmptyStateIcon,
  FormField,
  SelectField,
} from '@/components/kit'
import * as icons from '@/icons'
import type { DataTableColumn, SelectOption, SortState } from '@/components/kit'
import { ListLoadError } from '@/components/list-load-error'
import type { LogEntry, SeverityLevel } from '@/api'
import { useLogList, type LogRow } from '@/composables'
import { formatDateTime } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { resourceLink } from '@/utils/resourceLink'
import { t, te } from '@/i18n'

/** The blank cell treatment, shared with the five entity lists. */
const BLANK = '—'

// SeverityLevelEnum VALUES stay the exact contract literals (REQ-UX-13); only the
// labels are localised. Order is escalating, so the filter reads Info → Fel.
const SEVERITY_LEVELS: SeverityLevel[] = ['Info', 'Warning', 'Error']

// REQ-UX-17: each level maps to a SEMANTIC token, and AppBadge pairs that token with
// an icon and the text label — the colour is never the only carrier.
const SEVERITY_VARIANT: Record<SeverityLevel, 'info' | 'warning' | 'error'> = {
  Info: 'info',
  Warning: 'warning',
  Error: 'error',
}

/** A visible row (record + render key, see useLogList) plus its resolved deep link. */
type LogTableRow = LogRow & { link: readonly string[] | null }

@Component({
  selector: 'app-log-list-view',
  imports: [
    AppBadge,
    AppButton,
    DataTable,
    DataTableCell,
    EmptyState,
    EmptyStateIcon,
    FormField,
    SelectField,
    ListLoadError,
    LucideDynamicIcon,
    RouterLink,
  ],
  templateUrl: './log-list-view.html',
  styleUrls: ['../list-view.css', './log-list-view.css'],
})
export class LogListView implements OnInit {
  protected readonly icons = icons
  protected readonly t = t
  protected readonly BLANK = BLANK
  protected readonly SEVERITY_VARIANT = SEVERITY_VARIANT

  protected readonly list = useLogList()

  ngOnInit() {
    void this.list.load()
  }

  // UC-INF-45: through `enumLabel`, so an unlisted wire level renders as its raw value
  // rather than a dotted key path (defence in depth: the schema has an enum).
  protected severityLabel(level: SeverityLevel): string {
    return enumLabel({ t, te }, 'enums.severityLevel', level)
  }

  protected readonly severityOptions = computed<SelectOption[]>(() =>
    SEVERITY_LEVELS.map((value) => ({ value, label: this.severityLabel(value) })),
  )

  /**
   * The rows the table renders, each carrying its already-resolved link (utils/resourceLink:
   * null renders as text), so `resourceLink` runs once per row.
   */
  protected readonly tableRows = computed<LogTableRow[]>(() =>
    this.list.visibleRows().map((row) => ({ ...row, link: resourceLink(row.entry) })),
  )

  /** Keyed on the row's LOAD ORDER (useLogList's `keyedRows`): a LogEntry has no id. */
  protected readonly rowKey = (row: LogTableRow) => row.key

  /** "Error rows are visually distinct": DataTable owns the `<tr>`, so via its row-class hook. */
  protected readonly rowClass = (row: LogTableRow) =>
    row.entry.severityLevel === 'Error' ? 'log-list__row--error' : undefined

  /** `formatDateTime` returns '' for a missing or unparseable timestamp; both get the em dash. */
  private timeCell(entry: LogEntry): string {
    return formatDateTime(entry.timeOfOccurance) || BLANK
  }

  // UC-INF-45 — via `enumLabel` so the CELL shows the same string the sort orders by
  // (useLogList's sortValue). The em dash stays the treatment for an ABSENT value.
  private resourceTypeCell(entry: LogEntry): string {
    return entry.resourceType
      ? enumLabel({ t, te }, 'enums.resourceType', entry.resourceType)
      : BLANK
  }

  /**
   * The five columns of the spec. `resourceId` is the one that is not sortable;
   * `severityLevel` sorts by escalation but is not `numeric` (its cell holds a badge).
   * The three slotted columns define no accessor. The `timeOfOccurance` key keeps the
   * contract's misspelling.
   */
  protected readonly columns = computed<DataTableColumn<LogTableRow>[]>(() => [
    {
      key: 'severityLevel',
      label: t('logs.columns.severityLevel'),
      sortable: true,
      width: '12%',
    },
    {
      key: 'message',
      label: t('logs.columns.message'),
      sortable: true,
      width: '40%',
    },
    {
      key: 'resourceType',
      label: t('logs.columns.resourceType'),
      sortable: true,
      width: '14%',
      accessor: (row) => this.resourceTypeCell(row.entry),
    },
    {
      key: 'resourceId',
      label: t('logs.columns.resourceId'),
      width: '18%',
    },
    {
      key: 'timeOfOccurance',
      label: t('logs.columns.timeOfOccurance'),
      sortable: true,
      numeric: true,
      width: '16%',
      accessor: (row) => this.timeCell(row.entry),
    },
  ])

  /**
   * No logs at all, as opposed to a filter hiding every loaded row. `!failed` is the
   * UC-INF-29 fix: a failed load must not read as "provisioning is healthy".
   */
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
}

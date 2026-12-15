// UC-MON-04 / REQ-REL-03 — the "Related logs" panel, MANDATORY on all five entity detail
// views (see related-logs-panel.ts for the full argument). `/log` accepts only `limit` and
// `pageToken`, so the match runs HERE over EXACTLY ONE page (`limit=50`, no `pageToken`
// ever) — newest-first, so "the 50 most recent events". The bound is disclosed: the scope
// notice and the empty state both change wording when the page carried a token, and the
// "view all in Monitoring" link is rendered in every state. Zero buttons (REQ-UX-18).
import { Component, computed, effect, input, signal, untracked } from '@angular/core'
import { RouterLink } from '@angular/router'
import { AppBadge, AppSkeleton } from '@/components/kit'
import { log } from '@/api'
import type { EndPoint, LogEntry, SeverityLevel } from '@/api'
import { t, te } from '@/i18n'
import { formatDateTime } from '@/utils/format'
import { keyByLoadOrder, type KeyedRow } from '@/utils/rowKey'
import { enumLabel } from '@/utils/enumLabel'

/** The blank cell treatment, shared with the log list and the five detail views. */
const BLANK = '—'

/** The scan bound AND the number in the scope notice; deliberately not ENTITY_LIST_PAGE_SIZE. */
const RELATED_LOG_SCAN_LIMIT = 50

/**
 * REQ-UX-17: each level maps to a semantic token. The index type admits a miss because
 * Angular's input default does not apply to an explicit `undefined` (Vue's `withDefaults`
 * did), so the caller must supply AppBadge's `neutral` itself — see `badgeVariant`.
 */
const SEVERITY_VARIANT: Record<string, 'info' | 'warning' | 'error' | undefined> = {
  Info: 'info',
  Warning: 'warning',
  Error: 'error',
} satisfies Record<SeverityLevel, 'info' | 'warning' | 'error'>

/**
 * REQ-REL-03 "Error first". `satisfies` forces a rank for every SeverityLevel; the wider
 * declared type keeps a wire-supplied unknown level visible to the type checker. Do not
 * align with useLogList's SEVERITY_RANK (that one feeds a user-toggleable sort).
 */
const SEVERITY_RANK: Record<string, number | undefined> = {
  Error: 0,
  Warning: 1,
  Info: 2,
} satisfies Record<SeverityLevel, number>

/** An unlisted level sorts LAST, after Info — never above Error. Must stay the largest rank. */
const UNKNOWN_SEVERITY_RANK = 3

/** A total order: every unlisted level shares one rank, so the stable sort keeps them in order. */
function severityRank(level: SeverityLevel): number {
  return SEVERITY_RANK[level] ?? UNKNOWN_SEVERITY_RANK
}

@Component({
  selector: 'app-related-logs-panel',
  imports: [AppBadge, AppSkeleton, RouterLink],
  templateUrl: './related-logs-panel.html',
  styleUrls: ['./related-panel.css', './related-logs-panel.css'],
})
export class RelatedLogsPanel {
  /** The viewing entity's type — app-supplied, so it stays the closed EndPoint union. */
  readonly resourceType = input.required<EndPoint>()
  /** The viewing entity's id. */
  readonly resourceId = input.required<string>()

  protected readonly t = t

  /** The scanned page, exactly as `/log` returned it. Never appended to. */
  private readonly entries = signal<LogEntry[]>([])
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  /** The response carried a `pageToken`: older entries exist that the scan skipped. */
  protected readonly truncated = signal(false)

  constructor() {
    // onMounted + watch(resourceId); `resourceType` is fixed per view.
    effect(() => {
      this.resourceId()
      untracked(() => void this.load())
    })
  }

  /**
   * Scan one page of `/log` with `limit` only. Deliberately NO stale-response guard: the
   * request carries no resource identity, and `rows` filters against the CURRENT inputs.
   */
  private async load() {
    this.loading.set(true)
    this.failed.set(false)
    this.entries.set([])
    this.truncated.set(false)
    try {
      const page = await log.list({ limit: RELATED_LOG_SCAN_LIMIT })
      this.entries.set(page.data)
      this.truncated.set(page.pageToken !== null)
    } catch {
      // No toast: the panel is secondary, the quiet inline notice says what is missing.
      this.failed.set(true)
    } finally {
      this.loading.set(false)
    }
  }

  /** Keyed BEFORE the filter and sort: a LogEntry has no id (utils/rowKey.ts). */
  private readonly keyedRows = computed<KeyedRow<LogEntry>[]>(() => keyByLoadOrder(this.entries()))

  /** Both halves must match; stable sort keeps newest-first within a level. */
  protected readonly rows = computed<KeyedRow<LogEntry>[]>(() => {
    const resourceId = this.resourceId()
    const resourceType = this.resourceType()
    return [...this.keyedRows()]
      .filter(
        (row) => row.entry.resourceId === resourceId && row.entry.resourceType === resourceType,
      )
      .sort((a, b) => severityRank(a.entry.severityLevel) - severityRank(b.entry.severityLevel))
  })

  /** How many entries the scan actually EXAMINED, not the bound asked for. */
  protected readonly scanned = computed(() => this.entries().length)

  /** A bounded scan can only make a claim about the window it looked in. */
  protected readonly emptyMessage = computed(() =>
    this.truncated()
      ? t('logs.related.emptyBounded', { count: this.scanned() })
      : t('logs.related.empty'),
  )

  protected badgeVariant(level: SeverityLevel) {
    return SEVERITY_VARIANT[level] ?? 'neutral'
  }

  // UC-INF-45: an unvalidated wire value renders raw, never as a key path.
  protected severityLabel(level: SeverityLevel): string {
    return enumLabel({ t, te }, 'enums.severityLevel', level)
  }

  /** `timeOfOccurance` (the contract's spelling) is optional; '' becomes the em dash. */
  protected timeText(entry: LogEntry): string {
    return formatDateTime(entry.timeOfOccurance) || BLANK
  }
}

// UC-DUT-05 + UC-ORG-05 + UC-PER-09 / REQ-REL-01 — the ONE relation panel behind every
// detail screen's related-records sections (see related-entities-panel.ts for the full
// argument). It owns the BEHAVIOUR (fetch lifecycle, the bound, the stale-response guard,
// the four render states, zero buttons — REQ-UX-18); the call site owns the wire
// (`fetchRelated`), what a row says (`label`/`meta`/`to`) and what the panel is about
// (`title`/`emptyMessage`).
import { Component, computed, effect, input, output, signal, untracked } from '@angular/core'
import { RouterLink } from '@angular/router'
import { AppSkeleton } from '@/components/kit'
import type { RelatedPage, RelatedScan } from '@/composables'
import { t } from '@/i18n'

/**
 * The volume bound: ONE page of this many rows, and no second request (no "show more":
 * that would be a button, and a token-bearing follow-up must send only `{pageToken}`).
 * Deliberately not ENTITY_LIST_PAGE_SIZE.
 */
const RELATED_PANEL_LIMIT = 25

@Component({
  selector: 'app-related-entities-panel',
  imports: [AppSkeleton, RouterLink],
  templateUrl: './related-entities-panel.html',
  styleUrls: ['./related-panel.css', './related-entities-panel.css'],
})
export class RelatedEntitiesPanel<T extends { id: string }> {
  /** Section heading — names the relation. Bind as `[title]`. */
  readonly title = input.required<string>()
  /** Shown when the filtered call returns nothing. */
  readonly emptyMessage = input.required<string>()
  /** The viewed record's id — used ONLY as the re-fetch trigger. */
  readonly recordId = input.required<string>()
  /** The ONE bounded call. Receives the bound; must send nothing but its own filter + `limit`. */
  readonly fetchRelated = input.required<(limit: number) => Promise<RelatedPage<T>>>()
  readonly label = input.required<(item: T) => string>()
  /** Router commands for the row's deep link, e.g. `['/activities', id]`. */
  readonly to = input.required<(item: T) => readonly (string | number)[]>()
  /** Optional quiet qualifier beside the label. '' renders nothing. */
  readonly meta = input<(item: T) => string>()
  /** A CLIENT-SCANNED panel's two honest wordings (UC-PER-09); absent when server-filtered. */
  readonly scanWording = input<{
    scope: (examined: number) => string
    empty: (examined: number) => string
  }>()
  /**
   * The entity ONE row represents (`group`, `duty`, …): derives `<e>-panel`, `<e>-row-<id>`
   * and `open-<e>`. Opt-in; must be unique among the panels on one page.
   */
  readonly testidEntity = input<string>()
  /** Once per successful fetch, with the rows as applied. */
  readonly loaded = output<T[]>()

  protected readonly t = t

  private readonly items = signal<T[]>([])
  protected readonly loading = signal(false)
  protected readonly failed = signal(false)
  /** More related records exist than we show. */
  protected readonly truncated = signal(false)
  /** What the last fetch SCANNED, when it was a client-side scan, else null. */
  private readonly scan = signal<RelatedScan | null>(null)

  /** Monotonic request guard (REQ-UX-05): the request carries the record's identity. */
  private latestRequest = 0

  constructor() {
    // onMounted + watch(recordId): one load on first render, one per id change.
    effect(() => {
      this.recordId()
      untracked(() => void this.load())
    })
  }

  private async load() {
    const requestId = ++this.latestRequest
    this.loading.set(true)
    this.failed.set(false)
    this.items.set([])
    this.truncated.set(false)
    this.scan.set(null)
    try {
      const page = await this.fetchRelated()(RELATED_PANEL_LIMIT)
      // A superseded response is discarded silently: no rows, no `loaded`, no error.
      if (requestId !== this.latestRequest) return
      this.items.set(page.data)
      this.scan.set(page.scan ?? null)
      this.truncated.set(page.scan ? page.scan.bounded : page.pageToken !== null)
      this.loaded.emit(page.data)
    } catch {
      if (requestId !== this.latestRequest) return
      // No toast: the panel is secondary, the quiet inline notice says what is missing.
      this.failed.set(true)
    } finally {
      if (requestId === this.latestRequest) this.loading.set(false)
    }
  }

  protected readonly rows = computed(() => {
    const label = this.label()
    const meta = this.meta()
    const to = this.to()
    return this.items().map((item) => ({
      key: item.id,
      label: label(item),
      meta: meta ? meta(item) : '',
      to: to(item),
    }))
  })

  /** Server-filtered: rows RENDERED. Scanned: records EXAMINED, in the call site's words. */
  protected readonly scopeNotice = computed(() => {
    const scan = this.scan()
    const wording = this.scanWording()
    return scan && wording
      ? wording.scope(scan.examined)
      : t('relations.scope', { count: this.items().length })
  })

  /** A bounded scan returning nothing supports no claim about the record. */
  protected readonly emptyText = computed(() => {
    const scan = this.scan()
    const wording = this.scanWording()
    return this.truncated() && scan && wording ? wording.empty(scan.examined) : this.emptyMessage()
  })

  /** The opt-in gate for every `data-testid` here (DataTable's helper, same name). */
  protected testid(id: string): string | null {
    return this.testidEntity() ? id : null
  }
}

// The one table style (REQ-UX-12/16/18): hairline rules, generous row height,
// tabular figures + right alignment for numeric columns, ellipsis truncation
// with title-on-hover, at most one row-level action slot. Sortable headers still
// only EMIT `sortChange` — the table never reorders its own `rows` input. The gateway
// does not implement `sortkey`, so the list composables sort the loaded rows client-side
// and pass them in already ordered (UC-INF-09 / decision D1, an authorised deviation from
// REQ-API-05). The kit stays dumb; do not add sorting here.
//
// A cell renders as plain text unless the caller supplies a per-column
// `<ng-template app-cell="<key>">` (UC-INF-13, Vue's `#cell-<key>` slot).
//
// Row selection is opt-in the same way (UC-BULK-02) — see `selectedKeys` below.
import { NgTemplateOutlet } from '@angular/common'
import {
  Component,
  Directive,
  TemplateRef,
  booleanAttribute,
  computed,
  contentChild,
  contentChildren,
  inject,
  input,
  output,
} from '@angular/core'
import { RouterLink } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { t } from '@/i18n'
import { AppCheckbox } from './app-checkbox'
import { AppSkeleton } from './app-skeleton'
import { EmptyState } from './empty-state'
import type { CheckboxState, DataTableColumn, SortState } from './types'

/** Context of a cell template: `<ng-template app-cell="message" let-row let-value="value">`. */
export interface DataTableCellContext<Row> {
  $implicit: Row
  row: Row
  column: DataTableColumn<Row>
  /**
   * What the column's accessor produced (or `row[key]`), so the caller can reuse it. It is
   * `unknown` because a slotted column is exactly the case where the accessor need not
   * return a string.
   */
  value: unknown
}

/**
 * Vue's per-column `#cell-<key>` slot. Per COLUMN rather than one catch-all: a single
 * template would force every caller into one `@switch` over column keys, when the common
 * case is styling one or two columns out of five. A column WITHOUT one keeps the
 * plain-text rendering byte for byte.
 *
 * `[table]="table"` (a `#table` reference to the `<table app-data-table>`) is optional and
 * exists only to type `let-row` as the table's Row — the same hook as CDK's `cdkCellDefTable`.
 * Without it the row is `unknown`.
 */
@Directive({ selector: 'ng-template[app-cell]' })
export class DataTableCell<Row = unknown> {
  readonly key = input.required<string>({ alias: 'app-cell' })
  readonly table = input<DataTable<Row>>()
  readonly template = inject<TemplateRef<DataTableCellContext<Row>>>(TemplateRef)

  static ngTemplateContextGuard<R>(
    _directive: DataTableCell<R>,
    _context: unknown,
  ): _context is DataTableCellContext<R> {
    return true
  }
}

/** Context of the row actions template: `<ng-template app-row-actions let-row>`. */
export interface DataTableRowActionsContext<Row> {
  $implicit: Row
  row: Row
}

/** Vue's row-level `#actions` slot. `[table]="table"`: typing hook only, as on DataTableCell. */
@Directive({ selector: 'ng-template[app-row-actions]' })
export class DataTableRowActions<Row = unknown> {
  readonly table = input<DataTable<Row>>()
  readonly template = inject<TemplateRef<DataTableRowActionsContext<Row>>>(TemplateRef)

  static ngTemplateContextGuard<R>(
    _directive: DataTableRowActions<R>,
    _context: unknown,
  ): _context is DataTableRowActionsContext<R> {
    return true
  }
}

@Component({
  selector: 'table[app-data-table]',
  imports: [AppCheckbox, AppSkeleton, EmptyState, LucideDynamicIcon, NgTemplateOutlet, RouterLink],
  templateUrl: './data-table.html',
  styleUrl: './data-table.css',
  host: {
    class: 'data-table',
    '[attr.data-testid]': 'testid(testidEntity() + "-table")',
  },
})
export class DataTable<Row> {
  protected readonly icons = icons
  readonly columns = input.required<readonly DataTableColumn<Row>[]>()
  readonly rows = input.required<readonly Row[]>()
  /** Stable row identity for keying. */
  readonly rowKey = input.required<(row: Row) => string | number>()
  readonly loading = input(false, { transform: booleanAttribute })
  /** The active sort, for the header indicator (owned by the caller). */
  readonly sort = input<SortState | null>(null)
  readonly emptyMessage = input<string>()
  readonly skeletonRows = input(5)
  /**
   * When set, rows are activatable (click / Enter / Space) and emit `rowClick`. The
   * KEYBOARD half of that is conditional — see `rowTo`, which relocates it onto a real link
   * inside the row.
   */
  readonly rowClickable = input(false, { transform: booleanAttribute })
  /**
   * Optional per-row class hook. The table owns the `<tr>`, so a caller that has to mark a
   * WHOLE row (UC-MON-01: an Error log row stays visually distinct) has nothing of its own to
   * hang a class on. The class is applied, not the style: the caller styles it through
   * `::ng-deep`, because the `<tr>` carries THIS component's scope attribute.
   */
  readonly rowClass = input<(row: Row) => string | undefined>()
  /**
   * The selected rows, as `rowKey(row)` values (UC-BULK-02). BINDING THIS IS WHAT ADDS THE
   * SELECTION COLUMN; omit it and the table renders exactly the DOM it rendered before the
   * feature existed.
   *
   * An input + `selectedKeysChange` output pair (so `[(selectedKeys)]` works), NOT a
   * `model()`: a model writes its own local value on `.set()`, so a caller that binds one-way
   * would get a table that owns the selection. The caller owns it; this file renders the
   * input and emits the next value, nothing more.
   *
   * Keyed on `rowKey`, which inherits the caller's identity: `keyByLoadOrder`
   * (utils/rowKey.ts) keys id-less rows on LOAD ORDER, so nothing here is cached across
   * renders — every derivation below reads this input.
   */
  readonly selectedKeys = input<(string | number)[]>()
  /**
   * Accessible NAME for a row's selection checkbox (UC-BULK-03). Without it every box is
   * named `kit.table.selectRow`, and "row 4 of 200" does not say whose row it is. Scoped to
   * the CHECKBOX only: it is not a general row-title hook (and not the row link's name).
   */
  readonly rowLabel = input<(row: Row) => string>()
  /**
   * Where each row goes, as router commands (`['/persons', row.id]`).
   *
   * The `<tr>` used to carry `role="link"`; an explicit role REPLACES the implicit `row`, and
   * `row`/`cell`/`table` are defined in terms of each other, so one override took the whole
   * table's semantics down (measured in Chrome's accessibility tree). Supplying this renders a
   * real `<a routerLink>` in the first cell and the `<tr>` keeps its implicit `row` — which
   * also restores middle-click and open-in-new-tab (UC-INF-46).
   *
   * ⚠ IT MOVES THE ROW'S KEYBOARD AFFORDANCE onto that link — see `rowKeyboardActivatable`.
   *
   * The FIRST column only, and only where it renders through the plain-text fallback: a cell
   * template means the caller owns that markup, and wrapping arbitrary content in an `<a>`
   * risks nesting interactive content inside a link.
   */
  readonly rowTo = input<(row: Row) => readonly (string | number)[]>()
  /**
   * The entity ONE ROW represents — singular, kebab-case, English (`organisation`, `person`).
   * This is the whole `data-testid` surface (D23 / UC-INF-74): every id is DERIVED from it.
   * Opt-in: omitting it renders no `data-testid` at all (RelatedEntitiesPanel and specs that
   * address cells BY INDEX rely on that). Row ids are entity-scoped (`school-unit-row-<id>`)
   * so two tables on one page cannot collide.
   */
  readonly testidEntity = input<string>()
  /**
   * Rows with NO identity of their own (D23 / UC-INF-74 phase 4c): the row id becomes the
   * BARE, repeated `<entity>-row` instead of `<entity>-row-<rowKey>`, because the monitoring
   * lists key on `keyByLoadOrder`'s LOAD INDEX and `log-row-0` would be D23's forbidden
   * generated index. NOT a shortcut for rows that do have ids. Inert without `testidEntity`.
   */
  readonly testidAnonymousRows = input(false, { transform: booleanAttribute })

  /** Vue `@sort` (renamed: `sort` is the input). */
  readonly sortChange = output<SortState>()
  /** Vue `@row-click`. */
  readonly rowClick = output<Row>()
  /** Vue `update:selectedKeys`; always a NEW array. */
  readonly selectedKeysChange = output<(string | number)[]>()

  protected readonly t = t

  private readonly cells = contentChildren(DataTableCell)
  private readonly rowActions = contentChild(DataTableRowActions)

  private readonly cellTemplates = computed(
    () => new Map(this.cells().map((cell) => [cell.key(), cell.template])),
  )

  protected readonly actionsTemplate = computed(
    () => this.rowActions()?.template as TemplateRef<DataTableRowActionsContext<Row>> | undefined,
  )

  protected readonly skeletonIndexes = computed(() =>
    Array.from({ length: this.skeletonRows() }, (_, index) => index + 1),
  )

  /**
   * Is the `<tr>` ITSELF a keyboard target — a tab stop that Enter and Space activate?
   *
   * Only when there is no link in the row to be one. With `rowTo` the first cell holds a real
   * `<a>`, already focusable and already activating on Enter; a focusable `<tr>` on top would
   * cost a SECOND tab stop per row. The handlers go with the tabindex, not just the tab stop:
   * a keydown on the link BUBBLES to the row, and `preventDefault` there would cancel the
   * link's own Enter activation.
   */
  protected readonly rowKeyboardActivatable = computed(
    () => this.rowClickable() && this.rowTo() === undefined,
  )

  /** Enter/Space on the ROW, as one guarded handler: the `preventDefault` itself is conditional. */
  protected onRowKeydown(row: Row, event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!this.rowKeyboardActivatable()) return
    event.preventDefault()
    this.onRowActivate(row)
  }

  /**
   * A mouse click anywhere in the row — except one the row's own link already owns.
   * RouterLink handles a plain click and leaves a ctrl/cmd/shift/middle click to the browser
   * (new tab); re-emitting either here would navigate the current tab on top. Tests the
   * target's ancestry rather than `defaultPrevented`, because a modified click is never
   * cancelled.
   */
  protected onRowClick(row: Row, event: MouseEvent) {
    const target = event.target
    if (target instanceof Element && target.closest('a')) return
    this.onRowActivate(row)
  }

  private onRowActivate(row: Row) {
    if (this.rowClickable()) this.rowClick.emit(row)
  }

  protected rowClassOf(row: Row): string | undefined {
    return this.rowClass()?.(row)
  }

  protected onHeaderClick(column: DataTableColumn<Row>) {
    if (!column.sortable) return
    const sort = this.sort()
    const direction = sort?.key === column.key && sort.direction === 'asc' ? 'desc' : 'asc'
    this.sortChange.emit({ key: column.key, direction })
  }

  protected ariaSort(column: DataTableColumn<Row>): 'ascending' | 'descending' | undefined {
    const sort = this.sort()
    if (!column.sortable || sort?.key !== column.key) return undefined
    return sort.direction === 'asc' ? 'ascending' : 'descending'
  }

  protected sortIcon(column: DataTableColumn<Row>): 'none' | 'asc' | 'desc' {
    const sort = this.sort()
    return sort?.key !== column.key ? 'none' : sort.direction
  }

  protected cellValue(row: Row, column: DataTableColumn<Row>): unknown {
    return column.accessor ? column.accessor(row) : (row as Record<string, unknown>)[column.key]
  }

  protected cellText(row: Row, column: DataTableColumn<Row>): string {
    const value = this.cellValue(row, column)
    return value === null || value === undefined ? '' : String(value)
  }

  /**
   * The caller's template for this column, if any. Also decides the `title`: on a slotted
   * cell `cellText` is at best a duplicate and at worst `[object Object]`, so the tooltip is
   * suppressed and the caller (who owns the truncating element) owns any title.
   */
  protected cellTemplate(column: DataTableColumn<Row>) {
    return this.cellTemplates().get(column.key) as
      TemplateRef<DataTableCellContext<Row>> | undefined
  }

  protected cellContext(row: Row, column: DataTableColumn<Row>): DataTableCellContext<Row> {
    return { $implicit: row, row, column, value: this.cellValue(row, column) }
  }

  /**
   * The row link's accessible name, ONLY when it would otherwise have none (D27): an `<a>`
   * with empty text is announced as just "link". `undefined` the moment there is visible
   * text, because `aria-label` OVERRIDES text content and would replace every good link name.
   * One generic string: `rowLabel` names the CHECKBOX with a verb phrase, and a UUID is noise.
   */
  protected rowLinkLabel(row: Row, column: DataTableColumn<Row>): string | undefined {
    return this.cellText(row, column) ? undefined : t('kit.table.unnamedRow')
  }

  /**
   * One line box of height for the row link when its cell is empty. A correct `aria-label`
   * on a ZERO-HEIGHT element reaches nobody: `.data-table__row-link` is `display: block`, so
   * an empty `<a>` measured 301x0 and Chrome dropped it from the accessibility tree (and it
   * was no mouse target either). Not placeholder text: UC-ORG-01 pins the cell as blank.
   * An INLINE style rather than a class so jsdom specs can see it (they perform no layout).
   */
  protected rowLinkStyle(row: Row, column: DataTableColumn<Row>): Record<string, string> | null {
    if (this.cellText(row, column)) return null
    return { 'min-height': 'calc(var(--font-size-sm) * var(--line-height-normal))' }
  }

  /*
   * ── Row selection (UC-BULK-02) ──────────────────────────────────────────────
   * The caller owns the selection (see `selectedKeys`); the input's presence is the opt-in,
   * the same way the actions column exists iff an actions template does.
   */
  protected readonly selectable = computed(() => this.selectedKeys() !== undefined)

  /** Membership lookup only, re-derived from the input on every change — never a cache. */
  private readonly selection = computed(() => new Set(this.selectedKeys() ?? []))

  /** The keys of the rows on screen right now — the only rows this table can speak for. */
  private readonly renderedKeys = computed(() => this.rows().map((row) => this.rowKey()(row)))

  /**
   * The header box's state, derived from the RENDERED rows alone: the selection may hold
   * keys of rows that are not loaded now (filtered, paged), and counting those would report
   * "all selected" over a screen of unselected rows.
   */
  protected readonly selectAllState = computed<CheckboxState>(() => {
    const keys = this.renderedKeys()
    if (keys.length === 0) return false
    const selected = keys.filter((key) => this.selection().has(key)).length
    if (selected === 0) return false
    return selected === keys.length ? true : 'indeterminate'
  })

  /** Nothing to select while loading or empty; the `<th>` still renders to keep the column count. */
  protected readonly selectAllDisabled = computed(() => this.loading() || this.rows().length === 0)

  protected isRowSelected(row: Row): boolean {
    return this.selection().has(this.rowKey()(row))
  }

  /** `||`, not `??`: an EMPTY name is worse than the generic one. */
  protected rowSelectLabel(row: Row): string {
    return this.rowLabel()?.(row) || t('kit.table.selectRow')
  }

  /**
   * Always emits a NEW array, derived from the INPUT. ⚠ ONE CALL PER RENDER: the input does
   * not change until the caller's re-render lands, so N calls in one tick all start from the
   * same base and the last emit wins (pinned: 'coalesces two toggles in one tick down to the
   * last'). A batching caller must build its array and assign it once, like `onSelectAll`.
   */
  protected onRowSelect(row: Row, checked: CheckboxState) {
    const key = this.rowKey()(row)
    const next = (this.selectedKeys() ?? []).filter((selected) => selected !== key)
    if (checked === true) next.push(key)
    this.selectedKeysChange.emit(next)
  }

  /**
   * Select-all is scoped to the rendered rows in BOTH directions: keys of rows not on screen
   * survive either way, because this table cannot see them. A click on the mixed box arrives
   * as `true` (AppCheckbox resolves indeterminate upward), so "some selected" selects the rest.
   */
  protected onSelectAll(checked: CheckboxState) {
    const rendered = new Set(this.renderedKeys())
    const offScreen = (this.selectedKeys() ?? []).filter((key) => !rendered.has(key))
    this.selectedKeysChange.emit(
      checked === true ? [...offScreen, ...this.renderedKeys()] : offScreen,
    )
  }

  /*
   * ── data-testid (D23 / UC-INF-74) ───────────────────────────────────────────
   * Every helper returns `undefined` until the caller opts in, and `[attr.x]="undefined"`
   * omits the attribute — that is the unchanged-fallback mechanism. The TABLE, the ROWS and
   * the per-row checkbox carry the entity; the select-all box, sort headers and cells occur
   * once per table and are addressed through it.
   */
  protected testid(id: string): string | undefined {
    return this.testidEntity() ? id : undefined
  }

  /** `<entity>-row-<rowKey>`, or the bare repeated `<entity>-row` for anonymous rows. */
  protected rowTestid(row: Row): string | undefined {
    const entity = this.testidEntity()
    if (!entity) return undefined
    return this.testidAnonymousRows() ? `${entity}-row` : `${entity}-row-${this.rowKey()(row)}`
  }

  /**
   * `<prefix>-<column key as kebab-case>`: `displayName` → `sort-display-name`,
   * `meta.modified` → `cell-meta-modified`. Keyed on the wire key, never the localised label
   * or the position (both forbidden by D23).
   */
  protected columnTestid(prefix: string, column: DataTableColumn<Row>): string | undefined {
    if (!this.testidEntity()) return undefined
    const key = column.key
      .replace(/\./g, '-')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase()
    return `${prefix}-${key}`
  }
}

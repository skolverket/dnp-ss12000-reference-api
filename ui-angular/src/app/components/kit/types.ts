// Shared kit types (UC-INF-02).

export type SortDirection = 'asc' | 'desc'

export interface SortState {
  key: string
  direction: SortDirection
}

/**
 * Column definition for DataTable (REQ-UX-12/16/18).
 * `numeric` right-aligns the column and applies tabular figures.
 * `sortable` headers only EMIT a `sort` event — the table never reorders `rows`.
 * The caller applies the sort; for the five entity lists that is a CLIENT-SIDE
 * sort in the list composable (UC-INF-09 / decision D1), not a server round trip.
 *
 * A column renders as PLAIN TEXT by default (`String(accessor(row))`). A caller that
 * needs a component in a cell — a badge, a link — supplies DataTable's per-column
 * `cell-<key>` slot instead, and the accessor's result is then handed to that slot as
 * `value` rather than stringified. That is why `accessor` returns `unknown`: for a
 * slotted column it has no reason to be a string. See data-table.ts.
 */
export interface DataTableColumn<Row = unknown> {
  key: string
  label: string
  numeric?: boolean
  sortable?: boolean
  /** Optional CSS width (e.g. '20%'); the table uses fixed layout. */
  width?: string
  /** Row → cell value; defaults to `row[key]`. */
  accessor?: (row: Row) => unknown
}

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

/**
 * AppCheckbox's `checked` model value (the Vue kit re-exported reka-ui's CheckedState
 * under this name).
 *
 * 'indeterminate' is the "some but not all selected" state a select-all header
 * needs (UC-BULK-02); it renders a dash and reports aria-checked="mixed", and
 * clicking it resolves to `true`. Declare a bound signal as `signal<CheckboxState>(false)`
 * rather than `signal(false)`: a plain boolean signal will not accept the model type.
 */
export type CheckboxState = boolean | 'indeterminate'

export interface TabDef {
  value: string
  label: string
  /**
   * `data-testid` for THIS tab's trigger button (D23 / UC-INF-74 phase 4c).
   *
   * ⚠ WHY IT IS DECLARED PER TAB RATHER THAN WRITTEN ON `<AppTabs>` ITSELF. reka's
   * TabsRoot renders a single `<div class="app-tabs">`, and app-tabs.ts does NOT set
   * `inheritAttrs: false` — so a `data-testid` on the component lands on that OUTER
   * LAYOUT DIV. MEASURED, not reasoned: mounting AppTabs with the attribute put it on
   * `<div class="app-tabs">` and on nothing else, with NO Vue warning and no error. That
   * is form-field.ts's failure mode exactly (its own prop doc names it), and it is the
   * quiet one — a test author would receive the whole tab strip's container for
   * `getByTestId('…')` and could never click a tab with it.
   *
   * The clickable element is one `<button role="tab">` PER TAB, so there is no single
   * attribute that could name them all; the id has to travel with the tab it belongs to.
   *
   * Opt-in: OMITTING IT RENDERS EXACTLY THE DOM AppTabs RENDERED BEFORE THE ATTRIBUTE
   * EXISTED (Vue omits an attribute bound to `undefined`) — the same unchanged-fallback
   * guarantee `DataTable.testidEntity` and `FormField.testid` carry, and what keeps
   * src/views/kit-view.ts's showcase tabs byte-identical.
   */
  testid?: string
}

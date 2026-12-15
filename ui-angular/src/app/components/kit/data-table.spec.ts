import { Component, Directive, input, signal } from '@angular/core'
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter, withHashLocation } from '@angular/router'
import { describe, expect, it, vi } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { AppBadge } from './app-badge'
import { DataTable, DataTableCell, DataTableRowActions } from './data-table'
import type { DataTableColumn, SortState } from './types'

interface Row {
  id: string
  name: string
  count: number
}

const columns: DataTableColumn<Row>[] = [
  { key: 'name', label: 'Namn', sortable: true },
  { key: 'count', label: 'Antal', numeric: true, sortable: true },
  { key: 'summary', label: 'Sammanfattning', accessor: (row) => `${row.name} (${row.count})` },
]

const rows: Row[] = [
  { id: 'a', name: 'Klass 7A', count: 28 },
  { id: 'b', name: 'Klass 7B', count: 27 },
]

const rowKey = (row: Row) => row.id

/**
 * Every DataTable input bound from a host signal, and every output recorded the way Vue's
 * `wrapper.emitted(name)` reports it (`undefined` until the first emit, then one argument
 * list per emit) — so the assertions below read exactly as the Vue spec's do.
 * `#table` + `[table]` on the templates is the typing hook the call sites use.
 */
@Directive()
abstract class HostBase {
  readonly columns = input<DataTableColumn<Row>[]>(columns)
  readonly rows = input<Row[]>(rows)
  readonly rowKey = input<(row: Row) => string | number>(rowKey)
  readonly loading = input(false)
  readonly sort = input<SortState | null>(null)
  readonly emptyMessage = input<string>()
  readonly skeletonRows = input(5)
  readonly rowClickable = input(false)
  readonly rowClass = input<(row: Row) => string | undefined>()
  readonly selectedKeys = input<(string | number)[]>()
  readonly rowLabel = input<(row: Row) => string>()
  readonly rowTo = input<(row: Row) => readonly (string | number)[]>()
  readonly testidEntity = input<string>()
  readonly testidAnonymousRows = input(false)

  readonly events: Record<string, unknown[][]> = {}
  record(name: string, value: unknown) {
    ;(this.events[name] ??= []).push([value])
  }
}

// A constant, not a function: AOT evaluates `template` statically.
const TABLE = `<table
  app-data-table
  #table
  [columns]="columns()"
  [rows]="rows()"
  [rowKey]="rowKey()"
  [loading]="loading()"
  [sort]="sort()"
  [emptyMessage]="emptyMessage()"
  [skeletonRows]="skeletonRows()"
  [rowClickable]="rowClickable()"
  [rowClass]="rowClass()"
  [selectedKeys]="selectedKeys()"
  [rowLabel]="rowLabel()"
  [rowTo]="rowTo()"
  [testidEntity]="testidEntity()"
  [testidAnonymousRows]="testidAnonymousRows()"
  (sortChange)="record('sort', $event)"
  (rowClick)="record('row-click', $event)"
  (selectedKeysChange)="record('update:selectedKeys', $event)"
>`

@Component({ imports: [DataTable], template: TABLE + '</table>' })
class Plain extends HostBase {}

@Component({
  imports: [DataTable, DataTableRowActions],
  template:
    TABLE +
    '<ng-template app-row-actions [table]="table" let-row><button class="row-action">{{ row.name }}</button></ng-template>' +
    '</table>',
})
class WithActions extends HostBase {}

@Component({
  imports: [DataTable, DataTableRowActions],
  template:
    TABLE +
    '<ng-template app-row-actions><button class="row-action"></button></ng-template>' +
    '</table>',
})
class WithEmptyActions extends HostBase {}

@Component({
  imports: [DataTable, DataTableCell, AppBadge],
  template:
    TABLE +
    '<ng-template app-cell="name" [table]="table" let-row><span app-badge variant="info">{{ row.name }}</span></ng-template>' +
    '</table>',
})
class WithBadgeCell extends HostBase {}

@Component({
  imports: [DataTable, DataTableCell],
  template:
    TABLE +
    '<ng-template app-cell="summary" [table]="table" let-row let-column="column" let-value="value"><b class="probe" [attr.data-column]="column.key">{{ row.id }}|{{ value }}</b></ng-template>' +
    '</table>',
})
class WithProbeCell extends HostBase {}

@Component({
  imports: [DataTable, DataTableCell],
  template:
    TABLE +
    '<ng-template app-cell="raw" let-value="value"><em class="raw">{{ refOf(value) }}</em></ng-template>' +
    '</table>',
})
class WithRawCell extends HostBase {
  refOf(value: unknown) {
    return (value as { ref: string }).ref
  }
}

async function mount<T extends HostBase>(
  host: new () => T,
  inputs: Partial<Record<keyof HostBase, unknown>> = {},
): Promise<ComponentFixture<T>> {
  const fixture = TestBed.createComponent(host)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  return fixture
}

function mountTable(inputs: Partial<Record<keyof HostBase, unknown>> = {}) {
  return mount(Plain, inputs)
}

type Fixture = ComponentFixture<HostBase>

/** Vue's `wrapper.emitted(name)`. */
function emitted(fixture: Fixture, name: string): unknown[][] | undefined {
  return fixture.componentInstance.events[name]
}

function all(fixture: Fixture, selector: string): HTMLElement[] {
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector)]
}

function get(root: Fixture | Element, selector: string): HTMLElement {
  const element = root instanceof Element ? root : (root.nativeElement as HTMLElement)
  const found = element.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`no element matches ${selector}`)
  return found
}

function cellsOf(row: Element): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('td')]
}

function text(element: Element): string {
  return element.textContent?.trim() ?? ''
}

async function click(fixture: Fixture, element: HTMLElement) {
  element.click()
  await fixture.whenStable()
}

describe('DataTable', () => {
  it('renders rows from column defs (key and accessor)', async () => {
    const fixture = await mountTable()
    const bodyRows = all(fixture, 'tbody tr')
    expect(bodyRows).toHaveLength(2)
    const firstCells = cellsOf(bodyRows[0])
    expect(text(firstCells[0])).toBe('Klass 7A')
    expect(text(firstCells[1])).toBe('28')
    expect(text(firstCells[2])).toBe('Klass 7A (28)')
    // Numeric column: right-aligned with tabular figures; truncation title on hover.
    expect(firstCells[1].classList).toContain('tabular-nums')
    expect(firstCells[1].classList).toContain('data-table__td--numeric')
    expect(firstCells[0].getAttribute('title')).toBe('Klass 7A')
  })

  it('emits sort with key and direction on header click', async () => {
    const fixture = await mountTable()
    await click(fixture, all(fixture, 'thead button')[0])
    expect(emitted(fixture, 'sort')).toEqual([[{ key: 'name', direction: 'asc' }]])
  })

  it('flips the direction when the active sort column is clicked again', async () => {
    const fixture = await mountTable({ sort: { key: 'name', direction: 'asc' } })
    expect(all(fixture, 'th')[0].getAttribute('aria-sort')).toBe('ascending')
    await click(fixture, all(fixture, 'thead button')[0])
    expect(emitted(fixture, 'sort')).toEqual([[{ key: 'name', direction: 'desc' }]])
  })

  it('does not sort rows client-side', async () => {
    const fixture = await mountTable({ sort: { key: 'count', direction: 'asc' } })
    const names = all(fixture, 'tbody tr').map((row) => text(cellsOf(row)[0]))
    expect(names).toEqual(['Klass 7A', 'Klass 7B']) // original order preserved
  })

  it('shows the EmptyState when there are no rows', async () => {
    const fixture = await mountTable({ rows: [] })
    expect(all(fixture, '.empty-state')).toHaveLength(1)
    expect(fixture.nativeElement.textContent).toContain('Det finns inget att visa här ännu.')
  })

  it('shows skeleton rows when loading', async () => {
    const fixture = await mountTable({ loading: true, skeletonRows: 3 })
    expect(all(fixture, '.data-table__skeleton-row')).toHaveLength(3)
    expect(all(fixture, '.app-skeleton').length).toBeGreaterThan(0)
    expect(all(fixture, '.empty-state')).toHaveLength(0)
  })

  it('renders the row-level action slot', async () => {
    const fixture = await mount(WithActions)
    const actions = all(fixture, '.row-action')
    expect(actions).toHaveLength(2)
    expect(text(actions[0])).toBe('Klass 7A')
  })
})

// ---------------------------------------------------------------------------
// UC-INF-13 — per-column cell templates. The point of the feature is that a cell can host
// a COMPONENT (UC-MON-01 needs a badge and a link), and the point of these tests is that
// opting one column in leaves every other column on the byte-identical plain-text path the
// five entity lists render through.
// ---------------------------------------------------------------------------
describe('DataTable cell slots', () => {
  it('renders a component in the slotted column', async () => {
    const fixture = await mount(WithBadgeCell)
    const badges = all(fixture, 'tbody .app-badge')
    expect(badges).toHaveLength(2)
    expect(text(badges[0])).toBe('Klass 7A')
    // A real kit component, not just markup: the icon AppBadge adds is there too.
    expect(badges[0].classList).toContain('app-badge--info')
    expect(badges[0].querySelector('svg')).not.toBeNull()
  })

  it('leaves every unslotted column on the plain-text path', async () => {
    const fixture = await mount(WithBadgeCell)
    const cells = cellsOf(all(fixture, 'tbody tr')[0])
    // The opted-in cell loses the kit's span — the caller owns the markup.
    expect(cells[0].querySelector('.data-table__cell-text')).toBeNull()
    // The other two are untouched: same span, same String(value), same title.
    expect(text(get(cells[1], '.data-table__cell-text'))).toBe('28')
    expect(cells[1].getAttribute('title')).toBe('28')
    expect(text(get(cells[2], '.data-table__cell-text'))).toBe('Klass 7A (28)')
    expect(cells[2].getAttribute('title')).toBe('Klass 7A (28)')
    // Numeric alignment survives a sibling column being slotted.
    expect(cells[1].classList).toContain('data-table__td--numeric')
    expect(cells[1].classList).toContain('tabular-nums')
  })

  it('hands the slot the row, the column and the accessor value', async () => {
    const fixture = await mount(WithProbeCell)
    const probes = all(fixture, '.probe')
    expect(probes).toHaveLength(2)
    expect(probes[0].getAttribute('data-column')).toBe('summary')
    // `value` is what the ACCESSOR produced — a Row has no `summary` field at all, so
    // this could not have come from row[column.key].
    expect(text(probes[0])).toBe('a|Klass 7A (28)')
    expect(text(probes[1])).toBe('b|Klass 7B (27)')
  })

  it('suppresses the cell title on a slotted column and passes the value unstringified', async () => {
    // The reason the title is suppressed: an accessor that feeds a component has no
    // reason to return a string, and String({}) would put "[object Object]" in the
    // tooltip. The caller owns the markup, so it owns any title on it.
    const withObject: DataTableColumn<Row>[] = [
      ...columns,
      { key: 'raw', label: 'Rå', accessor: (row: Row) => ({ ref: row.id }) },
    ]
    const fixture = await mount(WithRawCell, { columns: withObject })

    const cells = cellsOf(all(fixture, 'tbody tr')[0])
    expect(text(get(cells[3], '.raw'))).toBe('a')
    expect(cells[3].getAttribute('title')).toBeNull()
    expect(cells[3].textContent).not.toContain('[object Object]')
    // The unslotted columns keep today's truncation tooltip.
    expect(cells[0].getAttribute('title')).toBe('Klass 7A')
  })

  it('applies the caller row-class alongside the kit own row class', async () => {
    // The hook UC-MON-01 needs to keep an Error row visually distinct: DataTable owns
    // the <tr>, so the caller marks it by class rather than by markup.
    const fixture = await mountTable({
      rowClickable: true,
      rowClass: (row: Row) => (row.count > 27 ? 'is-flagged' : undefined),
    })
    const bodyRows = all(fixture, 'tbody tr')
    expect(bodyRows[0].classList).toContain('is-flagged')
    expect(bodyRows[0].classList).toContain('data-table__row--clickable')
    expect(bodyRows[1].classList).not.toContain('is-flagged')
    expect(bodyRows[1].classList).toContain('data-table__row--clickable')
  })
})

// ---------------------------------------------------------------------------
// UC-BULK-02 — opt-in row selection.
//
// Selection is the CALLER's state: DataTable renders `selectedKeys` and emits the next
// value. So every assertion below is on rendered state or on what was EMITTED, never on
// something the table remembered between clicks.
// ---------------------------------------------------------------------------

/** AppCheckbox's host is a native <button role="checkbox"> (00 D4). */
const BOX = '[role="checkbox"]'

function headerBox(fixture: Fixture) {
  return get(fixture, `thead ${BOX}`)
}

function rowBoxes(fixture: Fixture) {
  return all(fixture, `tbody ${BOX}`)
}

describe('DataTable selection (UC-BULK-02) — the unbound fallback', () => {
  // A table that does not opt in renders the DOM it rendered before the feature existed.
  it('adds nothing at all when selectedKeys is not bound', async () => {
    const fixture = await mountTable()

    expect(all(fixture, BOX)).toHaveLength(0)
    expect(all(fixture, '.data-table__cell--select')).toHaveLength(0)
    // No extra column anywhere, so no cell index shifts under the existing specs.
    expect(all(fixture, 'thead th')).toHaveLength(3)
    const cells = cellsOf(all(fixture, 'tbody tr')[0])
    expect(cells).toHaveLength(3)
    expect(text(get(cells[0], '.data-table__cell-text'))).toBe('Klass 7A')
  })

  it('leaves the empty and loading branches unchanged when unbound', async () => {
    expect(
      get(await mountTable({ rows: [] }), '.data-table__td--empty').getAttribute('colspan'),
    ).toBe('3')
    expect(all(await mountTable({ loading: true, skeletonRows: 1 }), 'tbody td')).toHaveLength(3)
  })
})

describe('DataTable selection (UC-BULK-02) — the column', () => {
  it('adds a leading column with one header box and one box per row once bound', async () => {
    const fixture = await mountTable({ selectedKeys: [] })

    expect(all(fixture, 'thead th')).toHaveLength(4)
    expect(all(fixture, `thead ${BOX}`)).toHaveLength(1)
    expect(rowBoxes(fixture)).toHaveLength(2)
    // Selection goes first; the data columns keep their order and their markup.
    const cells = cellsOf(all(fixture, 'tbody tr')[0])
    expect(cells[0].classList).toContain('data-table__cell--select')
    expect(text(get(cells[1], '.data-table__cell-text'))).toBe('Klass 7A')
  })

  // AppCheckbox is control-only — it renders no label — so a box with no visible text has
  // no accessible name unless this file supplies one.
  it('names every box it adds', async () => {
    const fixture = await mountTable({ selectedKeys: [] })

    expect(headerBox(fixture).getAttribute('aria-label')).toBe('Markera alla rader som visas')
    expect(rowBoxes(fixture)[0].getAttribute('aria-label')).toBe('Markera rad')
  })

  // All three <tbody> branches must span the same number of columns.
  it('counts the selection column in the empty colspan and the skeleton row', async () => {
    expect(
      get(await mountTable({ selectedKeys: [], rows: [] }), '.data-table__td--empty').getAttribute(
        'colspan',
      ),
    ).toBe('4')

    const withActions = await mount(WithEmptyActions, { rows: [], selectedKeys: [] })
    expect(get(withActions, '.data-table__td--empty').getAttribute('colspan')).toBe('5')

    const loading = await mountTable({ selectedKeys: [], loading: true, skeletonRows: 1 })
    expect(all(loading, 'tbody td')).toHaveLength(4)
    expect(all(loading, 'tbody .data-table__cell--select')).toHaveLength(1)
  })
})

describe('DataTable selection (UC-BULK-02) — rendering the caller state', () => {
  it('ticks the row boxes named by selectedKeys and no others', async () => {
    const fixture = await mountTable({ selectedKeys: ['b'] })
    expect(rowBoxes(fixture).map((box) => box.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
    ])
  })

  it('derives the header box from the rendered rows: none, some, all', async () => {
    const state = async (keys: string[]) =>
      headerBox(await mountTable({ selectedKeys: keys })).getAttribute('aria-checked')

    expect(await state([])).toBe('false')
    expect(await state(['a'])).toBe('mixed')
    expect(await state(['a', 'b'])).toBe('true')
  })

  // A caller may legitimately hold keys whose rows are not on screen — it filtered, paged
  // or reloaded. Counting those would report "all selected" over unselected rows.
  it('ignores selected keys whose rows are not rendered', async () => {
    const withStranger = await mountTable({ selectedKeys: ['a', 'b', 'not-loaded'] })
    expect(headerBox(withStranger).getAttribute('aria-checked')).toBe('true')

    const onlyStrangers = await mountTable({ selectedKeys: ['not-loaded', 'gone-too'] })
    expect(headerBox(onlyStrangers).getAttribute('aria-checked')).toBe('false')
    expect(rowBoxes(onlyStrangers).map((box) => box.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
    ])
  })
})

/**
 * A parent that FEEDS THE EMIT BACK IN as the input, written as input + handler (what
 * `[(selectedKeys)]` expands to) so the handler can record each value in order.
 */
@Component({
  imports: [DataTable],
  template: `<table
    app-data-table
    [selectedKeys]="selected()"
    [columns]="columns"
    [rows]="rows"
    [rowKey]="rowKey"
    (selectedKeysChange)="onUpdate($event)"
  ></table>`,
})
class BoundParent {
  readonly selected = signal<(string | number)[]>([])
  readonly received: (string | number)[][] = []
  readonly columns = columns
  readonly rows = rows
  readonly rowKey = rowKey
  onUpdate(next: (string | number)[]) {
    this.received.push(next)
    this.selected.set(next)
  }
}

async function mountBoundParent() {
  const fixture = TestBed.createComponent(BoundParent)
  await settle(fixture)
  return fixture
}

describe('DataTable selection (UC-BULK-02) — what it emits', () => {
  it('emits the key list plus the row when a box is ticked, leaving the prop array alone', async () => {
    const selectedKeys = ['b']
    const fixture = await mountTable({ selectedKeys })

    await click(fixture, rowBoxes(fixture)[0])

    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['b', 'a']]])
    // A new array, not the caller's spliced in place.
    expect(selectedKeys).toEqual(['b'])
  })

  it('emits the key list minus the row when a ticked box is unticked', async () => {
    const fixture = await mountTable({ selectedKeys: ['a', 'b'] })
    await click(fixture, rowBoxes(fixture)[1])
    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['a']]])
  })

  // Select-all is scoped to the rendered rows in BOTH directions.
  it('select-all adds every rendered key and keeps the keys it cannot see', async () => {
    const fixture = await mountTable({ selectedKeys: ['not-loaded'] })
    await click(fixture, headerBox(fixture))
    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['not-loaded', 'a', 'b']]])
  })

  it('clearing removes only the rendered keys', async () => {
    const fixture = await mountTable({ selectedKeys: ['not-loaded', 'a', 'b'] })
    expect(headerBox(fixture).getAttribute('aria-checked')).toBe('true')
    await click(fixture, headerBox(fixture))
    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['not-loaded']]])
  })

  // Clicking a mixed box resolves to `true` (pinned in app-checkbox.spec.ts): from "some",
  // select the rest rather than clear.
  it('select-all from mixed selects the rest rather than clearing', async () => {
    const fixture = await mountTable({ selectedKeys: ['a'] })
    expect(headerBox(fixture).getAttribute('aria-checked')).toBe('mixed')
    await click(fixture, headerBox(fixture))
    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['a', 'b']]])
  })

  it('does not arm the select-all when there is nothing to select', async () => {
    const empty = await mountTable({ selectedKeys: [], rows: [] })
    expect(headerBox(empty).getAttribute('disabled')).not.toBeNull()
    await click(empty, headerBox(empty))
    expect(emitted(empty, 'update:selectedKeys')).toBeUndefined()

    const loading = await mountTable({ selectedKeys: [], loading: true })
    expect(headerBox(loading).getAttribute('disabled')).not.toBeNull()
  })

  /**
   * ⚠ A PINNED WART, NOT A REQUIREMENT. `onRowSelect` derives the next value from the
   * `selectedKeys` INPUT, which does not change until the caller re-renders, so N toggles in
   * one tick all start from the same base and the last emit wins. If this fails, the contract
   * moved: re-read the comment on `onRowSelect` and rewrite or delete it — do not retune the
   * numbers here. Separate events get a render between them, so both survive (second half).
   */
  it('coalesces two toggles in one tick down to the last', async () => {
    const oneTick = await mountBoundParent()
    const boxes = [...oneTick.nativeElement.querySelectorAll(`tbody ${BOX}`)] as HTMLElement[]

    // Deliberately no render between: both handlers run against the same unchanged input.
    boxes[0].click()
    boxes[1].click()
    await settle(oneTick)

    // Two emits, each a ONE-key array off the empty base — not ['a'] then ['a', 'b'].
    expect(oneTick.componentInstance.received).toEqual([['a'], ['b']])
    expect(oneTick.componentInstance.selected()).toEqual(['b'])
    // The settled render agrees: one of two rows ticked, and a header that says so calmly.
    expect(oneTick.nativeElement.querySelector(`thead ${BOX}`).getAttribute('aria-checked')).toBe(
      'mixed',
    )

    // The same two clicks with a render between them keep both.
    const perRender = await mountBoundParent()
    const perRenderBoxes = () =>
      [...perRender.nativeElement.querySelectorAll(`tbody ${BOX}`)] as HTMLElement[]
    perRenderBoxes()[0].click()
    await perRender.whenStable()
    perRenderBoxes()[1].click()
    await perRender.whenStable()
    expect(perRender.componentInstance.selected()).toEqual(['a', 'b'])
    expect(perRender.nativeElement.querySelector(`thead ${BOX}`).getAttribute('aria-checked')).toBe(
      'true',
    )
  })
})

/**
 * A real bubbling, cancelable keydown, held onto: `defaultPrevented` is half of what is
 * under test.
 */
function press(element: Element, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  return event
}

// ---------------------------------------------------------------------------
// The rowClickable traps: a box lives inside a <tr> that activates on click, Enter and
// Space. Each test fails if its guard on the selection <td> is removed, and the last two
// fail if the guard is "fixed" by disarming rowClickable.
// ---------------------------------------------------------------------------
describe('DataTable selection (UC-BULK-02) — inside a clickable row', () => {
  function mountClickable(inputs: Partial<Record<keyof HostBase, unknown>> = {}) {
    return mountTable({ rowClickable: true, selectedKeys: [], ...inputs })
  }

  it('(a) ticking a box does not navigate', async () => {
    const fixture = await mountClickable()

    await click(fixture, rowBoxes(fixture)[0])

    expect(emitted(fixture, 'update:selectedKeys')).toEqual([[['a']]])
    expect(emitted(fixture, 'row-click')).toBeUndefined()
  })

  it('(b) Space on a box reaches the box instead of activating the row', async () => {
    const fixture = await mountClickable()

    const event = press(rowBoxes(fixture)[0], ' ')

    // Two distinct failures, both from the <tr>'s Space handler: the row would activate,
    // AND the cancelled keydown would suppress the native <button> activation that toggles
    // the box. Neither may happen.
    expect(emitted(fixture, 'row-click')).toBeUndefined()
    expect(event.defaultPrevented).toBe(false)
  })

  it('does not navigate on Enter from a box either', async () => {
    const fixture = await mountClickable()
    press(rowBoxes(fixture)[0], 'Enter')
    expect(emitted(fixture, 'row-click')).toBeUndefined()
  })

  it('leaves the row itself activating on click, Enter and Space', async () => {
    const fixture = await mountClickable()
    const row = all(fixture, 'tbody tr')[0]

    await click(fixture, row)
    expect(press(row, 'Enter').defaultPrevented).toBe(true)
    expect(press(row, ' ').defaultPrevented).toBe(true)

    expect(emitted(fixture, 'row-click')).toHaveLength(3)
  })

  it('leaves a row without a selection column activating exactly as before', async () => {
    const fixture = await mountTable({ rowClickable: true })
    await click(fixture, all(fixture, 'tbody tr')[1])
    expect(emitted(fixture, 'row-click')).toHaveLength(1)
    expect(all(fixture, BOX)).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// THE ROW'S ROLE. `rowClickable` used to put `role="link"` on the `<tr>`, which REPLACED the
// implicit `row` and took the whole `<tbody>` down with it. jsdom computes no accessibility
// tree, so the honest pin is the ABSENCE of the attribute.
// ---------------------------------------------------------------------------
describe('DataTable clickable rows keep their table semantics', () => {
  /** Reinstating a `role="link"` binding on the row fails this. */
  it('never puts an explicit role on a clickable row or on its cells', async () => {
    const fixture = await mountTable({ rowClickable: true, selectedKeys: [] })
    const row = all(fixture, 'tbody tr')[0]

    expect(row.getAttribute('role')).toBeNull()
    expect(row.tagName).toBe('TR')
    for (const cell of cellsOf(row)) expect(cell.getAttribute('role')).toBeNull()
    // The header row is the control: it never carried an override, and still does not.
    expect(get(fixture, 'thead tr').getAttribute('role')).toBeNull()
  })

  it('leaves the unclickable table exactly as roleless as it always was', async () => {
    const row = all(await mountTable(), 'tbody tr')[0]
    expect(row.getAttribute('role')).toBeNull()
    expect(row.getAttribute('tabindex')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// `rowTo` — the real link that carries the row's destination.
// ---------------------------------------------------------------------------
@Component({ template: '<div></div>' })
class Blank {}

describe('DataTable rowTo', () => {
  /**
   * HASH location, though the app uses path URLs: the modified-click test leaves its click
   * UNCANCELLED, so jsdom runs the anchor's activation behaviour — on a path href that is
   * "Not implemented: navigation", on a `#…` href a hash change jsdom does implement.
   */
  async function mountLinked(inputs: Partial<Record<keyof HostBase, unknown>> = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: '', component: Blank },
            { path: 'rows/:id', component: Blank },
          ],
          withHashLocation(),
        ),
      ],
    })
    return mountTable({
      rowClickable: true,
      rowTo: (row: Row) => ['/rows', row.id],
      ...inputs,
    })
  }

  function clickEvent(element: Element, init: MouseEventInit = {}) {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
    element.dispatchEvent(event)
    return event
  }

  it('renders a real href in the first cell, and only there', async () => {
    const fixture = await mountLinked()
    const row = all(fixture, 'tbody tr')[0]
    const cells = cellsOf(row)

    expect(get(cells[0], 'a').getAttribute('href')).toBe('#/rows/a')
    expect(text(get(cells[0], 'a'))).toBe('Klass 7A')
    expect(get(all(fixture, 'tbody tr')[1], 'td a').getAttribute('href')).toBe('#/rows/b')
    // One link per row, not one per cell — the other columns keep the plain-text path.
    expect(row.querySelectorAll('a')).toHaveLength(1)
    expect(cells[1].querySelector('a')).toBeNull()
    // The row is still a <tr> with no role, and the cell keeps its truncation contract.
    expect(row.getAttribute('role')).toBeNull()
    expect(get(cells[0], 'a').classList).toContain('data-table__cell-text')
    expect(cells[0].getAttribute('title')).toBe('Klass 7A')
  })

  // The tab stop MOVES onto the link, it is not duplicated.
  it('stops making the row itself a tab stop once the row holds a link', async () => {
    const fixture = await mountLinked()
    expect(all(fixture, 'tbody tr')[0].getAttribute('tabindex')).toBeNull()
    // Without rowTo the row is still the tab stop, which is what the older tests pin.
    expect(
      all(await mountTable({ rowClickable: true }), 'tbody tr')[0].getAttribute('tabindex'),
    ).toBe('0')
  })

  /**
   * THE REGRESSION THIS BLOCK EXISTS TO CATCH: a keydown on the link BUBBLES to the `<tr>`,
   * and a `preventDefault` there would cancel the link's own Enter activation.
   */
  it('does not cancel Enter or Space on its way up from the link', async () => {
    const fixture = await mountLinked()
    const link = get(all(fixture, 'tbody tr')[0], 'a')

    expect(press(link, 'Enter').defaultPrevented).toBe(false)
    expect(press(link, ' ').defaultPrevented).toBe(false)
    expect(emitted(fixture, 'row-click')).toBeUndefined()
  })

  // The mouse convenience survives: a click on the row's own chrome still activates it.
  it('keeps the whole-row mouse click', async () => {
    const fixture = await mountLinked()
    await click(fixture, all(fixture, 'tbody tr')[1])
    expect(emitted(fixture, 'row-click')).toEqual([[rows[1]]])
  })

  /**
   * A click the LINK owns must not be re-run by the row: plain (RouterLink already
   * navigated) or modified (left to the browser for a new tab). `defaultPrevented` cannot see
   * the second case, which is why the guard tests the target's ancestry.
   */
  it('leaves a click on the link to the link, modified or not', async () => {
    const fixture = await mountLinked()
    const link = get(all(fixture, 'tbody tr')[0], 'a')

    clickEvent(link)
    clickEvent(link, { ctrlKey: true })
    clickEvent(link, { metaKey: true })
    clickEvent(link, { shiftKey: true })

    expect(emitted(fixture, 'row-click')).toBeUndefined()
  })

  // D27: an `<a>` whose text is empty has an EMPTY accessible name.
  const namelessRows = [
    { id: 'a', name: '', count: 28 },
    { id: 'b', name: 'Klass 7B', count: 27 },
  ]

  it('names a row link whose first cell is empty', async () => {
    const fixture = await mountLinked({ rows: namelessRows })
    const link = get(all(fixture, 'tbody tr')[0], 'td a')

    // The cell itself stays BLANK (UC-ORG-01), so the fallback is assistive-only.
    expect(text(link)).toBe('')
    expect(link.getAttribute('aria-label')).toBe('Rad utan namn')
    // Still a real link to the record.
    expect(link.getAttribute('href')).toBe('#/rows/a')
  })

  /**
   * THE HEIGHT GUARD. A correct `aria-label` on a zero-height element reaches nobody, and
   * jsdom performs no layout, so the height is BOUND as an inline style — the one thing that
   * makes the link occupy space is also the one thing a test can see.
   */
  it('reserves a line box on the nameless link, so it is not a zero-height element', async () => {
    const fixture = await mountLinked({ rows: namelessRows })
    const link = get(all(fixture, 'tbody tr')[0], 'td a')

    // Blank cell (UC-ORG-01's pinned blanks-last contract) but NOT a blank box.
    expect(text(link)).toBe('')
    expect(link.getAttribute('style')).toContain('min-height')
    expect(link.getAttribute('style')).toContain('--font-size-sm')
  })

  // A row that HAS a name is untouched.
  it('reserves nothing on a row link that has text', async () => {
    const fixture = await mountLinked({ rows: namelessRows })
    const named = get(all(fixture, 'tbody tr')[1], 'td a')

    expect(text(named)).toBe('Klass 7B')
    expect(named.getAttribute('style')).toBeNull()
    for (const link of all(
      await mountTable({ rowTo: (row: Row) => ['/rows', row.id] }),
      'tbody a',
    )) {
      expect(link.getAttribute('style')).toBeNull()
    }
  })

  /**
   * `aria-label` OVERRIDES text content, so naming these links unconditionally would replace
   * every good visible link name — invisible on screen and to a presence-only test.
   */
  it('adds no aria-label to a row link that has text', async () => {
    const fixture = await mountLinked({ rows: namelessRows })
    const named = get(all(fixture, 'tbody tr')[1], 'td a')

    expect(text(named)).toBe('Klass 7B')
    expect(named.getAttribute('aria-label')).toBeNull()
    // And nothing gained one on the all-named table either.
    for (const link of all(
      await mountTable({ rowTo: (row: Row) => ['/rows', row.id] }),
      'tbody a',
    )) {
      expect(link.getAttribute('aria-label')).toBeNull()
    }
  })

  // The fallback is the KIT's: `rowLabel` names the selection CHECKBOX with a verb phrase.
  it('names a nameless row link without any caller opt-in, and ignores rowLabel', async () => {
    const fixture = await mountLinked({
      rows: namelessRows,
      rowLabel: (row: Row) => `Markera ${row.id}`,
    })
    expect(get(all(fixture, 'tbody tr')[0], 'td a').getAttribute('aria-label')).toBe(
      'Rad utan namn',
    )
  })
})

// ---------------------------------------------------------------------------
// D23 / UC-INF-74 — data-testid. The row ids are the part a refactor can quietly UNDO
// (`row-${i}` passes every presence check); the reordering test is the load-bearing one.
// ---------------------------------------------------------------------------

/** Every data-testid actually in the DOM (the table host included), in document order. */
function testids(fixture: Fixture): string[] {
  return all(fixture, '[data-testid]').map((el) => el.getAttribute('data-testid') as string)
}

describe('DataTable data-testid (D23 / UC-INF-74) — the unbound fallback', () => {
  it('renders no data-testid anywhere until testidEntity is supplied', async () => {
    expect(testids(await mountTable())).toEqual([])
    expect(testids(await mountTable({ selectedKeys: [] }))).toEqual([])
    expect(testids(await mountTable({ rows: [] }))).toEqual([])
    expect(testids(await mountTable({ loading: true, skeletonRows: 1 }))).toEqual([])
  })
})

describe('DataTable data-testid (D23 / UC-INF-74) — rows carry the RECORD ID', () => {
  it('keys each row on rowKey, entity-scoped, and never on the v-for index', async () => {
    const fixture = await mountTable({ testidEntity: 'group' })
    const bodyRows = all(fixture, 'tbody tr')

    expect(bodyRows[0].getAttribute('data-testid')).toBe('group-row-a')
    expect(bodyRows[1].getAttribute('data-testid')).toBe('group-row-b')
    // The index-shaped ids D23 forbids by name are absent, not merely unused.
    expect(testids(fixture)).not.toContain('group-row-0')
    expect(testids(fixture)).not.toContain('group-row-1')
  })

  /**
   * THE MUTATION THIS BLOCK EXISTS FOR: a positional id fails only when the ORDER changes
   * while the records do not — exactly what a client-side sort does. Also pins that the
   * `@for` tracks the record: the same <tr> nodes move rather than being rebuilt.
   */
  it('follows the record, not the position, when the rows are reordered', async () => {
    const fixture = await mountTable({ testidEntity: 'group' })
    const [first, second] = all(fixture, 'tbody tr')
    fixture.componentRef.setInput('rows', [...rows].reverse())
    await fixture.whenStable()

    const bodyRows = all(fixture, 'tbody tr')
    expect(bodyRows[0].getAttribute('data-testid')).toBe('group-row-b')
    expect(bodyRows[1].getAttribute('data-testid')).toBe('group-row-a')
    // Identity, not structure: `toEqual` would also accept freshly rebuilt rows.
    expect(bodyRows[0]).toBe(second)
    expect(bodyRows[1]).toBe(first)
  })

  it('puts a real record id in the attribute, UUID and all', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    const fixture = await mountTable({
      testidEntity: 'school-unit',
      rows: [{ id, name: 'Lindgrenskolan', count: 1 }],
    })
    expect(get(fixture, 'tbody tr').getAttribute('data-testid')).toBe(`school-unit-row-${id}`)
  })

  /** A skeleton stands for no record, so it claims no record's id. */
  it('gives the loading and empty rows no row id at all', async () => {
    const rowIds = (fixture: Fixture) =>
      testids(fixture).filter((id) => id.startsWith('group-row-'))

    expect(
      rowIds(await mountTable({ testidEntity: 'group', loading: true, skeletonRows: 2 })),
    ).toEqual([])
    expect(rowIds(await mountTable({ testidEntity: 'group', rows: [] }))).toEqual([])
    // …and the same helper does find them on the real rows, so it cannot pass vacuously.
    expect(rowIds(await mountTable({ testidEntity: 'group' }))).toEqual([
      'group-row-a',
      'group-row-b',
    ])
  })
})

describe('DataTable data-testid (D23 / UC-INF-74) — rows with NO id of their own', () => {
  it('names every row BARE, and derives everything else exactly as before', async () => {
    const fixture = await mountTable({ testidEntity: 'log', testidAnonymousRows: true })

    expect(all(fixture, 'tbody tr').map((row) => row.getAttribute('data-testid'))).toEqual([
      'log-row',
      'log-row',
    ])
    // The shape this flag exists to prevent, in the NARROW form.
    expect(testids(fixture).filter((id) => /-row-\d+$/.test(id))).toEqual([])
    // Only the ROW id changes: the table and the column-keyed ids are untouched.
    expect(testids(fixture)).toContain('log-table')
    expect(testids(fixture)).toContain('sort-name')
    expect(testids(fixture)).toContain('cell-summary')
  })

  it('is inert on its own, exactly like every other id this file sets', async () => {
    expect(testids(await mountTable({ testidAnonymousRows: true }))).toEqual([])
    // …and the default is unchanged for the callers that DO have a record id.
    expect(testids(await mountTable({ testidEntity: 'group' }))).toContain('group-row-a')
  })
})

describe('DataTable data-testid (D23 / UC-INF-74) — headers and cells keyed by COLUMN', () => {
  // camelCase and the dotted `meta.modified` both have to come out kebab-case (D23).
  const wireColumns = [
    { key: 'displayName', label: 'Namn', sortable: true },
    { key: 'schoolUnitCode', label: 'Skolenhetskod' },
    { key: 'meta.modified', label: 'Andrad', numeric: true, sortable: true },
  ] as DataTableColumn<Row>[]

  function mountWire() {
    return mountTable({
      columns: wireColumns,
      rows: [{ id: 'a', name: 'Klass 7A', count: 28 }],
      testidEntity: 'school-unit',
    })
  }

  it('names a sortable header by its column key, kebab-cased, not by its position', async () => {
    const fixture = await mountWire()
    const sorts = all(fixture, 'thead .data-table__sort')

    expect(sorts.map((header) => header.getAttribute('data-testid'))).toEqual([
      'sort-display-name',
      'sort-meta-modified',
    ])
    expect(testids(fixture).filter((id) => /^sort-\d+$/.test(id))).toEqual([])
  })

  it('leaves every header cell itself without an id, and puts the id on the button', async () => {
    const fixture = await mountWire()
    const headers = all(fixture, 'thead th')

    expect(headers.map((th) => th.getAttribute('data-testid'))).toEqual([null, null, null])
    expect(get(fixture, '[data-testid="sort-display-name"]').tagName).toBe('BUTTON')
  })

  it('names every data cell by its column, so none has to be reached by index', async () => {
    const cells = all(await mountWire(), 'tbody td')
    expect(cells.map((td) => td.getAttribute('data-testid'))).toEqual([
      'cell-display-name',
      'cell-school-unit-code',
      'cell-meta-modified',
    ])
  })
})

describe('DataTable data-testid (D23 / UC-INF-74) — the checkbox column', () => {
  it('lands both ids on the reka control, which does NOT inherit them implicitly', async () => {
    const fixture = await mountTable({ testidEntity: 'person', selectedKeys: [] })

    // Must be the <button role="checkbox"> itself, not some wrapper.
    const selectAll = get(fixture, '[data-testid="select-all"]')
    expect(selectAll.getAttribute('role')).toBe('checkbox')
    expect(selectAll.tagName).toBe('BUTTON')

    const rowBoxIds = rowBoxes(fixture).map((box) => box.getAttribute('data-testid'))
    expect(rowBoxIds).toEqual(['select-person', 'select-person'])
  })

  // The per-row box is reached THROUGH its row's record id (D23's `edit-user` inside
  // `user-row-12345`), so the repeated id is intended.
  it('scopes the repeated per-row box under the row record id', async () => {
    const fixture = await mountTable({ testidEntity: 'person', selectedKeys: [] })
    const row = get(fixture, '[data-testid="person-row-b"]')
    expect(get(row, '[data-testid="select-person"]').getAttribute('role')).toBe('checkbox')
  })

  it('adds no checkbox ids while the selection column is not bound', async () => {
    const ids = testids(await mountTable({ testidEntity: 'person' }))
    expect(ids).not.toContain('select-all')
    expect(ids).not.toContain('select-person')
  })
})

describe('DataTable data-testid (D23 / UC-INF-74) — no attribute is dropped', () => {
  /**
   * Re-expressed: Vue's "Extraneous non-props attributes" warning has no Angular
   * counterpart (an attribute binding on the host or a native element cannot be dropped).
   * The intent — no testid silently goes nowhere, and nothing is logged while setting them —
   * is asserted directly: every id this file sets is in the DOM and the console stays silent.
   */
  it('emits no extraneous-attribute warning for any testid it sets', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    const fixture = await mountTable({ testidEntity: 'person', selectedKeys: ['a'] })
    expect(all(fixture, '[data-testid="person-table"]')).toHaveLength(1)
    expect(testids(fixture)).toEqual(
      expect.arrayContaining(['select-all', 'select-person', 'person-row-a', 'sort-name']),
    )

    const logged = [...warn.mock.calls, ...error.mock.calls].map((args) => args.join(' '))
    expect(logged).toEqual([])

    warn.mockRestore()
    error.mockRestore()
  })
})

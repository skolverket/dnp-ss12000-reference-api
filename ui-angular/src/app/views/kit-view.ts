// Dev-only kitchen sink (/kit) — the living style guide for the component kit
// (UC-INF-02). Not a product screen: registered only in dev builds (app.routes.ts gates it on
// `ngDevMode`), section labels are intentionally plain hard-coded strings.
import { Component, computed, signal } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import {
  AppBadge,
  AppButton,
  AppCheckbox,
  AppDialog,
  AppDrawer,
  AppSkeleton,
  AppTabPanel,
  AppTabs,
  DataTable,
  DataTableRowActions,
  DrawerFooter,
  EmptyState,
  EmptyStateAction,
  EmptyStateIcon,
  FormField,
  SaveBar,
  SelectField,
  TextInput,
  ToastHost,
  useToast,
  type CheckboxState,
  type DataTableColumn,
  type SortState,
} from '@/components/kit'

interface DemoRow {
  id: string
  name: string
  schoolUnitCode: string
  memberCount: number
}

@Component({
  selector: 'app-kit-view',
  imports: [
    AppBadge,
    AppButton,
    AppCheckbox,
    AppDialog,
    AppDrawer,
    AppSkeleton,
    AppTabPanel,
    AppTabs,
    DataTable,
    DataTableRowActions,
    DrawerFooter,
    EmptyState,
    EmptyStateAction,
    EmptyStateIcon,
    FormField,
    SaveBar,
    SelectField,
    TextInput,
    ToastHost,
    LucideDynamicIcon,
  ],
  templateUrl: './kit-view.html',
  styleUrl: './kit-view.css',
})
export class KitView {
  protected readonly icons = icons
  protected readonly toast = useToast()

  // --- Form state ---
  protected readonly name = signal('')
  protected readonly email = signal('not-an-email')
  protected readonly schoolType = signal<string | undefined>(undefined)
  protected readonly schoolTypeOptions = [
    { value: 'GR', label: 'Grundskola' },
    { value: 'GY', label: 'Gymnasieskola' },
    { value: 'FS', label: 'Förskola', disabled: true },
  ]

  // --- Checkbox state ---
  protected readonly cbUnchecked = signal<CheckboxState>(false)
  protected readonly cbChecked = signal<CheckboxState>(true)

  // Select-all demo (the UC-BULK-02 shape): the header value is DERIVED from the
  // rows, so 'indeterminate' is reached by interaction rather than posed as an input.
  protected readonly bulkLabels = ['Klass 7A', 'Klass 7B', 'Matematik åk 9']
  protected readonly bulkSelected = signal([false, true, false])

  protected readonly bulkAll = computed<CheckboxState>(() => {
    const selected = this.bulkSelected().filter(Boolean).length
    if (selected === 0) return false
    return selected === this.bulkSelected().length ? true : 'indeterminate'
  })

  protected onSelectAll(next: CheckboxState) {
    // Clicking an indeterminate box emits `true`, so this only ever selects all or clears.
    this.bulkSelected.update((rows) => rows.map(() => next === true))
  }

  // Rows hold plain booleans, so the tri-state value is narrowed on the way in.
  protected onSelectRow(index: number, next: CheckboxState) {
    this.bulkSelected.update((rows) =>
      rows.map((value, i) => (i === index ? next === true : value)),
    )
  }

  // --- Dialog / drawer state ---
  protected readonly confirmOpen = signal(false)
  protected readonly dangerOpen = signal(false)
  protected readonly drawerOpen = signal(false)

  // --- Tabs state ---
  protected readonly activeTab = signal<string | undefined>('first')
  protected readonly tabs = [
    { value: 'first', label: 'Första fliken' },
    { value: 'second', label: 'Andra fliken' },
  ]

  // --- Table state ---
  protected readonly columns: DataTableColumn<DemoRow>[] = [
    { key: 'name', label: 'Namn', sortable: true },
    { key: 'schoolUnitCode', label: 'Skolenhetskod', sortable: true },
    { key: 'memberCount', label: 'Antal medlemmar', numeric: true, sortable: true },
    {
      key: 'summary',
      label: 'Sammanfattning (accessor)',
      accessor: (row: DemoRow) =>
        `${row.name} — ${row.memberCount} medlemmar i en lång text som trunkeras`,
    },
  ]

  private readonly rows: DemoRow[] = [
    { id: '1', name: 'Klass 7A', schoolUnitCode: '12345678', memberCount: 28 },
    { id: '2', name: 'Klass 7B', schoolUnitCode: '12345678', memberCount: 27 },
    { id: '3', name: 'Matematik åk 9', schoolUnitCode: '87654321', memberCount: 143 },
  ]

  protected readonly rowKey = (row: DemoRow) => row.id
  protected readonly sort = signal<SortState | null>(null)
  protected readonly tableLoading = signal(false)
  protected readonly tableEmpty = signal(false)
  protected readonly tableRows = computed(() => (this.tableEmpty() ? [] : this.rows))

  // --- SaveBar state ---
  protected readonly saveBarSaving = signal(false)
  protected readonly saveBarError = signal('')

  protected onSort(next: SortState) {
    // Server-side sorting is wired in a later task — the kit table only emits.
    this.sort.set(next)
  }

  protected toastWithAction() {
    this.toast.success('Posten togs bort.', {
      action: { label: 'Ångra', onAction: () => this.toast.info('Ångrat.') },
    })
  }

  protected toggleSaveBarError() {
    this.saveBarError.update((error) => (error ? '' : 'Kunde inte spara: ogiltig referens.'))
  }
}

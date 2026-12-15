// Component kit barrel (UC-INF-02, REQ-UX-15): one canonical pattern per job.
export { AppBadge } from './app-badge'
export { AppButton } from './app-button'
export { AppCheckbox } from './app-checkbox'
export { AppDialog } from './app-dialog'
export { AppDrawer } from './app-drawer'
export { AppSkeleton } from './app-skeleton'
export { AppTabPanel, AppTabs } from './app-tabs'
export { DataTable, DataTableCell, DataTableRowActions } from './data-table'
export type { DataTableCellContext, DataTableRowActionsContext } from './data-table'
export { EmptyState } from './empty-state'
export { FORM_FIELD, FormField } from './form-field'
export type { FormFieldContext } from './form-field'
export { SaveBar } from './save-bar'
export { SelectField } from './select-field'
export { TextInput } from './text-input'
export { ToastHost } from './toast-host'
export { useToast } from './useToast'
export type { ToastAction, ToastItem, ToastOptions, ToastVariant } from './useToast'
export type {
  CheckboxState,
  DataTableColumn,
  SelectOption,
  SortDirection,
  SortState,
  TabDef,
} from './types'
// Slot markers (Vue's named slots): `[app-drawer-footer]`, `[app-empty-state-icon|action]`, `[app-save-bar-error]`.
export { DrawerFooter } from './app-drawer'
export { EmptyStateAction, EmptyStateIcon } from './empty-state'
export { SaveBarError } from './save-bar'

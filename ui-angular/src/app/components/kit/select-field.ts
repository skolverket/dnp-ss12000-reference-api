// The one select pattern in kit styling (the searchable reference picker, REQ-VAL-03, is a
// separate component). A hand-written APG select-only combobox reproducing reka-ui Select's DOM
// and keyboard (00 D2/D4): the host is the trigger `button[role=combobox]`; the listbox is a
// `popover="manual"` rendered next to it (in the top layer, so no ancestor clips or covers it)
// only while open. As in reka, DOM focus moves onto the options and the focused one is
// `data-highlighted`; closing returns focus to the trigger.
//
// Not @angular/aria: its ngComboboxPopup renders where its ng-template is declared (inside this
// button), it drives an aria-activedescendant model rather than reka's focused options, and
// the reka data-* state would need bookkeeping beside it anyway.
import {
  Component,
  DestroyRef,
  ElementRef,
  type EmbeddedViewRef,
  TemplateRef,
  ViewContainerRef,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { useFormField } from './form-field'
import type { SelectOption } from './types'

/** The keys that open a closed select (reka's OPEN_KEYS). */
const OPEN_KEYS = [' ', 'Enter', 'ArrowUp', 'ArrowDown']
const TYPEAHEAD_RESET_MS = 1000

let nextId = 0

/**
 * `<button app-select [(value)]="type" [options]="opts()" [placeholder]="t('…')"></button>`.
 * The host IS the trigger, so a caller's `aria-label` and `data-testid` land on it; inside a
 * FormField it takes id/aria-describedby/required/testid from FORM_FIELD.
 */
@Component({
  selector: 'button[app-select]',
  imports: [LucideDynamicIcon],
  templateUrl: './select-field.html',
  styleUrl: './select-field.css',
  host: {
    type: 'button',
    role: 'combobox',
    class: 'select-field__trigger',
    'aria-autocomplete': 'none',
    '[attr.aria-controls]': 'contentId',
    '[attr.aria-expanded]': "open() ? 'true' : 'false'",
    '[attr.aria-invalid]': 'field?.invalid() || null',
    '[disabled]': 'disabled()',
    '[attr.data-state]': "open() ? 'open' : 'closed'",
    '[attr.data-disabled]': "disabled() ? '' : null",
    '[attr.data-placeholder]': "value() ? null : ''",
    '(pointerdown)': 'onTriggerPointerdown($event)',
    '(mousedown)': 'onTriggerMousedown($event)',
    '(pointerup)': 'onTriggerPointerup($event)',
    '(click)': 'onTriggerClick()',
    '(keydown)': 'onTriggerKeydown($event)',
  },
})
export class SelectField {
  protected readonly icons = icons
  readonly value = model<string | undefined>(undefined)
  readonly options = input.required<readonly SelectOption[]>()
  readonly placeholder = input<string>()
  readonly disabled = input(false, { transform: booleanAttribute })

  protected readonly field = useFormField()
  protected readonly contentId = `select-field-content-${++nextId}`
  protected readonly open = signal(false)
  /** The option holding focus: reka's `data-highlighted`. */
  protected readonly highlighted = signal<string | undefined>(undefined)
  protected readonly selectedLabel = computed(
    () => this.options().find((option) => option.value === this.value())?.label ?? '',
  )

  private readonly trigger = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement
  private readonly container = inject(ViewContainerRef)
  private readonly panelTemplate = viewChild.required<TemplateRef<unknown>>('panel')
  private panel?: EmbeddedViewRef<unknown>
  private search = ''
  /** reka: a press that opened the list makes its own click a no-op. */
  private openedFromPointer = false
  private searchTimer?: ReturnType<typeof setTimeout>

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopListening()
      clearTimeout(this.searchTimer)
    })
  }

  // reka SelectTrigger: a plain left mouse (or pen) press opens; a touch opens on release.
  protected onTriggerPointerdown(event: PointerEvent) {
    if (event.pointerType === 'touch') return event.preventDefault()
    if (isPlainLeftClick(event)) {
      this.show()
      this.openedFromPointer = true
    }
  }

  // Keeps focus on the option show() focused, instead of the pressed trigger.
  protected onTriggerMousedown(event: MouseEvent) {
    if (isPlainLeftClick(event)) event.preventDefault()
  }

  protected onTriggerPointerup(event: PointerEvent) {
    event.preventDefault()
    if (event.pointerType !== 'touch') return
    this.show()
    this.openedFromPointer = true
  }

  // A click without a press of its own (a FormField <label>, a script) only focuses the trigger.
  protected onTriggerClick() {
    if (!this.openedFromPointer) this.trigger.focus()
    this.openedFromPointer = false
  }

  protected onTriggerKeydown(event: KeyboardEvent) {
    if (OPEN_KEYS.includes(event.key)) {
      event.preventDefault()
      this.show()
    } else if (isTypeahead(event)) {
      // APG: a printable key on the closed select opens it on the matching option.
      this.show(this.typeahead(event.key))
    }
  }

  /** Opens the listbox with focus on `focusValue` (default: the selected option), else on the list. */
  protected show(focusValue = this.value()) {
    if (this.disabled() || this.panel) return
    this.open.set(true)
    this.panel = this.container.createEmbeddedView(this.panelTemplate())
    this.panel.detectChanges()
    const listbox = this.listbox()!
    listbox.showPopover()
    this.position()
    const target = this.items()[this.options().findIndex((o) => o.value === focusValue)]
    ;(target && !target.hasAttribute('data-disabled') ? target : listbox).focus()
    document.addEventListener('pointerdown', this.onDocumentPointerdown, true)
    window.addEventListener('scroll', this.position, true)
    window.addEventListener('resize', this.position)
  }

  protected close(refocus = true) {
    if (!this.panel) return
    this.panel.destroy()
    this.panel = undefined
    this.open.set(false)
    this.highlighted.set(undefined)
    this.stopListening()
    if (refocus) this.trigger.focus({ preventScroll: true })
  }

  protected choose(option: SelectOption) {
    if (option.disabled) return
    this.value.set(option.value)
    this.close()
  }

  protected onListboxKeydown(event: KeyboardEvent) {
    const enabled = this.items().filter((item) => !item.hasAttribute('data-disabled'))
    const current = enabled.indexOf(event.target as HTMLElement)
    const moves: Record<string, HTMLElement | undefined> = {
      // No wrap, as in reka; from the list itself Down goes to the first and Up to the last.
      ArrowDown: enabled[current + 1],
      ArrowUp: current < 0 ? enabled.at(-1) : enabled[current - 1],
      Home: enabled[0],
      End: enabled.at(-1),
    }
    if (event.key in moves) {
      event.preventDefault()
      moves[event.key]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this.close()
    } else if (event.key === 'Tab') {
      event.preventDefault() // reka: the open list is not left with Tab
    } else if (isTypeahead(event) && !(event.key === ' ' && this.search === '')) {
      const match = this.typeahead(event.key)
      this.items()[this.options().findIndex((o) => o.value === match)]?.focus()
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const option = this.options()[this.items().indexOf(event.target as HTMLElement)]
      if (option) this.choose(option)
    }
  }

  protected hover(event: PointerEvent, option: SelectOption) {
    if (!option.disabled) (event.currentTarget as HTMLElement).focus({ preventScroll: true })
  }

  protected unhover() {
    this.listbox()?.focus({ preventScroll: true })
  }

  private listbox(): HTMLElement | undefined {
    return this.panel?.rootNodes.find((node): node is HTMLElement => node instanceof HTMLElement)
  }

  /** Every option element, in `options()` order. */
  private items(): HTMLElement[] {
    return [...(this.listbox()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
  }

  /** reka's typeahead: the search accumulates for a second, and repeating one letter cycles. */
  private typeahead(key: string): string | undefined {
    this.search += key
    clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => (this.search = ''), TYPEAHEAD_RESET_MS)
    const enabled = this.options().filter((option) => !option.disabled)
    const repeated = this.search.length > 1 && [...this.search].every((c) => c === this.search[0])
    const search = (repeated ? this.search[0] : this.search).toLowerCase()
    const start = Math.max(
      enabled.findIndex((option) => option.value === this.highlighted()),
      0,
    )
    let candidates = enabled.map((_, i) => enabled[(start + i) % enabled.length])
    // A single letter moves on from the current match instead of staying on it.
    if (search.length === 1) candidates = candidates.filter((o) => o.value !== this.highlighted())
    return candidates.find((option) => option.label.toLowerCase().startsWith(search))?.value
  }

  /**
   * Under the trigger, or above it when it fits better there (reka's popper flip). The two
   * custom properties keep select-field.ts's rules (min-width, max-height) verbatim.
   */
  private readonly position = () => {
    const listbox = this.listbox()
    if (!listbox) return
    const rect = this.trigger.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom
    const contentHeight = listbox.firstElementChild?.scrollHeight ?? 0
    const up = contentHeight > below && rect.top > below
    listbox.style.setProperty('--reka-select-trigger-width', `${rect.width}px`)
    listbox.style.setProperty(
      '--reka-select-content-available-height',
      `${up ? rect.top : below}px`,
    )
    listbox.style.left = `${rect.left}px`
    listbox.style.top = up ? 'auto' : `${rect.bottom}px`
    listbox.style.bottom = up ? `${window.innerHeight - rect.top}px` : 'auto'
  }

  /**
   * reka disables pointer events outside the open list: a press there (the trigger included)
   * only closes it, then focus returns to the trigger. Deferred past the press's own focus change.
   */
  private readonly onDocumentPointerdown = (event: PointerEvent) => {
    if (this.listbox()?.contains(event.target as Node)) return
    event.stopPropagation()
    swallowNextClick()
    this.close(false)
    setTimeout(() => this.trigger.focus({ preventScroll: true }))
  }

  private stopListening() {
    document.removeEventListener('pointerdown', this.onDocumentPointerdown, true)
    window.removeEventListener('scroll', this.position, true)
    window.removeEventListener('resize', this.position)
  }
}

function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey
}

/**
 * Cancels the click that ends an outside press. A press without one (a right-click, a touch
 * that scrolls) disarms when it ends: the click, if any, is dispatched right after `pointerup`.
 */
function swallowNextClick() {
  const done = new AbortController()
  const options = { capture: true, signal: done.signal }
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    done.abort()
  }
  document.addEventListener('click', swallow, options)
  document.addEventListener('pointerup', () => setTimeout(() => done.abort()), options)
  document.addEventListener('pointercancel', () => done.abort(), options)
}

function isTypeahead(event: KeyboardEvent): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey
}

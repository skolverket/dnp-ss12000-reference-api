// ReferencePicker — the ONE searchable reference picker (UC-X-01, REQ-VAL-02/03), ported from
// reference-picker.ts. Every reference field uses it, so a user never types a UUID.
//
// Behaviour (REQ-VAL-03 / REQ-UX-05), unchanged from Vue:
//   - options load ON OPEN (empty query = the source's unfiltered first page);
//   - typing is debounced 250 ms and guarded by a monotonic request id: a stale response is
//     DISCARDED, never written over a newer one;
//   - FREE-TYPING NEVER SETS A VALUE. The input is a filter; only selecting an option (or
//     clearing) emits a value;
//   - "load more" while the source reports a `pageToken`;
//   - zero options for an EMPTY query = the dependency-order empty state (prerequisite + create
//     link); zero options WITH a query = "no hits";
//   - a failed fetch reports via presentError (UC-X-05) and offers a retry in the dropdown;
//   - a SET value whose name is unknown shows its ID beside the input (UC-INF-22).
//
// Not @angular/aria (00 D4 named it): its combobox adds aria-haspopup/tabindex to the input,
// renders the popup where its ng-template sits and owns its own selection model, while the
// D2 contract needs reka's DOM (data-highlighted, data-state, aria-selected) and a value only
// selection may set. This is the APG editable combobox with list autocomplete, hand-written like
// kit/select-field: focus stays in the <input>, `aria-activedescendant` names the highlighted
// option, and the listbox is a `popover="manual"` (top layer, above dialogs) placed by script.
//
// USAGE (UC-INF-10): `source` must be a STABLE object whose identity changes ONLY when its scope
// changes — a field (`orgSource = organisationSource()`) or a `computed(() => groupSource(id()))`
// bound as `[source]="groupSrc()"`. Never build it inline in the template: a new identity
// DISCARDS everything the picker has cached and refetches.
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core'
import { RouterLink } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import { AppButton, FORM_FIELD } from '@/components/kit'
import { presentError } from '@/composables'
import { t } from '@/i18n'
import { PICKER_SEARCH_DEBOUNCE_MS, type PickerOption, type PickerSource } from './pickerSources'

let nextId = 0

@Component({
  selector: 'app-reference-picker',
  imports: [AppButton, RouterLink, LucideDynamicIcon],
  templateUrl: './reference-picker.html',
  styleUrl: './reference-picker.css',
})
export class ReferencePicker {
  protected readonly icons = icons
  /**
   * The selected id ('' = nothing). CONTROLLED, as Vue's v-model was: the picker emits
   * `valueChange` and shows what the parent binds back. (A `model()` would keep its own copy, so a
   * parent that resets the id inside its `(selected)` handler would leave the picker on the old id.)
   */
  readonly value = input('')
  readonly valueChange = output<string>()
  readonly source = input.required<PickerSource>()
  /** Name of an ALREADY-selected id. Pass a NAME or '', never the id itself (UC-INF-22). */
  readonly selectedLabel = input('')
  readonly placeholder = input<string>()
  readonly disabled = input(false, { transform: booleanAttribute })
  readonly invalid = input(false, { transform: booleanAttribute })
  /** These three land on the inner <input> (Vue's $attrs); each defaults to FORM_FIELD. */
  readonly id = input<string>()
  readonly describedBy = input<string>()
  readonly testid = input<string>()
  /** Emitted on selection (and with `null` on clear) for callers that need the name. */
  readonly selected = output<PickerOption | null>()

  protected readonly t = t
  protected readonly field = inject(FORM_FIELD, { optional: true })
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  private readonly injector = inject(Injector)
  private readonly inputRef = viewChild.required<ElementRef<HTMLInputElement>>('input')
  private readonly anchor = viewChild.required<ElementRef<HTMLElement>>('anchor')
  private readonly content = viewChild<ElementRef<HTMLElement>>('content')

  private readonly baseId = `reference-picker-${++nextId}`
  protected readonly contentId = `${this.baseId}-content`
  protected readonly unresolvedNoticeId = `${this.baseId}-unresolved`

  protected readonly open = signal(false)
  /** The search text. A FILTER only — it never becomes the value. */
  protected readonly query = signal('')
  protected readonly options = signal<PickerOption[]>([])
  protected readonly pageToken = signal<string | null>(null)
  protected readonly loading = signal(false)
  protected readonly loadingMore = signal(false)
  protected readonly failed = signal(false)
  /** Display label of the current selection (what the input shows when idle). */
  private readonly selectedText = signal('')
  /** The input's VISIBLE text (UC-INF-08). Kept in step with every keystroke, see onQueryInput. */
  protected readonly inputText = signal('')
  /** reka's highlighted option (`data-highlighted`), by option id. */
  protected readonly highlighted = signal<string | undefined>(undefined)
  /** True while the field is the user's (see showSelectedText). */
  private inputFocused = false

  protected readonly inputId = computed(() => this.id() ?? this.field?.fieldId())
  protected readonly inputTestid = computed(() => this.testid() ?? this.field?.testid())
  protected readonly ariaInvalid = computed(() =>
    this.invalid() || this.field?.invalid() ? 'true' : null,
  )

  /** UC-INF-22 — the id of a SET selection whose NAME is not known ('' otherwise). */
  protected readonly unresolvedId = computed(() =>
    this.value() && !this.selectedText() ? this.value() : '',
  )

  /** The caller's describedby ids MERGED with the unresolved notice, never overwritten. */
  protected readonly ariaDescribedBy = computed(() => {
    const ids = [
      this.describedBy() ?? this.field?.describedBy(),
      this.unresolvedId() ? this.unresolvedNoticeId : undefined,
    ].filter(Boolean)
    return ids.length > 0 ? ids.join(' ') : null
  })

  protected readonly activeDescendant = computed(() => {
    const index = this.options().findIndex((option) => option.id === this.highlighted())
    return index < 0 ? null : this.optionId(index)
  })

  /** The dependency-order empty state applies only to an EMPTY query (UC-X-01). */
  protected readonly emptyPrerequisite = computed(() =>
    this.query().trim() === '' ? this.source().emptyPrerequisite : undefined,
  )

  // Monotonic request id (REQ-UX-05): every response checks it is still the current one.
  private requestSeq = 0
  private currentRequestId = 0
  private debounceTimer?: ReturnType<typeof setTimeout>

  constructor() {
    // A parent that resolves the name late hands it over late (and this also seeds the first one).
    effect(() => {
      const next = this.selectedLabel()
      if (!next) return
      untracked(() => {
        this.selectedText.set(next)
        this.showSelectedText()
      })
    })
    // An externally cleared value clears the display too.
    watchChanges(this.value, (next) => {
      if (next) return
      this.selectedText.set('')
      this.showSelectedText()
    })
    watchChanges(this.source, () => this.onSourceChange())

    inject(DestroyRef).onDestroy(() => this.cancelPendingSearch())

    // The open listbox: shown in the top layer, closed by an outside pointer or focus (reka's
    // DismissableLayer), and kept beside the anchor while the page moves.
    afterRenderEffect((onCleanup) => {
      const content = this.content()?.nativeElement
      if (!content) return
      content.showPopover()
      document.addEventListener('pointerdown', this.onOutside, true)
      document.addEventListener('focusin', this.onOutside)
      window.addEventListener('scroll', this.position, true)
      window.addEventListener('resize', this.position)
      onCleanup(() => {
        document.removeEventListener('pointerdown', this.onOutside, true)
        document.removeEventListener('focusin', this.onOutside)
        window.removeEventListener('scroll', this.position, true)
        window.removeEventListener('resize', this.position)
      })
    })
    // Re-place it whenever its content changes height (reka's popper did the same).
    afterRenderEffect(() => {
      this.loading()
      this.failed()
      this.options()
      this.position()
    })
  }

  protected optionId(index: number): string {
    return `${this.baseId}-option-${index}`
  }

  /**
   * Put the selection's label in the input — unless the field is the user's. A label resolving
   * mid-keystroke must never clobber the query being typed, so while the input has FOCUS only
   * `selectedText` changes; the visible text catches up on blur, selection or close.
   */
  private showSelectedText() {
    if (!this.inputFocused) this.inputText.set(this.selectedText())
  }

  private cancelPendingSearch() {
    clearTimeout(this.debounceTimer)
    this.debounceTimer = undefined
  }

  /** Fetch the first page for the current query (open, retry and debounced search). */
  protected async fetchOptions() {
    const requestId = ++this.requestSeq
    this.currentRequestId = requestId
    this.loading.set(true)
    this.failed.set(false)
    this.highlighted.set(undefined)
    try {
      const page = await this.source().search(this.query())
      if (requestId !== this.currentRequestId) return
      this.options.set(page.options)
      this.pageToken.set(page.pageToken)
      // reka highlights the first option whenever options appear in an empty list.
      this.highlighted.set(page.options[0]?.id)
      // Resolve a preselected id's label from the page, which also retires the UC-INF-22 notice.
      if (this.value() && !this.selectedText()) {
        const match = page.options.find((option) => option.id === this.value())
        if (match) {
          this.selectedText.set(match.label)
          this.showSelectedText()
        }
      }
    } catch (error) {
      if (requestId !== this.currentRequestId) return
      this.failed.set(true)
      this.options.set([])
      this.pageToken.set(null)
      presentError(error)
    } finally {
      if (requestId === this.currentRequestId) this.loading.set(false)
    }
  }

  /**
   * Append the next page. A failure keeps the loaded options (the toast reports it). It CAPTURES
   * the current request id — it is page N+1 of that request — so once a newer search replaced
   * the list, its page or rejection is dropped silently (UC-INF-06).
   */
  protected async loadMore() {
    const token = this.pageToken()
    if (!token || this.loadingMore()) return
    const requestId = this.currentRequestId
    this.loadingMore.set(true)
    try {
      const page = await this.source().search(this.query(), token)
      if (requestId !== this.currentRequestId) return
      // A source that narrows client-side can meet a record again on a later page.
      this.options.update((options) => [
        ...options,
        ...page.options.filter((next) => !options.some((option) => option.id === next.id)),
      ])
      this.pageToken.set(page.pageToken)
    } catch (error) {
      if (requestId !== this.currentRequestId) return
      presentError(error)
    } finally {
      this.loadingMore.set(false)
    }
  }

  /**
   * UC-INF-10 — a new source invalidates everything held for the old one. The id bump is what
   * silences an in-flight request while CLOSED (nothing else supersedes it); cancelling the
   * debounce stops a duplicate fetch while OPEN; `loading = false` finishes the bookkeeping the
   * bump took over. options/pageToken/failed are defence in depth: no test can see them, keep
   * them anyway. The query and the picked value are deliberately NOT reset (the parent decides).
   */
  private onSourceChange() {
    this.currentRequestId = ++this.requestSeq
    this.cancelPendingSearch()
    this.options.set([])
    this.pageToken.set(null)
    this.failed.set(false)
    this.loading.set(false)
    // Only an OPEN dropdown shows a list that needs replacing; opening refetches anyway.
    if (this.open()) void this.fetchOptions()
  }

  /** Opening always (re)loads the first page for the current query, and focuses the input. */
  protected show() {
    if (this.disabled() || this.open()) return
    this.open.set(true)
    this.cancelPendingSearch()
    void this.fetchOptions()
    this.inputRef().nativeElement.focus()
  }

  /** Closing resets the filter and puts the selection's label back (reka's reset-on-close). */
  private close() {
    if (!this.open()) return
    this.open.set(false)
    this.highlighted.set(undefined)
    this.cancelPendingSearch()
    this.query.set('')
    this.inputText.set(this.selectedText())
  }

  protected toggle() {
    if (this.open()) this.close()
    else this.show()
  }

  /** Typing: update the filter and re-query once the input settles. Typing also opens. */
  protected onQueryInput(event: Event) {
    const text = (event.target as HTMLInputElement).value
    this.inputText.set(text)
    this.query.set(text)
    this.cancelPendingSearch()
    // Opening fetches at once with this query, as reka's open + Vue's open watcher did.
    if (!this.open()) {
      this.show()
      return
    }
    // The rows on screen answer the PREVIOUS text until the debounced search lands, so none
    // of them may stay armed for Enter.
    this.highlighted.set(undefined)
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined
      void this.fetchOptions()
    }, PICKER_SEARCH_DEBOUNCE_MS)
  }

  protected onInputFocus() {
    this.inputFocused = true
  }

  /** Leaving the field hands it back: a label that resolved while typing becomes visible now. */
  protected onInputBlur() {
    this.inputFocused = false
    this.showSelectedText()
  }

  /** reka's ComboboxInput/ListboxFilter keys. Focus never leaves the input (activedescendant). */
  protected onInputKeydown(event: KeyboardEvent) {
    if (event.isComposing) return // IME candidate navigation
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (this.open()) this.move(event.key === 'ArrowDown' ? 'next' : 'prev')
      else this.show()
    } else if ((event.key === 'Home' || event.key === 'End') && this.open()) {
      event.preventDefault()
      this.move(event.key === 'Home' ? 'first' : 'last')
    } else if (event.key === 'Enter' && !(event.ctrlKey || event.metaKey || event.altKey)) {
      // Closed: Enter goes on to submit the form. Open: Enter belongs to the list, also when
      // nothing is highlighted yet (a search is pending) — it must not save the form instead.
      if (!this.open()) return
      event.preventDefault()
      event.stopPropagation()
      const option = this.options().find((candidate) => candidate.id === this.highlighted())
      if (option) this.select(option)
    }
  }

  /** Escape anywhere in the picker closes an open list, and only the list (not a host dialog). */
  protected onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !this.open()) return
    event.preventDefault()
    this.close()
  }

  /** No wrap, as in reka; with nothing highlighted Down starts at the top and Up at the bottom. */
  private move(intent: 'first' | 'last' | 'next' | 'prev') {
    const options = this.options()
    if (this.loading() || this.failed()) return
    const current = options.findIndex((option) => option.id === this.highlighted())
    const step = intent === 'next' ? 1 : -1
    const index =
      intent === 'first'
        ? 0
        : intent === 'last' || (current < 0 && intent === 'prev')
          ? options.length - 1
          : current < 0
            ? 0
            : current + step
    const option = options[index]
    if (!option) return
    this.highlighted.set(option.id)
    this.host.querySelector(`#${this.optionId(index)}`)?.scrollIntoView({ block: 'nearest' })
  }

  /** The ONLY path that sets a value: an option was chosen from the list. */
  protected select(option: PickerOption) {
    if (option.id !== this.value()) this.valueChange.emit(option.id)
    this.selectedText.set(option.label)
    this.inputText.set(option.label)
    this.selected.emit(option)
    this.close()
    // An "add a row" parent resets the value to '' inside its (selected) handler. '' to '' is
    // no change, so the watcher in the constructor never runs: once the parent has answered,
    // an empty value empties the field for the next pick.
    afterNextRender(
      () => {
        if (this.value()) return
        this.selectedText.set('')
        this.inputText.set('')
      },
      { injector: this.injector },
    )
  }

  protected clearSelection() {
    this.valueChange.emit('')
    this.selectedText.set('')
    this.inputText.set('')
    this.query.set('')
    this.selected.emit(null)
  }

  private readonly onOutside = (event: Event) => {
    const target = event.target as Node
    // A <label> tied to the input forwards its click to it: not "outside" (as in reka).
    const control = target instanceof Element ? target.closest('label')?.control : null
    if (this.host.contains(target) || (control && this.host.contains(control))) return
    this.close()
  }

  /**
   * Under the anchor, or above it when it fits better there (reka's popper flip). The two custom
   * properties keep reference-picker.ts's min-width / max-height rules verbatim.
   */
  private readonly position = () => {
    const content = this.content()?.nativeElement
    if (!content) return
    const rect = this.anchor().nativeElement.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom
    const up = (content.firstElementChild?.scrollHeight ?? 0) > below && rect.top > below
    content.style.setProperty('--reka-combobox-trigger-width', `${rect.width}px`)
    content.style.setProperty(
      '--reka-combobox-content-available-height',
      `${up ? rect.top : below}px`,
    )
    content.style.left = `${rect.left}px`
    content.style.top = up ? 'auto' : `${rect.bottom}px`
    content.style.bottom = up ? `${window.innerHeight - rect.top}px` : 'auto'
  }
}

/** Vue's lazy `watch`: `fn` runs when `source` CHANGES, not for its first value. */
function watchChanges<T>(source: () => T, fn: (next: T) => void) {
  let first = true
  effect(() => {
    const next = source()
    if (first) {
      first = false
      return
    }
    untracked(() => fn(next))
  })
}

import { Component } from '@angular/core'
import { type ComponentFixture } from '@angular/core/testing'
import { provideRouter } from '@angular/router'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import {
  duties,
  groups,
  organisations,
  persons,
  type Duty,
  type Group,
  type ListResponse,
  type Organisation,
  type Person,
} from '@/api'
import { FormField, useToast } from '@/components/kit'
import { useMultiReferenceEditor } from '@/composables'
import { mountWithI18n, settle } from '../../testing/mountWithI18n'
import { ReferencePicker } from './reference-picker'
import {
  organisationSource,
  personSource,
  groupSource,
  dutySource,
  PICKER_SEARCH_DEBOUNCE_MS,
  PICKER_PAGE_SIZE,
  type PickerOption,
  type PickerSource,
} from './pickerSources'
import { clearToasts } from '../../testing/helpers'

// The API clients are SPIED (vi.mock of '@/api' is silently ignored here, 05 §3); presentError
// stays real (it just pushes a toast), so the failure path is exercised end to end.
let orgListMock: MockInstance<typeof organisations.list>
let personListMock: MockInstance<typeof persons.list>
let personLookupMock: MockInstance<typeof persons.lookup>
let groupListMock: MockInstance<typeof groups.list>
let dutyListMock: MockInstance<typeof duties.list>

// A raw personnummer that must NEVER reach the DOM (REQ-UX-09).
const RAW_CIVIC = '197508121234'

function org(id: string, displayName: string, schoolUnitCode: string): Organisation {
  return { id, displayName, schoolUnitCode }
}
function person(id: string, givenName: string, familyName: string): Person {
  return {
    id,
    givenName,
    familyName,
    eduPersonPrincipalNames: [`${givenName.toLowerCase()}@skola.se`],
    civicNo: { value: RAW_CIVIC, nationality: 'SE' },
  }
}
function page<T>(data: T[], pageToken: string | null = null): ListResponse<T> {
  return { data, pageToken }
}

@Component({ template: '' })
class Stub {}

/** The mounted picker plus what it emitted (Vue's `wrapper.emitted`). */
class W {
  readonly valueChanges: string[] = []
  readonly selections: (PickerOption | null)[] = []

  constructor(readonly fixture: ComponentFixture<ReferencePicker>) {
    // Bound back, as every real parent does (`[value]` + `(valueChange)`): the picker is
    // CONTROLLED and shows what the parent holds, so a pick nobody keeps leaves it empty.
    fixture.componentInstance.valueChange.subscribe((value) => {
      this.valueChanges.push(value)
      fixture.componentRef.setInput('value', value)
    })
    fixture.componentInstance.selected.subscribe((option) => this.selections.push(option))
  }

  get el(): HTMLElement {
    return this.fixture.nativeElement as HTMLElement
  }

  find<T extends Element = HTMLElement>(selector: string): T | null {
    return this.el.querySelector<T>(selector)
  }

  findAll(selector: string): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>(selector)]
  }

  text(): string {
    return (this.el.textContent ?? '').trim()
  }

  /** Vue's `setProps`. */
  async setInputs(inputs: Record<string, unknown>) {
    for (const [name, value] of Object.entries(inputs)) {
      this.fixture.componentRef.setInput(name, value)
    }
    await settle(this.fixture)
  }
}

/** Vue prop names → the Angular inputs (`modelValue` → `value`, `aria-describedby` → `describedBy`). */
async function mountPicker(source: PickerSource, props: Record<string, unknown> = {}) {
  const { modelValue, 'aria-describedby': describedBy, ...rest } = props
  const fixture = await mountWithI18n(ReferencePicker, {
    inputs: {
      source,
      value: modelValue ?? '',
      ...(describedBy === undefined ? {} : { describedBy }),
      ...rest,
    },
    providers: [
      provideRouter([
        { path: '', component: Stub },
        { path: 'organisations/new', component: Stub },
        { path: 'persons/new', component: Stub },
        { path: 'groups', component: Stub },
        { path: 'duties', component: Stub },
      ]),
    ],
  })
  return new W(fixture)
}

/** Open the dropdown the way a user does — via the trigger button. */
async function open(wrapper: W) {
  wrapper.find('.reference-picker__trigger')!.click()
  await settle(wrapper.fixture)
}

/** Type into the filter input (does NOT advance the debounce). */
async function type(wrapper: W, text: string) {
  const input = inputEl(wrapper)
  input.value = text
  input.dispatchEvent(new Event('input'))
  await settle(wrapper.fixture)
}

/** Let the 250 ms search debounce elapse and the request settle. */
async function settleDebounce(wrapper: W) {
  await vi.advanceTimersByTimeAsync(PICKER_SEARCH_DEBOUNCE_MS)
  await settle(wrapper.fixture)
}

function items(wrapper: W) {
  return wrapper.findAll('.reference-picker__item')
}

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').trim()
}

/**
 * The REAL input element the user reads. UC-INF-08: asserting the input or the component's
 * internal state is NOT enough — internal state and rendered text can disagree.
 */
function inputEl(wrapper: W) {
  return wrapper.find<HTMLInputElement>('input')!
}

beforeEach(() => {
  vi.useFakeTimers()
  // An unmocked call fails like Vue's reset mock did (it answered `undefined`).
  orgListMock = vi.spyOn(organisations, 'list').mockRejectedValue(new Error('unmocked'))
  personListMock = vi.spyOn(persons, 'list').mockRejectedValue(new Error('unmocked'))
  // The duty source's per-page name resolution; an EMPTY answer leaves each row on its
  // embedded name or its role, which is what the older duty tests below assume.
  personLookupMock = vi.spyOn(persons, 'lookup').mockResolvedValue(page([]))
  groupListMock = vi.spyOn(groups, 'list').mockRejectedValue(new Error('unmocked'))
  dutyListMock = vi.spyOn(duties, 'list').mockRejectedValue(new Error('unmocked'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ReferencePicker (UC-X-01, REQ-VAL-03) — loading options', () => {
  it('fetches the unfiltered first page on open and renders label + disambiguator', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource())

    // Nothing is fetched before the picker is opened.
    expect(orgListMock).not.toHaveBeenCalled()

    await open(wrapper)

    expect(orgListMock).toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE })
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0].querySelector('.reference-picker__label'))).toBe('Vasa skola')
    expect(text(items(wrapper)[0].querySelector('.reference-picker__disambiguator'))).toBe('SU-1')
  })

  it('appends the next page via "Hämta fler" (pageToken passthrough, no filters)', async () => {
    orgListMock.mockResolvedValueOnce(page([org('org-1', 'Vasa skola', 'SU-1')], 'tok-1'))
    orgListMock.mockResolvedValueOnce(page([org('org-2', 'Nobel', 'SU-2')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    expect(items(wrapper)).toHaveLength(1)
    wrapper.find('.reference-picker__more')!.click()
    await settle(wrapper.fixture)

    // A token-bearing fetch sends ONLY the token (the gateway 400s token+filters).
    expect(orgListMock).toHaveBeenLastCalledWith({ pageToken: 'tok-1' })
    expect(items(wrapper)).toHaveLength(2)
    expect(text(items(wrapper)[1])).toContain('Nobel')
    // Exhausted → the load-more affordance is gone.
    expect(wrapper.find('.reference-picker__more')).toBeNull()
  })
})

describe('ReferencePicker (REQ-UX-05) — debounced, standard-param search', () => {
  it('debounces 250 ms, then queries persons with nameContains', async () => {
    personListMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const wrapper = await mountPicker(personSource())
    await open(wrapper)
    expect(personListMock).toHaveBeenCalledTimes(1)

    await type(wrapper, 'Anna')
    // Still nothing just before the debounce elapses.
    await vi.advanceTimersByTimeAsync(PICKER_SEARCH_DEBOUNCE_MS - 1)
    await settle(wrapper.fixture)
    expect(personListMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await settle(wrapper.fixture)
    expect(personListMock).toHaveBeenCalledTimes(2)
    expect(personListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      nameContains: 'Anna',
    })
  })

  it('maps a digits query to civicNo (§7.1)', async () => {
    personListMock.mockResolvedValue(page([]))
    const wrapper = await mountPicker(personSource())
    await open(wrapper)
    await type(wrapper, '19750812')
    await settleDebounce(wrapper)

    expect(personListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      civicNo: '19750812',
    })
  })

  it('maps an @ query to eduPersonPrincipalName (§7.1)', async () => {
    personListMock.mockResolvedValue(page([]))
    const wrapper = await mountPicker(personSource())
    await open(wrapper)
    await type(wrapper, 'anna@skola.se')
    await settleDebounce(wrapper)

    expect(personListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      eduPersonPrincipalName: 'anna@skola.se',
    })
  })

  it('queries organisations with schoolUnitCode[] and unions the client-side name match', async () => {
    // Call 1: the unfiltered first page (also used for the displayName narrow).
    orgListMock.mockResolvedValueOnce(
      page([org('org-1', 'Vasa skola', 'SU-1'), org('org-2', 'Nobelskolan', 'SU-2')]),
    )
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // Call 2 (unfiltered refetch) + call 3 (the server-side schoolUnitCode match).
    orgListMock.mockResolvedValueOnce(
      page([org('org-1', 'Vasa skola', 'SU-1'), org('org-2', 'Nobelskolan', 'SU-2')]),
    )
    orgListMock.mockResolvedValueOnce(page([org('org-2', 'Nobelskolan', 'SU-2')]))
    await type(wrapper, 'SU-2')
    await settleDebounce(wrapper)

    expect(orgListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      schoolUnitCode: ['SU-2'],
    })
    // The server match comes first and is not duplicated by the client narrow.
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('Nobelskolan')
  })

  // `displayName` is a declared but NOT-required property of organisation.schema.json, so the
  // picker can be handed a nameless organisation; without the `?? ''` in pickerSources.ts the
  // FIRST such row throws and takes the whole dropdown down with it.
  it('renders a nameless organisation as a blank label (never "undefined") and does not throw', async () => {
    const nameless = { id: 'org-2', schoolUnitCode: 'SU-2' } as unknown as Organisation
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1'), nameless]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // Both options rendered — the dropdown survived the nameless row.
    expect(items(wrapper)).toHaveLength(2)
    // Deliberately BLANK, not a placeholder. The disambiguator still identifies the row by
    // its schema-required schoolUnitCode.
    expect(text(items(wrapper)[1].querySelector('.reference-picker__label'))).toBe('')
    expect(text(items(wrapper)[1].querySelector('.reference-picker__disambiguator'))).toBe('SU-2')
    expect(wrapper.text()).not.toContain('undefined')
  })

  it('narrows by name past a nameless organisation instead of throwing', async () => {
    const nameless = { id: 'org-2', schoolUnitCode: 'SU-2' } as unknown as Organisation
    orgListMock.mockResolvedValueOnce(page([org('org-1', 'Vasa skola', 'SU-1'), nameless]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // The unfiltered refetch (which the name narrow runs over), then the code match.
    orgListMock.mockResolvedValueOnce(page([org('org-1', 'Vasa skola', 'SU-1'), nameless]))
    orgListMock.mockResolvedValueOnce(page([]))
    await type(wrapper, 'Vasa')
    await settleDebounce(wrapper)

    // The nameless row simply never matches a NAME query; the named one does.
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('Vasa skola')
  })

  it('discards an out-of-order (stale) response', async () => {
    const resolvers: ((value: ListResponse<Person>) => void)[] = []
    personListMock.mockImplementation(
      () => new Promise<ListResponse<Person>>((resolve) => resolvers.push(resolve)),
    )
    const wrapper = await mountPicker(personSource())
    await open(wrapper)

    // The open fetch settles with the unfiltered page.
    resolvers[0](page([person('p0', 'Ola', 'Olsson')]))
    await settle(wrapper.fixture)

    await type(wrapper, 'a')
    await settleDebounce(wrapper)
    await type(wrapper, 'ab')
    await settleDebounce(wrapper)
    expect(resolvers).toHaveLength(3)

    // The NEWEST request answers first…
    resolvers[2](page([person('p2', 'Bea', 'Berg')]))
    await settle(wrapper.fixture)
    // …then the older, slower one — which must be dropped.
    resolvers[1](page([person('p1', 'Stale', 'Response')]))
    await settle(wrapper.fixture)

    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('Bea Berg')
    expect(wrapper.text()).not.toContain('Stale')
  })
})

describe('ReferencePicker (REQ-VAL-02) — only selecting sets a value', () => {
  it('selecting an option sets the model and emits `selected` with the label', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    items(wrapper)[0].click()
    await settle(wrapper.fixture)

    expect(wrapper.valueChanges.at(-1)).toBe('org-1')
    expect(wrapper.selections.at(-1)).toEqual({
      id: 'org-1',
      label: 'Vasa skola',
      disambiguator: 'SU-1',
    })
  })

  it('free-typing never sets a value (the input is a filter, not the value)', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // Type a plausible id AND a name — neither may become the model value.
    await type(wrapper, '11111111-2222-4333-8444-555555555555')
    await settleDebounce(wrapper)
    await type(wrapper, 'Vasa skola')
    await settleDebounce(wrapper)

    expect(wrapper.valueChanges).toEqual([])
    expect(wrapper.selections).toEqual([])
  })

  it('clears the selection', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: 'Vasa skola',
    })

    expect(inputEl(wrapper).value).toBe('Vasa skola')
    wrapper.find('.reference-picker__clear')!.click()
    await settle(wrapper.fixture)

    expect(wrapper.valueChanges.at(-1)).toBe('')
    expect(wrapper.selections.at(-1)).toBeNull()
  })
})

// UC-INF-08. Every assertion here reads `inputEl(...).value` — the text the user actually sees.
describe('ReferencePicker (UC-INF-08) — selectedLabel arriving at any time', () => {
  it('renders a selectedLabel that arrives AFTER mount', async () => {
    // The duty shape (REQ-BE-02 deferred): the id is bound immediately, the name
    // comes from a batch lookup that settles after the first render.
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })
    expect(inputEl(wrapper).value).toBe('')

    await wrapper.setInputs({ selectedLabel: 'Vasa skola' })

    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  // pickerSources' `organisationOption` keeps `label: string` for a record whose `displayName`
  // the schema does not require; this pins that the input stays EMPTY rather than growing a
  // placeholder or "undefined".
  it('resolves a preselected NAMELESS organisation to an empty input, never "undefined"', async () => {
    const nameless = { id: 'org-2', schoolUnitCode: 'SU-2' } as unknown as Organisation
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1'), nameless]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-2',
      selectedLabel: '',
    })

    await open(wrapper)

    expect(inputEl(wrapper).value).toBe('')
    expect(inputEl(wrapper).value).not.toContain('undefined')
  })

  it('renders a selectedLabel that is already present at mount', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: 'Vasa skola',
    })

    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  it('follows a selectedLabel that REPLACES an earlier one', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: 'Vasa skola',
    })

    await wrapper.setInputs({ selectedLabel: 'Vasaskolan' })

    expect(inputEl(wrapper).value).toBe('Vasaskolan')
  })

  it('does NOT clobber text the user is typing (the label waits for the field to lose focus)', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })
    await open(wrapper)
    // The user is in the field with their own filter text (opening focuses the input;
    // focusing again is a no-op and makes the precondition explicit).
    inputEl(wrapper).focus()
    await type(wrapper, 'Nobel')
    expect(document.activeElement).toBe(inputEl(wrapper))

    await wrapper.setInputs({ selectedLabel: 'Vasa skola' })

    expect(inputEl(wrapper).value).toBe('Nobel')

    // Once the field is no longer the user's, the resolved label lands.
    inputEl(wrapper).blur()
    await wrapper.setInputs({ selectedLabel: 'Vasa skola II' })

    expect(inputEl(wrapper).value).toBe('Vasa skola II')
  })

  it('keeps selection as the ONLY way to set a value, and shows the picked label', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // Free-typing a well-formed UUID must set NOTHING (REQ-VAL-02).
    await type(wrapper, '11111111-2222-4333-8444-555555555555')
    await settleDebounce(wrapper)
    expect(wrapper.valueChanges).toEqual([])

    items(wrapper)[0].click()
    await settle(wrapper.fixture)

    expect(wrapper.valueChanges.at(-1)).toBe('org-1')
    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  it('clears both the model and the visible text', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: 'Vasa skola',
    })
    expect(inputEl(wrapper).value).toBe('Vasa skola')

    wrapper.find('.reference-picker__clear')!.click()
    await settle(wrapper.fixture)

    expect(wrapper.valueChanges.at(-1)).toBe('')
    expect(inputEl(wrapper).value).toBe('')
  })
})

describe('ReferencePicker (UC-X-01) — empty & failure states', () => {
  it('zero options with an EMPTY query shows the dependency-order prerequisite + create link', async () => {
    orgListMock.mockResolvedValue(page([]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    expect(wrapper.text()).toContain('Skapa en skolenhet först.')
    const link = wrapper.find('.reference-picker__link')
    expect(text(link)).toBe('Skapa skolenhet')
    expect(link?.getAttribute('href')).toBe('/organisations/new')
    expect(wrapper.text()).not.toContain('Inga träffar')
  })

  it('zero options WITH a query shows a plain "Inga träffar"', async () => {
    orgListMock.mockResolvedValue(page([]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    await type(wrapper, 'finns inte')
    await settleDebounce(wrapper)

    expect(wrapper.text()).toContain('Inga träffar')
    expect(wrapper.text()).not.toContain('Skapa en skolenhet först.')
  })

  it('a fetch failure shows the error toast plus an in-dropdown retry that re-fetches', async () => {
    orgListMock.mockRejectedValueOnce(new Error('boom'))
    orgListMock.mockResolvedValueOnce(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    expect(wrapper.text()).toContain('Kunde inte hämta alternativ.')
    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(true)

    wrapper.find('.reference-picker__retry')!.click()
    await settle(wrapper.fixture)

    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('Vasa skola')
    expect(wrapper.text()).not.toContain('Kunde inte hämta alternativ.')
  })
})

describe('ReferencePicker (REQ-UX-09) — sensitive data in options', () => {
  it('shows the MASKED civicNo as the person disambiguator; the raw value never renders', async () => {
    personListMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const wrapper = await mountPicker(personSource())
    await open(wrapper)

    expect(text(items(wrapper)[0].querySelector('.reference-picker__label'))).toBe('Anna Andersson')
    expect(text(items(wrapper)[0].querySelector('.reference-picker__disambiguator'))).toBe(
      '19750812-••••',
    )
    expect(document.body.innerHTML).not.toContain(RAW_CIVIC)
  })
})

// UC-INF-22. A set value with no resolvable label must never render as an empty control. Every
// assertion checks BOTH directions: present when it applies and ABSENT when it does not.
describe('ReferencePicker (UC-INF-22) — a set value never renders as an empty control', () => {
  it('renders the ID of a set value whose name is unknown, outside the input', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })

    const unresolved = wrapper.find('.reference-picker__unresolved')
    expect(unresolved).not.toBeNull()
    expect(text(wrapper.find('.reference-picker__unresolved-id'))).toBe('org-1')
    // The notice states the ambiguity; it never claims the reference was "not found".
    expect(text(unresolved)).toContain('Ett värde är valt')
    expect(text(unresolved)).not.toContain('hittades inte')
    // REQ-VAL-02: the id is shown but NEVER inside the input.
    expect(inputEl(wrapper).value).toBe('')
  })

  it('shows NOTHING of the kind for a genuinely empty picker (the states differ)', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: '',
      selectedLabel: '',
    })

    expect(wrapper.find('.reference-picker__unresolved')).toBeNull()
    expect(wrapper.find('.reference-picker__unresolved-id')).toBeNull()
    expect(inputEl(wrapper).value).toBe('')
    // The only other "something is selected" marker must agree with the notice.
    expect(wrapper.find('.reference-picker__clear')).toBeNull()
  })

  it('never shows it when the caller supplied a label at mount', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: 'Vasa skola',
    })

    expect(wrapper.find('.reference-picker__unresolved')).toBeNull()
    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  it('retires it when a selectedLabel arrives LATE (the duty batch-lookup shape)', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })
    expect(wrapper.find('.reference-picker__unresolved')).not.toBeNull()

    await wrapper.setInputs({ selectedLabel: 'Vasa skola' })

    expect(wrapper.find('.reference-picker__unresolved')).toBeNull()
    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  it('retires it when the label resolves from the first fetched page', async () => {
    orgListMock.mockResolvedValue(page([org('org-1', 'Vasa skola', 'SU-1')]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })
    expect(wrapper.find('.reference-picker__unresolved')).not.toBeNull()

    await open(wrapper)

    expect(wrapper.find('.reference-picker__unresolved')).toBeNull()
    // Opening focuses the input, so the resolved name lands in the visible text when the
    // field stops being the user's (UC-INF-08's rule, unchanged).
    inputEl(wrapper).blur()
    await settle(wrapper.fixture)
    expect(inputEl(wrapper).value).toBe('Vasa skola')
  })

  it('keeps it while the id is NOT in the fetched page (the dangling / out-of-page case)', async () => {
    orgListMock.mockResolvedValue(page([org('org-2', 'Nobelskolan', 'SU-2')]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })

    await open(wrapper)

    expect(text(wrapper.find('.reference-picker__unresolved-id'))).toBe('org-1')
  })

  it('exposes only the ID — no civicNo, masked or raw (REQ-UX-09)', async () => {
    // A person the fetched page does NOT contain, so the notice stays, while the page
    // it does contain renders its option row — both in the DOM at the same time.
    personListMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const wrapper = await mountPicker(personSource(), {
      modelValue: 'p9',
      selectedLabel: '',
    })
    await open(wrapper)

    const notice = wrapper.find('.reference-picker__unresolved')
    expect(text(notice)).toContain('p9')
    // An entity id may be shown; a civicNo may not — not even the masked disambiguator.
    expect(text(notice)).not.toContain('19750812')
    expect(document.body.innerHTML).not.toContain(RAW_CIVIC)
    // The masked form still renders where it always did, so this proves the ABSENCE
    // above is not merely an empty dropdown.
    expect(text(items(wrapper)[0].querySelector('.reference-picker__disambiguator'))).toBe(
      '19750812-••••',
    )
  })

  it('showing the id does NOT make the input a way to enter one (REQ-VAL-02)', async () => {
    // Nothing resolves, so the picker stays in the unresolved state throughout.
    orgListMock.mockResolvedValue(page([]))
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
    })
    await open(wrapper)

    // Type a well-formed UUID, then "paste" a different one over it.
    await type(wrapper, '11111111-2222-4333-8444-555555555555')
    await settleDebounce(wrapper)
    await type(wrapper, '99999999-8888-4777-8666-555555555555')
    await settleDebounce(wrapper)

    expect(wrapper.valueChanges).toEqual([])
    expect(wrapper.selections).toEqual([])
    // The filter text is the user's; the notice still reports the ACTUAL value.
    expect(text(wrapper.find('.reference-picker__unresolved-id'))).toBe('org-1')
  })

  it('describes the input with the notice, keeping the caller own describedby ids', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'org-1',
      selectedLabel: '',
      'aria-describedby': 'field-1-helper',
    })

    const noticeId = wrapper.find('.reference-picker__unresolved')?.getAttribute('id')
    expect(noticeId).toBeTruthy()
    const describedBy = inputEl(wrapper).getAttribute('aria-describedby')
    expect(describedBy).toContain('field-1-helper')
    expect(describedBy).toContain(noticeId)

    // Resolved → the notice is gone and only the caller's ids remain.
    await wrapper.setInputs({ selectedLabel: 'Vasa skola' })
    expect(inputEl(wrapper).getAttribute('aria-describedby')).toBe('field-1-helper')
  })
})

// UC-INF-22 (defect 2). `loadMore` CAPTURES the current request id (it is page N+1 of that
// request), so an append a newer search superseded must not toast.
describe('ReferencePicker (UC-INF-06) — a superseded page-append is silent', () => {
  function hasErrorToast() {
    return useToast()
      .toasts()
      .some((toast) => toast.variant === 'error')
  }

  it('does NOT toast an append rejection that a newer search superseded', async () => {
    const settlers: { resolve: (value: ListResponse<Organisation>) => void; reject: () => void }[] =
      []
    orgListMock.mockImplementation(
      () =>
        new Promise<ListResponse<Organisation>>((resolve, reject) => {
          settlers.push({ resolve, reject: () => reject(new Error('append boom')) })
        }),
    )
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    // Request 1 — the unfiltered first page, with more to come.
    settlers[0].resolve(page([org('org-1', 'Vasa skola', 'SU-1')], 'tok-1'))
    await settle(wrapper.fixture)
    wrapper.find('.reference-picker__more')!.click()
    await settle(wrapper.fixture)
    expect(settlers).toHaveLength(2)
    clearToasts()

    // The user types: request 2 starts and SUPERSEDES request 1 (and its append).
    await type(wrapper, 'Nobel')
    await settleDebounce(wrapper)
    expect(settlers.length).toBeGreaterThan(2)

    // Only now does the abandoned append fail.
    settlers[1].reject()
    await settle(wrapper.fixture)

    expect(hasErrorToast()).toBe(false)
  })

  it('still toasts an append rejection that is CURRENT, and keeps the loaded options', async () => {
    orgListMock.mockResolvedValueOnce(page([org('org-1', 'Vasa skola', 'SU-1')], 'tok-1'))
    orgListMock.mockRejectedValueOnce(new Error('append boom'))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    clearToasts()

    wrapper.find('.reference-picker__more')!.click()
    await settle(wrapper.fixture)

    expect(hasErrorToast()).toBe(true)
    expect(items(wrapper)).toHaveLength(1)
  })
})

describe('ReferencePicker (UC-X-01) — scoped-style plumbing (C8)', () => {
  /*
   * Re-expressed (00 D12): Vue's `data-v-*` scope ids and `:deep()` do not exist here. The
   * risk they guarded is the same — the dropdown panel shipping transparent because its
   * scoped rules could not match. Angular's emulated encapsulation scopes rules with an
   * `_ngcontent-*` attribute, so the panel elements must carry the component's attribute,
   * and the compiled stylesheet must target them with it. jsdom applies NO CSS: this proves
   * the selectors CAN match, not that the panel is opaque.
   */
  const scopeIds = (el: Element) =>
    el.getAttributeNames().filter((name) => name.startsWith('_ngcontent-'))

  /** The scope attribute the component's rules are compiled with. */
  function componentScopeId(wrapper: W) {
    const ids = scopeIds(wrapper.find('.reference-picker__anchor')!)
    expect(ids).toHaveLength(1)
    return ids[0]
  }

  it('keeps a scoped ANCESTOR above the panel reka renders, so :deep() resolves', async () => {
    orgListMock.mockResolvedValue(page([org('o1', 'Skolan', '12345678')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    const scopeId = componentScopeId(wrapper)
    const styles = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n')

    for (const selector of ['.reference-picker__content', '.reference-picker__viewport']) {
      // Both panel elements exist (a rename would fail here), rendered by this component's own
      // template, so they carry its scope attribute and its plain rules reach them…
      expect(scopeIds(wrapper.find(selector)!)).toEqual([scopeId])
      expect(wrapper.find(selector)!.closest(`[${scopeId}]`)).not.toBeNull()
      // …and the rule really is compiled against that attribute.
      expect(styles).toContain(`${selector}[${scopeId}]`)
    }
  })

  // The mirror of the above: the option rows are emitted by this component's own template.
  it('keeps the scope id on the option rows it renders itself', async () => {
    orgListMock.mockResolvedValue(page([org('o1', 'Skolan', '12345678')]))
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)

    const scopeId = componentScopeId(wrapper)
    for (const selector of ['.reference-picker__item', '.reference-picker__label']) {
      expect(scopeIds(wrapper.find(selector)!)).toEqual([scopeId])
    }
  })
})

// ---------------------------------------------------------------------------
// UC-INF-10 — THE REACTIVE-SOURCE CONTRACT. A source whose identity changes when its SCOPE
// changes is allowed, on the condition that a change DISCARDS everything held for the previous
// source. Whether a source change refetches depends on the dropdown being OPEN; the closed-case
// rejection test is the only one that isolates the request-id bump.
// ---------------------------------------------------------------------------
describe('ReferencePicker (UC-INF-10) — a changed source discards what it cached', () => {
  function grp(id: string, displayName: string): Group {
    return { id, displayName, groupType: 'Klass', organisation: { id: 'org-x' } }
  }

  /** A `groups.list` mock whose promises are settled by hand, in call order. */
  function deferredGroupList() {
    const resolvers: ((value: ListResponse<Group>) => void)[] = []
    groupListMock.mockImplementation(
      () => new Promise<ListResponse<Group>>((resolve) => resolvers.push(resolve)),
    )
    return resolvers
  }

  it('drops the previous scope OPTIONS immediately, not merely when the new page lands', async () => {
    const resolvers = deferredGroupList()
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)

    // PRECONDITION: organisation 1's groups really are on screen, and really were fetched
    // WITH the scope — so the assertions below are about a list that existed.
    resolvers[0](page([grp('g1', '7A')]))
    await settle(wrapper.fixture)
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('7A')
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
    })

    // The scope changes. The new page has NOT arrived yet.
    await wrapper.setInputs({ source: groupSource('org-2') })

    // ⚠ THE POINT OF THIS TEST. Organisation 1's group must be gone ALREADY.
    expect(items(wrapper)).toHaveLength(0)
    expect(wrapper.text()).not.toContain('7A')
    expect(wrapper.text()).toContain('Söker…')

    // And the refetch went out under the NEW scope.
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-2'],
    })
    resolvers[1](page([grp('g9', '9C')]))
    await settle(wrapper.fixture)
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('9C')
  })

  it('discards the previous scope PAGE CURSOR, so "load more" cannot page into it', async () => {
    groupListMock.mockResolvedValueOnce(page([grp('g1', '7A')], 'tok-org-1'))
    groupListMock.mockResolvedValueOnce(page([grp('g9', '9C')], null))
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)

    // PRECONDITION: there IS a cursor to leak — the load-more row is on screen.
    expect(wrapper.find('.reference-picker__more')).not.toBeNull()

    await wrapper.setInputs({ source: groupSource('org-2') })
    await settle(wrapper.fixture)

    // The new scope reported no cursor, so the row is gone.
    expect(wrapper.find('.reference-picker__more')).toBeNull()
    expect(groupListMock).not.toHaveBeenCalledWith({ pageToken: 'tok-org-1' })
  })

  // ⚠ Asserts the OUTCOME, not a mechanism: with the dropdown OPEN the refetch is what
  // supersedes the old request. The closed-dropdown test isolates the request-id bump.
  it('drops an in-flight response belonging to the OLD source', async () => {
    const resolvers = deferredGroupList()
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)

    // PRECONDITION: a request for organisation 1 is genuinely outstanding.
    expect(resolvers).toHaveLength(1)

    await wrapper.setInputs({ source: groupSource('org-2') })
    expect(resolvers).toHaveLength(2)

    // The SLOW organisation-1 response arrives after the swap. It must be discarded.
    resolvers[0](page([grp('g1', '7A')]))
    await settle(wrapper.fixture)
    expect(wrapper.text()).not.toContain('7A')

    resolvers[1](page([grp('g9', '9C')]))
    await settle(wrapper.fixture)
    expect(items(wrapper)).toHaveLength(1)
    expect(text(items(wrapper)[0])).toContain('9C')
  })

  it('fetches nothing while CLOSED, then opens under the new scope', async () => {
    groupListMock.mockResolvedValue(page([grp('g1', '7A')]))
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)
    // PRECONDITION: opening fetched once, under the old scope.
    expect(groupListMock).toHaveBeenCalledTimes(1)
    wrapper.find('.reference-picker__trigger')!.click()
    await settle(wrapper.fixture)

    await wrapper.setInputs({ source: groupSource('org-2') })
    // A closed dropdown shows no list, so there is nothing to replace yet.
    expect(groupListMock).toHaveBeenCalledTimes(1)

    await open(wrapper)
    expect(groupListMock).toHaveBeenCalledTimes(2)
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-2'],
    })
  })

  // THE CLOSED-DROPDOWN CASE: no refetch runs, so the request-id bump is the only thing that
  // invalidates the request still in flight for the previous scope.
  it('does NOT toast a rejection belonging to a scope the user has already left', async () => {
    const rejecters: (() => void)[] = []
    groupListMock.mockImplementation(
      () =>
        new Promise<ListResponse<Group>>((_resolve, reject) => {
          rejecters.push(() => reject(new Error('org-1 boom')))
        }),
    )
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)
    // PRECONDITION: a request for organisation 1 is outstanding, and the dropdown is then
    // CLOSED, so no refetch will run to supersede it.
    expect(rejecters).toHaveLength(1)
    wrapper.find('.reference-picker__trigger')!.click()
    await settle(wrapper.fixture)
    clearToasts()

    await wrapper.setInputs({ source: groupSource('org-2') })
    // PRECONDITION: a closed dropdown really did NOT refetch.
    expect(rejecters).toHaveLength(1)

    rejecters[0]()
    await settle(wrapper.fixture)

    expect(
      useToast()
        .toasts()
        .some((toast) => toast.variant === 'error'),
    ).toBe(false)
  })

  it('does not let a debounced search from the old scope fire as a THIRD fetch', async () => {
    groupListMock.mockResolvedValue(page([grp('g1', '7A')]))
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)
    expect(groupListMock).toHaveBeenCalledTimes(1)

    // The user is mid-search when the scope changes: a debounced fetch is ARMED but has not
    // fired yet. PRECONDITION — the debounce really is pending, not already spent.
    await type(wrapper, 'Nobel')
    await vi.advanceTimersByTimeAsync(PICKER_SEARCH_DEBOUNCE_MS - 1)
    await settle(wrapper.fixture)
    expect(groupListMock).toHaveBeenCalledTimes(1)

    await wrapper.setInputs({ source: groupSource('org-2') })
    // The source change's own refetch — call 2.
    expect(groupListMock).toHaveBeenCalledTimes(2)

    // Letting the original debounce window elapse must add NOTHING.
    await vi.advanceTimersByTimeAsync(PICKER_SEARCH_DEBOUNCE_MS)
    await settle(wrapper.fixture)
    expect(groupListMock).toHaveBeenCalledTimes(2)
  })

  // The fallback guarantee every consumer with a source FIELD relies on: an unchanged identity
  // does nothing.
  it('does NOTHING when the source object is unchanged (the 8 other consumers)', async () => {
    groupListMock.mockResolvedValue(page([grp('g1', '7A')]))
    const stableSource = groupSource('org-1')
    const wrapper = await mountPicker(stableSource)
    await open(wrapper)
    expect(groupListMock).toHaveBeenCalledTimes(1)

    // Re-passing the SAME object, and re-rendering for an unrelated input, must not refetch
    // and must not disturb the loaded list.
    await wrapper.setInputs({ source: stableSource })
    await wrapper.setInputs({ placeholder: 'irrelevant' })
    expect(groupListMock).toHaveBeenCalledTimes(1)
    expect(items(wrapper)).toHaveLength(1)

    // PRECONDITION for the assertion above: the reaction is wired and CAN fire.
    await wrapper.setInputs({ source: groupSource('org-2') })
    expect(groupListMock).toHaveBeenCalledTimes(2)
  })
})

describe('pickerSources (REQ-API-00 §7.1) — group & duty org scoping', () => {
  it('scopes groups with `organisation[]` and duties with `organisation`', async () => {
    const group: Group = {
      id: 'g1',
      displayName: '7A',
      groupType: 'Klass',
      organisation: { id: 'org-1' },
    }
    const duty: Duty = {
      id: 'd1',
      dutyAt: { id: 'org-1' },
      dutyRole: 'Lärare',
      person: { id: 'p1', displayName: 'Anna Andersson' },
    }
    groupListMock.mockResolvedValue(page([group]))
    dutyListMock.mockResolvedValue(page([duty]))

    const groupPage = await groupSource('org-1').search('')
    expect(groupListMock).toHaveBeenCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
    })
    expect(groupPage.options[0]).toEqual({ id: 'g1', label: '7A', disambiguator: 'Klass' })

    const dutyPage = await dutySource('org-1').search('')
    expect(dutyListMock).toHaveBeenCalledWith({ limit: PICKER_PAGE_SIZE, organisation: 'org-1' })
    expect(dutyPage.options[0].label).toBe('Anna Andersson')
    expect(dutyPage.options[0].disambiguator).toContain('Lärare')
  })

  // D34 — the activity forms may only link `Undervisning` groups: the type travels as the
  // standard `groupType[]` filter, SERVER-SIDE, beside the organisation scope.
  it('scopes groups to ONE type with `groupType[]` when asked, beside the org scope (D34)', async () => {
    groupListMock.mockResolvedValue(page<Group>([]))

    await groupSource('org-1', 'Undervisning').search('')
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
      groupType: ['Undervisning'],
    })

    // The type scope stands on its own too (no organisation).
    await groupSource(undefined, 'Undervisning').search('')
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      groupType: ['Undervisning'],
    })

    // And a paged request still sends ONLY the token, which encodes both scopes (C1).
    await groupSource('org-1', 'Undervisning').search('', 'tok-2')
    expect(groupListMock).toHaveBeenLastCalledWith({ pageToken: 'tok-2' })

    // Without a type nothing is added — the persons list's picker relies on that.
    await groupSource('org-1').search('')
    expect(groupListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      organisation: ['org-1'],
    })
  })

  // Groups have no name filter in the standard, so a name is searched one fetched page at a
  // time. A group beyond the first page must stay reachable: the cursor survives the typed
  // text, "Hämta fler" is offered under "no hits", and the next page is narrowed the same way.
  it('goes on searching by name past the first page', async () => {
    const group = (id: string, displayName: string): Group => ({
      id,
      displayName,
      groupType: 'Klass',
      organisation: { id: 'org-1' },
    })
    groupListMock.mockResolvedValue(page([group('g1', '7A')], 'tok-2'))
    const wrapper = await mountPicker(groupSource('org-1'))
    await open(wrapper)
    await type(wrapper, '9b')
    await settleDebounce(wrapper)
    expect(items(wrapper)).toHaveLength(0)

    groupListMock.mockResolvedValueOnce(page([group('g2', '8C'), group('g3', '9B')]))
    wrapper.find('.reference-picker__more')!.click()
    await settle(wrapper.fixture)

    expect(groupListMock).toHaveBeenLastCalledWith({ pageToken: 'tok-2' })
    expect(
      items(wrapper).map((item) => text(item.querySelector('.reference-picker__label'))),
    ).toEqual(['9B'])
    expect(wrapper.find('.reference-picker__more')).toBeNull()
  })
})

describe('pickerSources — a duty option is named after its PERSON, never the role twice', () => {
  function bareDuty(id: string, personId?: string, dutyRole: Duty['dutyRole'] = 'Lärare'): Duty {
    // The INGEST shape: `person` is a bare `{ id }` (`expandReferenceNames` is deferred
    // server-side, REQ-BE-02).
    return {
      id,
      dutyAt: { id: 'org-1' },
      dutyRole,
      person: personId ? { id: personId } : undefined,
    }
  }

  it('resolves the names with ONE persons lookup per page, de-duplicated, and keeps the role to the disambiguator', async () => {
    dutyListMock.mockResolvedValue(
      page([
        bareDuty('d1', 'p1'),
        bareDuty('d2', 'p2', 'Rektor'),
        // The same person on a second duty: looked up ONCE.
        bareDuty('d3', 'p1'),
        // No person at all: nothing to look up, the role is all there is.
        bareDuty('d4', undefined, 'Förskollärare'),
      ]),
    )
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p2', 'Bo', 'Berg')]),
    )

    const { options } = await dutySource('org-1').search('')

    expect(personLookupMock).toHaveBeenCalledTimes(1)
    expect(personLookupMock).toHaveBeenCalledWith({ ids: ['p1', 'p2'] })
    expect(options.map((o) => o.label)).toEqual([
      'Anna Andersson',
      'Bo Berg',
      'Anna Andersson',
      'Förskollärare',
    ])
    // THE DEFECT: the label used to be the role as well, so the row read "Lärare · Lärare".
    expect(options[0].disambiguator).toBe('Lärare')
    expect(options[0].label).not.toBe('Lärare')
  })

  it('degrades QUIETLY to the embedded name, then the role, when the lookup fails', async () => {
    dutyListMock.mockResolvedValue(
      page([
        { ...bareDuty('d1', 'p1'), person: { id: 'p1', displayName: 'A. Andersson' } },
        bareDuty('d2', 'p2', 'Rektor'),
      ]),
    )
    personLookupMock.mockRejectedValue(new Error('down'))

    const { options } = await dutySource('org-1').search('')
    expect(options.map((o) => o.label)).toEqual(['A. Andersson', 'Rektor'])
  })

  it('issues NO lookup for a page whose duties name no person', async () => {
    dutyListMock.mockResolvedValue(page([bareDuty('d4', undefined, 'Rektor')]))
    await dutySource('org-1').search('')
    expect(personLookupMock).not.toHaveBeenCalled()
  })

  it('names a PAGED request too, and a query narrows by the resolved NAME', async () => {
    dutyListMock.mockResolvedValue(page([bareDuty('d1', 'p1'), bareDuty('d2', 'p2')]))
    personLookupMock.mockResolvedValue(
      page([person('p1', 'Anna', 'Andersson'), person('p2', 'Bo', 'Berg')]),
    )

    const paged = await dutySource('org-1').search('', 'tok-1')
    expect(dutyListMock).toHaveBeenLastCalledWith({ pageToken: 'tok-1' })
    expect(paged.options.map((o) => o.label)).toEqual(['Anna Andersson', 'Bo Berg'])

    // What the user types is the teacher's name — which the label now IS.
    const narrowed = await dutySource('org-1').search('berg')
    expect(narrowed.options.map((o) => o.label)).toEqual(['Bo Berg'])
    expect(narrowed.pageToken).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// What reka's Combobox primitives used to guarantee and this component now does itself:
// the DOM/ARIA contract (00 D2), keyboard, highlight, open/close and focus.
// ---------------------------------------------------------------------------
describe('ReferencePicker — combobox mechanics formerly provided by reka', () => {
  function key(el: Element, keyName: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', {
      key: keyName,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    el.dispatchEvent(event)
    return event
  }

  function highlightedIds(wrapper: W) {
    return wrapper.findAll('[data-highlighted]').map((el) => el.id)
  }

  const three = () =>
    page([org('o1', 'Ett', 'SU-1'), org('o2', 'Två', 'SU-2'), org('o3', 'Tre', 'SU-3')])

  it('renders the closed combobox contract, with no popup in the DOM', async () => {
    const wrapper = await mountPicker(organisationSource(), { placeholder: 'Välj' })
    const input = inputEl(wrapper)
    const trigger = wrapper.find('.reference-picker__trigger')!

    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.getAttribute('aria-autocomplete')).toBe('list')
    expect(input.getAttribute('autocomplete')).toBe('off')
    expect(input.getAttribute('aria-controls')).toBeTruthy()
    expect(input.getAttribute('aria-disabled')).toBe('false')
    expect(input.getAttribute('placeholder')).toBe('Välj')
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
    expect(trigger.getAttribute('data-state')).toBe('closed')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
    expect(trigger.getAttribute('aria-label')).toBe('Öppna listan')
    expect(trigger.getAttribute('tabindex')).toBe('-1')
    expect(wrapper.find('[role="listbox"]')).toBeNull()
    expect(wrapper.find('.reference-picker__content')).toBeNull()
  })

  it('opens a listbox the input controls, highlights the first option and marks the selected one', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'o2',
      selectedLabel: 'Två',
    })
    await open(wrapper)
    const input = inputEl(wrapper)
    const listbox = wrapper.find('[role="listbox"]')!

    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(wrapper.find('.reference-picker__trigger')!.getAttribute('data-state')).toBe('open')
    expect(listbox.id).toBe(input.getAttribute('aria-controls'))
    expect(listbox.classList).toContain('reference-picker__content')
    expect(listbox.getAttribute('data-state')).toBe('open')

    const options = wrapper.findAll('[role="option"]')
    expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(options.map((o) => o.getAttribute('data-state'))).toEqual([
      'unchecked',
      'checked',
      'unchecked',
    ])
    expect(highlightedIds(wrapper)).toEqual([options[0].id])
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id)
  })

  it('moves the highlight with the arrows, Home and End, without wrapping', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    const input = inputEl(wrapper)
    const ids = wrapper.findAll('[role="option"]').map((o) => o.id)

    const down = key(input, 'ArrowDown')
    await settle(wrapper.fixture)
    expect(down.defaultPrevented).toBe(true)
    expect(highlightedIds(wrapper)).toEqual([ids[1]])
    expect(input.getAttribute('aria-activedescendant')).toBe(ids[1])

    key(input, 'End')
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([ids[2]])
    key(input, 'ArrowDown')
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([ids[2]])

    key(input, 'Home')
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([ids[0]])
    key(input, 'ArrowUp')
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([ids[0]])
  })

  it('ArrowDown on a closed picker opens it and loads the first page', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())

    const down = key(inputEl(wrapper), 'ArrowDown')
    await settle(wrapper.fixture)

    expect(down.defaultPrevented).toBe(true)
    expect(orgListMock).toHaveBeenCalledTimes(1)
    expect(items(wrapper)).toHaveLength(3)
  })

  it('Enter selects the highlighted option and closes; without one it is left to the form', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())

    // Closed: Enter is not ours (a form may submit).
    expect(key(inputEl(wrapper), 'Enter').defaultPrevented).toBe(false)

    await open(wrapper)
    key(inputEl(wrapper), 'ArrowDown')
    await settle(wrapper.fixture)
    const enter = key(inputEl(wrapper), 'Enter')
    await settle(wrapper.fixture)

    expect(enter.defaultPrevented).toBe(true)
    expect(wrapper.valueChanges).toEqual(['o2'])
    expect(wrapper.selections).toEqual([{ id: 'o2', label: 'Två', disambiguator: 'SU-2' }])
    expect(inputEl(wrapper).value).toBe('Två')
    expect(wrapper.find('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(inputEl(wrapper))
  })

  // After a keystroke the rows on screen answer the PREVIOUS text for 250 ms, and then the
  // list says "Söker…". Enter in either window must neither pick an old row nor fall through
  // and submit the form around the picker.
  it('Enter on an open list waits for the search: no stale pick, no form submit', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    expect(highlightedIds(wrapper)).toHaveLength(1)

    await type(wrapper, 'Tv')
    expect(highlightedIds(wrapper)).toEqual([])
    expect(key(inputEl(wrapper), 'Enter').defaultPrevented).toBe(true)

    // The debounced search goes out and does not answer.
    orgListMock.mockReturnValue(new Promise(() => {}))
    await settleDebounce(wrapper)
    expect(key(inputEl(wrapper), 'Enter').defaultPrevented).toBe(true)

    expect(wrapper.valueChanges).toEqual([])
    expect(wrapper.find('[role="listbox"]')).not.toBeNull()
  })

  it('Escape closes the list only, resets the filter text and keeps focus in the input', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource(), {
      modelValue: 'o1',
      selectedLabel: 'Ett',
    })
    await open(wrapper)
    await type(wrapper, 'Tv')

    const escape = key(inputEl(wrapper), 'Escape')
    await settle(wrapper.fixture)

    expect(escape.defaultPrevented).toBe(true)
    expect(wrapper.find('[role="listbox"]')).toBeNull()
    expect(inputEl(wrapper).getAttribute('aria-expanded')).toBe('false')
    expect(inputEl(wrapper).value).toBe('Ett')
    expect(document.activeElement).toBe(inputEl(wrapper))
    // The filter was reset: the debounced search armed by the typing never fires.
    await settleDebounce(wrapper)
    expect(orgListMock).toHaveBeenCalledTimes(1)
    // A closed picker leaves Escape alone (a host dialog may want it).
    expect(key(inputEl(wrapper), 'Escape').defaultPrevented).toBe(false)
  })

  it('typing into a closed picker opens it and searches at once', async () => {
    personListMock.mockResolvedValue(page([person('p1', 'Anna', 'Andersson')]))
    const wrapper = await mountPicker(personSource())

    await type(wrapper, 'Anna')

    expect(wrapper.find('[role="listbox"]')).not.toBeNull()
    expect(personListMock).toHaveBeenCalledTimes(1)
    expect(personListMock).toHaveBeenLastCalledWith({
      limit: PICKER_PAGE_SIZE,
      nameContains: 'Anna',
    })
  })

  it('highlights on hover and drops the highlight when the pointer leaves the picker', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    const options = wrapper.findAll('[role="option"]')

    options[2].dispatchEvent(new Event('pointermove', { bubbles: true }))
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([options[2].id])

    wrapper.find('.reference-picker')!.dispatchEvent(new Event('pointerleave'))
    await settle(wrapper.fixture)
    expect(highlightedIds(wrapper)).toEqual([])
    expect(inputEl(wrapper).hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('closes on a pointer or focus outside, never on one inside, and keeps focus on a click inside', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())
    const outside = document.createElement('button')
    document.body.append(outside)

    await open(wrapper)
    const option = items(wrapper)[0]
    option.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    option.dispatchEvent(mousedown)
    await settle(wrapper.fixture)
    expect(mousedown.defaultPrevented).toBe(true)
    expect(wrapper.find('[role="listbox"]')).not.toBeNull()

    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settle(wrapper.fixture)
    expect(wrapper.find('[role="listbox"]')).toBeNull()

    await open(wrapper)
    outside.focus()
    await settle(wrapper.fixture)
    expect(wrapper.find('[role="listbox"]')).toBeNull()
    outside.remove()
  })

  it('a click on the open trigger closes the list again', async () => {
    orgListMock.mockResolvedValue(three())
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    expect(wrapper.find('[role="listbox"]')).not.toBeNull()

    await open(wrapper)

    expect(wrapper.find('[role="listbox"]')).toBeNull()
    expect(wrapper.find('.reference-picker__trigger')!.getAttribute('data-state')).toBe('closed')
  })

  it('a disabled picker renders the disabled state and cannot be opened', async () => {
    const wrapper = await mountPicker(organisationSource(), {
      disabled: true,
      modelValue: 'o1',
      selectedLabel: 'Ett',
    })
    const input = inputEl(wrapper)
    const trigger = wrapper.find<HTMLButtonElement>('.reference-picker__trigger')!

    expect(input.disabled).toBe(true)
    expect(input.getAttribute('data-disabled')).toBe('')
    expect(input.getAttribute('aria-disabled')).toBe('true')
    expect(trigger.disabled).toBe(true)
    expect(trigger.getAttribute('data-disabled')).toBe('')
    expect(wrapper.find<HTMLButtonElement>('.reference-picker__clear')!.disabled).toBe(true)
    expect(wrapper.find('.reference-picker')!.getAttribute('data-disabled')).toBe('')

    key(input, 'ArrowDown')
    await settle(wrapper.fixture)
    expect(wrapper.find('[role="listbox"]')).toBeNull()
    expect(orgListMock).not.toHaveBeenCalled()
  })

  it('marks the input invalid with aria-invalid only when invalid', async () => {
    const wrapper = await mountPicker(organisationSource())
    expect(inputEl(wrapper).hasAttribute('aria-invalid')).toBe(false)

    await wrapper.setInputs({ invalid: true })

    expect(inputEl(wrapper).getAttribute('aria-invalid')).toBe('true')
  })

  it('takes id, describedby, testid and required from an enclosing form field; explicit inputs win', async () => {
    @Component({
      imports: [FormField, ReferencePicker],
      template: `
        <app-form-field label="Skolenhet" testid="organisation" helper="Hjälp" error="Fel" required>
          <app-reference-picker [source]="source" />
        </app-form-field>
        <app-form-field label="Filter">
          <app-reference-picker [source]="source" [id]="'own-id'" testid="filter-school-unit" />
        </app-form-field>
      `,
    })
    class Host {
      readonly source = organisationSource()
    }
    const fixture = await mountWithI18n(Host)
    const [inField, explicit] = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input'),
    ]
    const label = (fixture.nativeElement as HTMLElement).querySelector('label')!

    expect(inField.id).toBe(label.getAttribute('for'))
    expect(inField.getAttribute('aria-describedby')).toBe(
      `${inField.id}-helper ${inField.id}-error`,
    )
    expect(inField.getAttribute('data-testid')).toBe('organisation')
    expect(inField.getAttribute('aria-required')).toBe('true')
    expect(inField.getAttribute('aria-invalid')).toBe('true')
    expect(explicit.id).toBe('own-id')
    expect(explicit.getAttribute('data-testid')).toBe('filter-school-unit')
    expect(explicit.hasAttribute('aria-required')).toBe(false)
  })

  // The value is CONTROLLED, as Vue's v-model was: a parent that resets its id inside the
  // `(selected)` handler (useMultiReferenceEditor.add) leaves the picker empty again.
  it('stays empty when the parent resets the value in its (selected) handler', async () => {
    orgListMock.mockResolvedValue(three())
    @Component({
      imports: [ReferencePicker],
      template: `<app-reference-picker
        [source]="source"
        [(value)]="editor.picked"
        (selected)="editor.add($event)"
      />`,
    })
    class Host {
      readonly source = organisationSource()
      readonly editor = useMultiReferenceEditor<{ id: string; label: string }>()
    }
    const fixture = await mountWithI18n(Host)
    const root = fixture.nativeElement as HTMLElement
    root.querySelector<HTMLButtonElement>('.reference-picker__trigger')!.click()
    await settle(fixture)

    root.querySelectorAll<HTMLElement>('.reference-picker__item')[1].click()
    await settle(fixture)

    expect(fixture.componentInstance.editor.rows().map((row) => row.id)).toEqual(['o2'])
    expect(fixture.componentInstance.editor.picked()).toBe('')
    expect(root.querySelector('.reference-picker__clear')).toBeNull()
    // The text the user reads, not only the model: a name left here is what the next search
    // would be appended to.
    expect(root.querySelector<HTMLInputElement>('input')!.value).toBe('')
    expect(root.querySelector('.reference-picker__unresolved')).toBeNull()
  })
})

// The top layer and the flip are browser-only: jsdom lays nothing out, so the geometry is stubbed.
describe('ReferencePicker — top layer and placement (Angular port)', () => {
  it('shows the listbox as a popover when it opens', async () => {
    orgListMock.mockResolvedValue(page([org('o1', 'Ett', 'SU-1')]))
    const show = vi.spyOn(HTMLElement.prototype, 'showPopover')
    const wrapper = await mountPicker(organisationSource())
    await open(wrapper)
    expect(show.mock.contexts).toContain(wrapper.find('[role="listbox"]'))
  })

  /** Opens with the anchor at `top`..`top + 30` in a 600 px viewport and a 300 px list. */
  async function openAt(top: number) {
    orgListMock.mockResolvedValue(page([org('o1', 'Ett', 'SU-1')]))
    vi.stubGlobal('innerHeight', 600)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300)
    const wrapper = await mountPicker(organisationSource())
    wrapper.find('.reference-picker__anchor')!.getBoundingClientRect = () =>
      ({ top, bottom: top + 30, left: 10, width: 200 }) as DOMRect
    await open(wrapper)
    return wrapper.find<HTMLElement>('[role="listbox"]')!.style
  }

  it('opens below the input when the list fits there', async () => {
    const style = await openAt(20)
    expect([style.top, style.bottom, style.left]).toEqual(['50px', 'auto', '10px'])
  })

  it('flips above the input when there is no room below and more above', async () => {
    const style = await openAt(500)
    expect([style.top, style.bottom]).toEqual(['auto', '100px'])
  })
})

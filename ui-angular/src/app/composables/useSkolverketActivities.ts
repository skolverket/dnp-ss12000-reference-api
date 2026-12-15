// Skolverket's live list of test activities for one screen: loaded once, shared by the
// picker (search by code) and the id lookup (name a typed or stored `parentActivity` id).
//
// A failed load is never fatal and never guessed around: `loaded` stays false, `find` answers
// undefined, and the id can still be typed and saved exactly as before the integration.
//
// WHICH ENVIRONMENT is one value for the whole app — PROD unless this browser was told
// otherwise (api/openData.ts keeps the choice, and the custom address, in localStorage). The
// shell's switcher writes both; every open screen then drops its list and loads the other one.
import { computed, effect, signal, untracked } from '@angular/core'
import {
  isOpenDataEnvironment,
  openDataCustomUrl,
  openDataEnvironment,
  setOpenDataCustomUrl,
  setOpenDataEnvironment,
  skolverketOpenData,
  type OpenDataEnvironment,
  type SkolverketActivity,
} from '@/api'
import type { PickerSource } from '@/components/pickerSources'

const environment = signal<OpenDataEnvironment>(openDataEnvironment())

const customUrl = signal(openDataCustomUrl())

/** The Skolverket environment this browser reads from. */
export const skolverketEnvironment = environment.asReadonly()

/** The address the `custom` environment reads from; '' while none has been given. */
export const skolverketCustomUrl = customUrl.asReadonly()

/**
 * Changes exactly when the address the data is read from does: what an open screen tracks to
 * know its Skolverket data is another source's.
 */
export const skolverketSource = computed(() =>
  environment() === 'custom' ? customUrl() : environment(),
)

/** The single write path for a CHOSEN environment: remembered in this browser. */
export function setSkolverketEnvironment(next: string | undefined): void {
  if (!isOpenDataEnvironment(next)) return
  setOpenDataEnvironment(next)
  environment.set(next)
}

/** False, and nothing changes, when the text is not a usable http(s) address. */
export function setSkolverketCustomUrl(text: string): boolean {
  if (!setOpenDataCustomUrl(text)) return false
  customUrl.set(openDataCustomUrl())
  return true
}

/** Must be called in an injection context (a component field initialiser): it owns an effect. */
export function useSkolverketActivities() {
  /** null until a load has SUCCEEDED for the environment in force. */
  const list = signal<SkolverketActivity[] | null>(null)
  let pending: Promise<SkolverketActivity[]> | undefined

  function load(): Promise<SkolverketActivity[]> {
    if (pending) return pending
    const request: Promise<SkolverketActivity[]> = skolverketOpenData.activities().then(
      (activities) => {
        // An answer for an environment the user has since switched away from must not win.
        if (pending === request) list.set(activities)
        return activities
      },
      (error: unknown) => {
        // Forget the failure so the picker's retry really fetches again.
        if (pending === request) pending = undefined
        throw error
      },
    )
    pending = request
    return request
  }

  // Up front — so an id is named without the picker ever being opened — and again whenever
  // the environment (or the custom address) changes under an open screen. The old list is dropped at once: it must
  // not vouch for an id meanwhile. Silent on failure: the picker reports it (toast + retry)
  // if and when the user opens it.
  effect(() => {
    skolverketSource()
    untracked(() => {
      list.set(null)
      pending = undefined
      load().catch(() => {})
    })
  })

  // UUIDs compare case-insensitively; Skolverket sends lower case, a pasted id may not be.
  const byId = computed(
    () => new Map((list() ?? []).map((activity) => [activity.id.toLowerCase(), activity])),
  )

  const source: PickerSource = {
    // The whole list is one small response, so the query is matched here, not server-side.
    async search(query) {
      const needle = query.trim().toLowerCase()
      const options = (await load())
        .filter((activity) => activity.displayName.toLowerCase().includes(needle))
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .map((activity) => ({
          id: activity.id,
          label: activity.displayName,
          disambiguator: [activity.schoolType, activity.schoolYear].filter(Boolean).join(' '),
        }))
      return { options, pageToken: null }
    },
  }

  return {
    /** True once the list is in hand, so "not found" is an answer rather than "unknown". */
    loaded: computed(() => list() !== null),
    /** The Skolverket activity with this id, if the loaded list has it. */
    find: (id: string) => byId().get(id.trim().toLowerCase()),
    source,
  }
}

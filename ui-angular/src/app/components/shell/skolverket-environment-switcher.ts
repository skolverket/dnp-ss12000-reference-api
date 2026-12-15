// Which of Skolverket's environments the open data (test activities, school units) comes
// from: PROD unless this browser was told otherwise. A small settings control pinned to the
// BOTTOM of the side menu, out of the way of the navigation above it and of the page chrome.
//
// It lives in AppSidebar, which AppShell renders twice (the desktop column and the mobile
// drawer), so it takes the same `instance` prefix for its id as everything else in there.
// Both copies show one module-level value, so they cannot disagree.
import { Component, computed, input, signal } from '@angular/core'
import { LucideDynamicIcon } from '@lucide/angular'
import { OPEN_DATA_ENVIRONMENTS } from '@/api'
import { SelectField } from '@/components/kit/select-field'
import { TextInput } from '@/components/kit/text-input'
import type { SelectOption } from '@/components/kit/types'
import {
  setSkolverketCustomUrl,
  setSkolverketEnvironment,
  skolverketCustomUrl,
  skolverketEnvironment,
} from '@/composables'
import { t } from '@/i18n'
import * as icons from '@/icons'
import type { NavInstance } from './nav'

@Component({
  selector: 'app-skolverket-environment-switcher',
  imports: [LucideDynamicIcon, SelectField, TextInput],
  templateUrl: './skolverket-environment-switcher.html',
  styleUrl: './skolverket-environment-switcher.css',
})
export class SkolverketEnvironmentSwitcher {
  /** WHICH of the side menu's two copies this one is (see app-sidebar.ts). */
  readonly instance = input.required<NavInstance>()

  protected readonly t = t
  protected readonly icons = icons
  protected readonly environment = skolverketEnvironment
  protected select(next: string | undefined) {
    // A refusal is about the text typed in the field that this change hides or re-creates.
    this.customUrlInvalid.set(false)
    setSkolverketEnvironment(next)
  }
  /** The address `custom` reads from: shown, and edited, only while `custom` is chosen. */
  protected readonly customUrl = skolverketCustomUrl
  /** The address last typed was not a usable one, so it was not stored. */
  protected readonly customUrlInvalid = signal(false)

  /**
   * One option per environment the client knows, DERIVED so the list cannot drift from it,
   * plus `custom` for an address of the user's own.
   */
  protected readonly options = computed<SelectOption[]>(() =>
    [...Object.keys(OPEN_DATA_ENVIRONMENTS), 'custom'].map((name) => ({
      value: name,
      label: t(`activities.skolverket.environments.${name}`),
    })),
  )

  /** On commit (Enter or leaving the field), not per keystroke: every change reloads the data. */
  protected saveCustomUrl(text: string) {
    this.customUrlInvalid.set(!setSkolverketCustomUrl(text))
  }
}

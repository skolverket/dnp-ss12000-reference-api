// The theme switcher: sun (light), monitor (follow the system), moon (dark). Beside the
// language switcher in the shell's utility strip, for the same placement reasons.
//
// NATIVE RADIOS, drawn as icon segments: three mutually exclusive choices are a radio group,
// and native inputs give one tab stop, arrow keys and the checked state for free.
import { Component, effect, signal } from '@angular/core'
import { type LucideIconData, LucideDynamicIcon } from '@lucide/angular'
import { t } from '@/i18n'
import { Monitor, Moon, Sun } from '@/icons'
import {
  THEME_PREFERENCES,
  applyThemePreference,
  readThemePreference,
  storeThemePreference,
  type ThemePreference,
} from '@/theme'

/** A Record, so a preference added to THEME_PREFERENCES without an icon fails the type check. */
const ICONS: Record<ThemePreference, LucideIconData> = {
  light: Sun,
  system: Monitor,
  dark: Moon,
}

@Component({
  selector: 'app-theme-switcher',
  imports: [LucideDynamicIcon],
  templateUrl: './theme-switcher.html',
  styleUrl: './theme-switcher.css',
})
export class ThemeSwitcher {
  protected readonly t = t
  protected readonly preferences = THEME_PREFERENCES
  protected readonly icons = ICONS
  protected readonly preference = signal<ThemePreference>(readThemePreference())

  constructor() {
    // <html data-theme> FOLLOWS THE PREFERENCE (the shape of the language switcher's `lang`).
    // index.html's inline script normally set the same value before first paint already.
    effect(() => applyThemePreference(this.preference()))
  }

  /** The single write path for the preference. */
  protected select(next: ThemePreference) {
    this.preference.set(next)
    storeThemePreference(next)
  }
}

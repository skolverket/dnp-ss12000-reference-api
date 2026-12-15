// The light/dark theme preference. The palettes themselves are in src/styles/tokens.css;
// this module only decides what <html data-theme> says, and remembers the user's choice.
//
// THREE preferences, not two. `system` is the default and follows the OS
// (`prefers-color-scheme`), so a user who never touches the control gets their device's
// setting, and a user who once forced light or dark can go back to following it.

/** Also the switcher's left-to-right order: sun, system, moon. */
export const THEME_PREFERENCES = ['light', 'system', 'dark'] as const
export type ThemePreference = (typeof THEME_PREFERENCES)[number]

/**
 * Namespaced like LOCALE_STORAGE_KEY in src/i18n/index.ts.
 *
 * ⚠ index.html's inline script reads this key TOO, before any module loads, so a stored
 * light/dark is applied before first paint. tests/ThemeSwitcher.spec.ts runs that script
 * against this constant, so renaming one without the other fails the suite.
 */
export const THEME_STORAGE_KEY = 'provisioning-reference-ui.theme'

/*
 * THE SECOND PERSISTED SETTING, under the same reasoning as D19 (src/i18n/index.ts): what is
 * stored is one of THEME_PREFERENCES and nothing else — no record data, nothing derived from
 * what the user was looking at.
 */

/**
 * The stored preference, or `system` when there is none or it is not one this build knows.
 *
 * Reading is guarded for the reasons `readStoredLocale` gives: blocked storage throws on
 * access, and under vitest there is no localStorage at all. Validated with `find` over the
 * list, never `in`, for the prototype-chain reason `initialLocale` gives.
 */
export function readThemePreference(): ThemePreference {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    // Treated as "nothing stored".
  }
  return THEME_PREFERENCES.find((preference) => preference === stored) ?? 'system'
}

/**
 * Remember the choice. A failed write degrades to a session-only choice, silently — the same
 * contract, and the same reason, as `storeLocale`.
 */
export function storeThemePreference(preference: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // Deliberately swallowed — see above.
  }
}

/**
 * Point <html> at the palette. `system` REMOVES the attribute instead of resolving it to
 * light or dark here: tokens.css's media query then decides, which also tracks the OS
 * switching while the page is open without a matchMedia listener.
 */
export function applyThemePreference(preference: ThemePreference): void {
  if (preference === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = preference
}

// The UI language switcher. AppShell is the only component rendered on every route, so
// mounting it there is what makes it reachable from every screen. Not in the nav column: a
// language selector is not navigation, and that column is rendered twice (see app-shell.html).
import { Component, computed, effect } from '@angular/core'
import { SelectField } from '@/components/kit/select-field'
import type { SelectOption } from '@/components/kit/types'
import { i18n, storeLocale, t } from '@/i18n'

@Component({
  selector: 'app-language-switcher',
  imports: [SelectField],
  templateUrl: './language-switcher.html',
  styleUrl: './language-switcher.css',
})
export class LanguageSwitcher {
  protected readonly t = t
  protected readonly locale = i18n.locale

  /**
   * One option per locale the translator holds, DERIVED rather than listed, so adding a
   * catalog is the whole wiring. Sorted, as vue-i18n's `availableLocales` was. The label is
   * the locale's AUTONYM (`language.name.<key>`), deliberately with no fallback to the code.
   *
   * Klingon (`tlh`) is the one catalog NOT offered: it stays in the app, but users cannot
   * pick it here.
   */
  protected readonly options = computed<SelectOption[]>(() =>
    [...i18n.availableLocales]
      .filter((code) => code !== 'tlh')
      .sort()
      .map((code) => ({ value: code, label: t(`language.name.${code}`) })),
  )

  constructor() {
    // `<html lang>` FOLLOWS THE LOCALE, not this control: an invariant for assistive
    // technology, so it must hold however the locale moved (a restored choice, a test).
    // Written as the locale KEY (`sv-SE`), the spelling index.html carries.
    effect(() => (document.documentElement.lang = i18n.locale()))
  }

  /**
   * The single write path for a CHOSEN language. It is remembered across loads (D19) here,
   * not in the effect above: a locale moved by another path is not a new preference.
   */
  protected select(next: string | undefined) {
    if (next === undefined) return
    i18n.locale.set(next)
    storeLocale(next)
  }
}

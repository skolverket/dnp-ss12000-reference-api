// UC-X-03 — cross-entity quick-jump, BOUNDED.
//
// ── WHERE THIS LIVES, AND WHY IT IS NOT IN THE CHROME ──────────────────────────────────
// UC-X-03 is priority COULD, and a COULD feature never occupies primary chrome — this is
// "a bounded labelled utility, not a prominent global search bar". So there is
// deliberately NO nav item (`navItems` holds exactly the seven epics) and NO search box in
// the shell. It is a SCREEN of its own, reached from one quiet link on the dashboard whose
// label already says "(avgränsat)". A screen rather than a popover because the scope story
// below needs room.
//
// ── THE DESIGN QUESTION THIS SCREEN ANSWERS ────────────────────────────────────────────
// "Matches in loaded records" CANNOT mean the same thing for all four types
// (composables/useQuickJump.ts has the param enumeration and the silent-unfiltered-collection
// hazard behind it):
//
//   * PERSONS are searched SERVER-SIDE over the whole register. Labelling that "matches in
//     loaded records" would UNDERSTATE it.
//   * GROUPS, DUTIES and ACTIVITIES have no text filter at all, so the only honest option
//     is one bounded page filtered in the browser. Labelling that as anything but bounded
//     would OVERSTATE it.
//
// So the results are TWO GROUPS with their own headings — "Sökt på servern" and "Träffar
// bland inlästa poster" — and each type sits under the heading that describes how its
// answer was reached.
//
// ── ONE `@for`, NESTED ─────────────────────────────────────────────────────────────────
// Both groups render through the SAME inner markup, for the reason DashboardView gives: the
// honesty wording (the scope line, the bound notice, the failure notice, the empty state)
// must be identical wherever it appears, and copies of it drift.
import { Component, computed } from '@angular/core'
import { RouterLink } from '@angular/router'
import { AppBadge, AppButton, FormField, TextInput } from '@/components/kit'
import {
  personSearchParam,
  useQuickJump,
  QUICK_JUMP_LIMIT,
  type QuickJumpSection,
} from '@/composables'
import { t, te } from '@/i18n'

/** One section, flattened into every string the shared markup needs. */
interface SectionView {
  key: string
  /** `matches-<collection>` — the collection name is language-independent (D23). */
  testid: string
  title: string
  /** How this answer was reached, and what bounds it. Always shown. */
  scope: string
  /** Shown instead of rows: names the window looked in, never "there are none". */
  empty: string
  /** Shown only when a pageToken proved more records exist. */
  bound: string
  section: QuickJumpSection
}

@Component({
  selector: 'app-quick-jump-view',
  imports: [RouterLink, AppBadge, AppButton, FormField, TextInput],
  templateUrl: './quick-jump-view.html',
  styleUrl: './quick-jump-view.css',
})
export class QuickJumpView {
  protected readonly t = t
  protected readonly QUICK_JUMP_LIMIT = QUICK_JUMP_LIMIT

  // `te` too: the duty section matches on a TRANSLATED role label (utils/enumLabel.ts).
  protected readonly jump = useQuickJump({ t, te })

  private view(section: QuickJumpSection): SectionView {
    const server = section.scope === 'server'
    return {
      key: section.entity,
      testid: `matches-${section.entity}`,
      title: t(`quickJump.sections.${section.entity}.title`),
      scope: server
        ? // Names WHICH of the three §7.1 params the query became — the same mapper the
          // persons list uses, because a digits-only query silently stops being a name
          // search and becomes a personnummer lookup.
          t('quickJump.sections.persons.scope', {
            param: t(`quickJump.params.${personSearchParam(this.jump.answered())}`),
          })
        : t(`quickJump.sections.${section.entity}.scope`, { count: section.scanned }),
      empty: server
        ? t('quickJump.sections.persons.empty')
        : t(`quickJump.sections.${section.entity}.empty`, { count: section.scanned }),
      bound: server
        ? t('quickJump.truncated.server', { count: QUICK_JUMP_LIMIT })
        : t('quickJump.truncated.loaded', { count: section.scanned }),
      section,
    }
  }

  /** The two result groups, in scope order. A group with no sections does not render. */
  protected readonly resultGroups = computed(() => {
    const all = this.jump.sections().map((section) => this.view(section))
    return [
      {
        key: 'server',
        testid: 'server-scope',
        title: t('quickJump.serverScope.title'),
        lead: t('quickJump.serverScope.lead'),
        views: all.filter((item) => item.section.scope === 'server'),
      },
      {
        key: 'loaded',
        testid: 'loaded-scope',
        title: t('quickJump.loadedScope.title'),
        lead: t('quickJump.loadedScope.lead'),
        views: all.filter((item) => item.section.scope === 'loaded'),
      },
    ].filter((group) => group.views.length > 0)
  })

  /**
   * Nothing matched anywhere — the state that looks identical to a silently unfiltered
   * collection until you read it. GUARDED ON `failed`, the way DashboardView's
   * `nothingFound` is guarded on `withheld`: a type whose read threw told us nothing.
   */
  protected readonly nothingAnywhere = computed(
    () =>
      this.jump.answered() !== '' &&
      this.jump.sections().length > 0 &&
      this.jump.sections().every((section) => !section.failed && section.hits.length === 0),
  )

  protected onSubmit(event: Event) {
    event.preventDefault()
    void this.jump.run()
  }
}

// UC-X-02 — the provisioning-readiness dashboard, and the app's landing route (REQ-UX-10).
//
// ── WHAT LEADS ─────────────────────────────────────────────────────────────────────────
// §6.5: "the dashboard shows signal, not a metrics wall — UC-X-02 leads with the
// issues-to-fix list; raw entity counts are quiet secondary tiles." So the four checks come
// first, at full width, and the five counts sit under them in a muted strip. The counts are
// deliberately not cards, not coloured and not first.
//
// ── THE FOUR SECTIONS ARE ONE IMPLEMENTATION ───────────────────────────────────────────
// All four render from `sections` through a single `@for`, for the reason
// RelatedEntitiesPanel gives at length: the honesty wording (the withheld notice, the
// partial notice, the preview cut, the empty state) has to be IDENTICAL on every check, and
// four copies of it drift. Only three things differ per section and all three are data —
// the strings that name the check, the row projection, and the flag itself.
//
// Not a `DataTable`: a row here is one link plus a quiet qualifier, with no sortable column
// and no row action, so a data grid would add a header row, a sort affordance that does
// nothing and a second empty state. The `<ul>` treatment is RelatedEntitiesPanel's and
// RelatedLogsPanel's, and this screen is deliberately their sibling.
//
// ── REQ-UX-18 ──────────────────────────────────────────────────────────────────────────
// EXACTLY ONE primary: "Sök igenom på nytt". Every issue row is a `routerLink`, not a
// button, so the deep links cost no action budget — and this screen mounts NO dialog at
// all, which is why its one-primary assertion is not exposed to the gap correction
// UC-INF-20 recorded (every one-primary test on this project asserted with dialogs closed).
//
// ── WHAT THIS SCREEN DOES NOT DO ───────────────────────────────────────────────────────
// It covers the whole installation and is NOT scoped to an organisation, although UC-X-02
// asks for that — and that is now the DESIGN, not a deferral. UC-AUTH-01 is WITHDRAWN: auth
// is terminated by a reverse proxy in front of the ingest service (UC-INF-34), so the UI
// never learns who the user is and therefore has no user→organisation binding to scope by.
// There is no "selected organisation" in this app to read. Independently, `/persons` declares
// no `organisation` param at all in src/main/resources/openapi/ingest/openapi/openapi.yml —
// so persons could not be scoped even if the other four could. The screen states its true
// scope (`dashboard.orgScope`) rather than implying a scoping that is on its way, and the
// composable's five fetchers send only a `limit`.
import { Component, computed, type OnInit } from '@angular/core'
import { RouterLink } from '@angular/router'
import { AppBadge } from '@/components/kit/app-badge'
import { AppButton } from '@/components/kit/app-button'
import { AppSkeleton } from '@/components/kit/app-skeleton'
import type { Activity, Group, Person } from '@/api'
import {
  useReadinessScan,
  READINESS_ISSUE_PREVIEW,
  READINESS_LOOKUP_BOUND,
  READINESS_MAX_PAGES,
  READINESS_PAGE_SIZE,
  READINESS_SCAN_BOUND,
} from '@/composables/useReadinessScan'
import type {
  DanglingPersonReference,
  FlagWithheld,
  ReadinessCollection,
  ReadinessFlag,
} from '@/composables/useReadinessScan'
import { formatDateTime, personFullName } from '@/utils/format'
import { enumLabel } from '@/utils/enumLabel'
import { t, te } from '@/i18n'

/** `enumLabel` needs `te()` too — see utils/enumLabel.ts (UC-INF-45). */
const i18n = { t, te }

/** The five collections, in the app's dependency order — the tiles' order too. */
const COLLECTIONS: readonly ReadinessCollection[] = [
  'organisations',
  'persons',
  'groups',
  'duties',
  'activities',
]

/** The `count-<collection>` ids. The API key `organisations` is a school unit in every test-id. */
const COUNT_TESTID: Record<ReadinessCollection, string> = {
  organisations: 'count-school-units',
  persons: 'count-persons',
  groups: 'count-groups',
  duties: 'count-duties',
  activities: 'count-activities',
}

/** One issue row: what it says, its quiet qualifier, and the record it goes to fix. */
interface IssueRow {
  key: string
  label: string
  meta: string
  /** Router commands for `[routerLink]`. */
  to: readonly string[]
}

/*
 * ── data-testid (D23 / UC-INF-74 phase 4c) ─────────────────────────────────────
 *
 * ONE SCHEME COVERS ALL FOUR CHECKS, because all four render through the single `@for`
 * this file's header describes. Nothing here is opted into: this screen renders no
 * `DataTable` and no `RelatedEntitiesPanel`, so every id is declared in this view.
 *
 * The section is named for its CHECK — `flag-groups-without-test-activity` — because the
 * check key is the one stable, language-independent handle each section has; the title is
 * translated, and D23 forbids an id that changes with the UI language. Kebab-cased the
 * same way the data table kebabs a column key, so the two vocabularies read as one.
 *
 * ⚠ THE ISSUE ROW IS BARE AND DELIBERATELY REPEATED — `issue-row` on every row, in every
 * section, with no per-row suffix:
 *
 *   1. ONE `@for`, ONE SHAPE. `danglingPersonReferences` has no record to name: a
 *      dangling reference is not an entity, so `referenceRow` FABRICATES
 *      `duty:<duty id>:<person id>`. Deriving an id from `row.key` would emit two shapes,
 *      and a test author would have to learn which check they were looking at first.
 *   2. THESE ROWS ARE A PREVIEW CUT. `section()` slices to READINESS_ISSUE_PREVIEW while
 *      `total` keeps the real count, so a record-named id would promise "this record's
 *      row is on screen" — false for every flagged record past the cut.
 *
 * WHICH record a row is, is the `href` on its `open-issue` link — the deep link is the
 * row's identity here, and dashboard-view.spec.ts asserts it that way.
 */

/** One check, flattened into everything the shared markup needs. */
interface IssueSection {
  key: string
  /** `flag-<check key, kebab-cased>` — see the block above. */
  testid: string
  title: string
  /** The population rule, always shown — a flag that cannot state its scope is noise. */
  population: string
  /** An extra limit on what the check can know. Only flag (a) has one ('' otherwise). */
  caveat: string
  withheld: FlagWithheld | null
  /**
   * The collections behind `withheld` or behind the under-reporting caveat, already
   * localised and joined. `ReadinessFlag.partial` is deliberately NOT carried across: it is
   * the OR of two facts, and the screen has to name which one, so it renders the two causes
   * instead of the summary.
   */
  causes: string
  /** Flag (d)'s other way of under-reporting: more referenced ids than it may check. */
  capped: boolean
  /** Issues found, before the preview cut — always stated, so the cut hides no scale. */
  total: number
  rows: IssueRow[]
  /** Shown when the check ran and found nothing. Names the scope it looked in. */
  empty: string
}

const groupRow = (group: Group): IssueRow => ({
  key: group.id,
  label: group.displayName,
  // Every enum qualifier on this screen comes off the WIRE, so all three go through
  // `enumLabel` (UC-INF-45) — a dashboard row is the least useful place to print a key.
  meta: enumLabel(i18n, 'groups.groupType', group.groupType),
  to: ['/groups', group.id],
})

const activityRow = (activity: Activity): IssueRow => ({
  key: activity.id,
  label: activity.displayName,
  meta: activity.activityType
    ? enumLabel(i18n, 'activities.activityType', activity.activityType)
    : '',
  to: ['/activities', activity.id],
})

const personRow = (person: Person): IssueRow => ({
  key: person.id,
  label: personFullName(person),
  // The EPPN, not the civicNo: a name alone can be ambiguous, and a personnummer must
  // never render in a list at all (REQ-UX-09).
  meta: person.eduPersonPrincipalNames[0] ?? '',
  to: ['/persons', person.id],
})

/**
 * A dangling reference's row links to the HOLDER — the duty or the group that carries the
 * bad id — because the missing person has no page to visit and the holder is where the
 * reference is fixed. The id itself is the qualifier, in full: it is the only thing that
 * identifies which reference is wrong, so truncating it would make the row undiagnosable.
 */
const referenceRow = (reference: DanglingPersonReference): IssueRow => {
  const missing = t('dashboard.flags.danglingPersonReferences.missing', {
    id: reference.personId,
  })
  return reference.kind === 'duty'
    ? {
        key: `duty:${reference.duty.id}:${reference.personId}`,
        label: t('dashboard.flags.danglingPersonReferences.dutyRow', {
          role: enumLabel(i18n, 'duties.dutyRole', reference.duty.dutyRole),
        }),
        meta: missing,
        to: ['/duties', reference.duty.id],
      }
    : {
        key: `group:${reference.group.id}:${reference.personId}`,
        label: t('dashboard.flags.danglingPersonReferences.groupRow', {
          name: reference.group.displayName,
        }),
        meta: missing,
        to: ['/groups', reference.group.id],
      }
}

function section<T>(
  key: string,
  flag: ReadinessFlag<T>,
  row: (item: T) => IssueRow,
  emptyCount: number,
  caveat = '',
): IssueSection {
  return {
    key,
    testid: `flag-${key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`,
    title: t(`dashboard.flags.${key}.title`),
    population: t(`dashboard.flags.${key}.population`),
    caveat,
    withheld: flag.withheld,
    causes: flag.causes.map((name) => t(`dashboard.collections.${name}`)).join(', '),
    capped: flag.capped,
    total: flag.items.length,
    rows: flag.items.slice(0, READINESS_ISSUE_PREVIEW).map(row),
    empty: t(`dashboard.flags.${key}.empty`, { count: emptyCount }),
  }
}

@Component({
  selector: 'app-dashboard-view',
  imports: [RouterLink, AppBadge, AppButton, AppSkeleton],
  templateUrl: './dashboard-view.html',
  styleUrl: './dashboard-view.css',
})
export class DashboardView implements OnInit {
  protected readonly t = t
  protected readonly COLLECTIONS = COLLECTIONS
  protected readonly COUNT_TESTID = COUNT_TESTID
  protected readonly READINESS_LOOKUP_BOUND = READINESS_LOOKUP_BOUND

  // Vue destructured these; the template reads them as `scan.x()`.
  protected readonly scan = useReadinessScan()

  // First visit of the session → the bounded scan. Every later visit → the cheap staleness
  // probe against the cached snapshot, which is the whole reason it is cached (UC-X-02's own
  // api note: "do not full-scan every collection on each visit").
  ngOnInit() {
    void this.scan.ensureLoaded()
  }

  protected readonly sections = computed<IssueSection[]>(() => {
    const held = this.scan.snapshot()
    if (!held) return []
    return [
      section(
        'groupsWithoutTestActivity',
        held.groupsWithoutTestActivity,
        groupRow,
        held.counts.groups.examined,
        // C6/C7: nothing validates `parentActivity`, and an unresolvable one cannot be told
        // from a dangling local reference — so this check can only say the link EXISTS.
        t('dashboard.flags.groupsWithoutTestActivity.caveat'),
      ),
      section(
        'activitiesWithoutTeacher',
        held.activitiesWithoutTeacher,
        activityRow,
        held.counts.activities.examined,
      ),
      section(
        'personsWithoutEnrolmentOrDuty',
        held.personsWithoutEnrolmentOrDuty,
        personRow,
        held.counts.persons.examined,
      ),
      // Its empty message names the two holder collections in words rather than a number, so
      // it needs no count — the population sentence above already says the check is exact.
      section('danglingPersonReferences', held.danglingPersonReferences, referenceRow, 0),
    ]
  })

  /** Every collection's read threw: there is nothing to claim, not even zero. */
  protected readonly allFailed = computed(() => {
    const held = this.scan.snapshot()
    return held !== null && COLLECTIONS.every((name) => held.counts[name].failed)
  })

  private readonly issueTotal = computed(() =>
    this.sections().reduce((sum, current) => sum + current.total, 0),
  )

  /**
   * The all-clear — and the ONE place the "never claim ready" rule could be broken, so the
   * guard is explicit: no check may be withheld. A withheld check means we did not look, and
   * "nothing found" printed above a check that never ran is exactly the silent omission
   * decision D4 forbids. The copy itself then adds what the number does not mean.
   */
  protected readonly nothingFound = computed(
    () =>
      !this.allFailed() &&
      this.sections().length > 0 &&
      this.issueTotal() === 0 &&
      this.sections().every((current) => current.withheld === null),
  )

  /** Records read across all five collections — the scope `noIssues` is measured against. */
  protected readonly examinedTotal = computed(() => {
    const held = this.scan.snapshot()
    if (!held) return 0
    return COLLECTIONS.reduce((sum, name) => sum + held.counts[name].examined, 0)
  })

  /** A tile's number, or the honest words when the read was bounded or failed. */
  protected countLabel(name: ReadinessCollection): string {
    const held = this.scan.snapshot()
    if (!held) return ''
    const summary = held.counts[name]
    if (summary.failed) return t('dashboard.counts.failed')
    // "minst 400" rather than "400": the scan stopped with a cursor in hand, so the number is
    // a floor. There is no total field to ask for (openapi.yml has none).
    return summary.truncated
      ? t('dashboard.counts.atLeast', { count: summary.examined })
      : String(summary.examined)
  }

  protected readonly snapshotAt = computed(() => {
    const held = this.scan.snapshot()
    if (!held) return ''
    return t('dashboard.snapshotAt', {
      time: formatDateTime(held.startedAt.toISOString()),
    })
  })

  protected readonly scopeNotice = computed(() =>
    t('dashboard.scope', {
      records: READINESS_SCAN_BOUND,
      pages: READINESS_MAX_PAGES,
      pageSize: READINESS_PAGE_SIZE,
    }),
  )
}

// The Övervakning (Epic F) tab shell — introduced by UC-MON-02.
//
// ⚠ THERE IS NO "Borttagna entiteter" TAB, AND THAT IS DELIBERATE (UC-INF-33). Do not add
// one back: UC-MON-03 was withdrawn and `GET /deletedEntities` answers 404 on this gateway.
//
// WHY THE TAB IS A QUERY PARAM (`?tab=statistics`) AND NOT A CHILD ROUTE: a child route would
// cost the left-nav item its exact-active state (`aria-current` and the brand style), while
// the query keeps `/monitoring` exact-active and still makes the tab linkable and reloadable.
import { Component, computed, inject, input } from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { AppTabPanel, AppTabs } from '@/components/kit'
import type { TabDef } from '@/components/kit'
import { t } from '@/i18n'
import { LogListView } from './log-list-view'
import { StatisticsListView } from './statistics-list-view'

const LOGS_TAB = 'logs'
const STATISTICS_TAB = 'statistics'

/** The tabs that live in `?tab=`. The log tab is the default and carries NO param. */
const QUERY_TABS: readonly string[] = [STATISTICS_TAB]

@Component({
  selector: 'app-monitoring-view',
  imports: [AppTabs, AppTabPanel, LogListView, StatisticsListView],
  templateUrl: './monitoring-view.html',
  styleUrl: './monitoring-view.css',
})
export class MonitoringView {
  private readonly router = inject(Router)
  private readonly route = inject(ActivatedRoute)
  protected readonly t = t

  /** Query param `?tab=` (withComponentInputBinding); absent = logs. */
  readonly tab = input<string>()

  // The testid is named for the TAB VALUE, not its translated label (D23): the id a test
  // clicks and the `?tab=` value it then expects are one literal.
  protected readonly tabs = computed<TabDef[]>(() => [
    { value: LOGS_TAB, label: t('monitoring.tabs.logs'), testid: `tab-${LOGS_TAB}` },
    {
      value: STATISTICS_TAB,
      label: t('monitoring.tabs.statistics'),
      testid: `tab-${STATISTICS_TAB}`,
    },
  ])

  /**
   * The URL is the single source of truth. Anything that is not a `QUERY_TABS` value
   * (missing, stale, hand-edited, or a repeated param) reads as the log tab.
   */
  protected readonly activeTab = computed(() => {
    const tab: unknown = this.tab()
    return typeof tab === 'string' && QUERY_TABS.includes(tab) ? tab : LOGS_TAB
  })

  /**
   * `replaceUrl`, not a push: the tabs are views of one page, so Back keeps meaning
   * "previous page". The default tab clears the param, so `/monitoring` and
   * `/monitoring?tab=logs` never become two URLs for the same view.
   */
  protected setTab(value: string | undefined) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: value === LOGS_TAB ? {} : { tab: value },
      replaceUrl: true,
    })
  }
}

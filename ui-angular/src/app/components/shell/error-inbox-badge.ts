// UC-MON-05 — the nav badge and its inbox. Lives in the left nav (AppSidebar), which the shell
// renders twice; the poll is a singleton, so two badges cost ONE timer (useErrorInbox).
//
// REQ-UX-18 / §6.5: quiet chrome styled from the error tokens, never a primary button. The
// inbox itself is the kit's AppDrawer, which contributes only its ghost close button.
//
// The wrapper element is ALWAYS rendered, even with nothing to show, because this component
// owns the poll lifecycle; only the trigger is conditional (REQ-UX-06: an empty badge is noise).
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core'
import { RouterLink, RouterLinkActive } from '@angular/router'
import { LucideDynamicIcon } from '@lucide/angular'
import * as icons from '@/icons'
import type { LogEntry } from '@/api'
// ⚠ By PATH, not through the kit barrel (which would pull the whole kit into main), and used
// only inside the template's @defer block: the drawer (with ModalDialog) is then a lazy chunk
// fetched on the first open. AppBadge stays in main anyway, the dashboard uses it eagerly.
import { AppBadge } from '@/components/kit/app-badge'
import { AppDrawer } from '@/components/kit/app-drawer'
import { ERROR_POLL_LIMIT, useErrorInbox } from '@/composables/useErrorInbox'
import { t, te } from '@/i18n'
import { enumLabel } from '@/utils/enumLabel'
import { formatDateTime } from '@/utils/format'
import { resourceLink } from '@/utils/resourceLink'
import { VUE_LINK_ACTIVE } from './link-active'
import type { NavInstance } from './nav'

/** The blank treatment, shared with the log list and the five detail views. */
const BLANK = '—'

/**
 * What the resource cell reads: the localised EndPointsEnum label plus the id when both are
 * there, whichever half is present otherwise, the em dash when neither is. Via `enumLabel`
 * (UC-INF-45): an unlisted resourceType shows its raw value, never a dotted key path.
 */
function resourceText(entry: LogEntry): string {
  const type = entry.resourceType
    ? enumLabel({ t, te }, 'enums.resourceType', entry.resourceType)
    : ''
  return [type, entry.resourceId ?? ''].filter(Boolean).join(' ') || BLANK
}

/** `formatDateTime` returns '' for a missing or unparseable value; the key keeps the contract's spelling. */
function timeText(entry: LogEntry): string {
  return formatDateTime(entry.timeOfOccurance) || BLANK
}

@Component({
  selector: 'app-error-inbox-badge',
  imports: [RouterLink, RouterLinkActive, LucideDynamicIcon, AppBadge, AppDrawer],
  templateUrl: './error-inbox-badge.html',
  styleUrl: './error-inbox-badge.css',
})
export class ErrorInboxBadge {
  protected readonly icons = icons
  /**
   * WHICH of AppShell's two nav columns this badge sits in (NavInstance in ./nav.ts).
   * REQUIRED: a default would silently restore the duplicate this input exists to remove.
   */
  readonly instance = input.required<NavInstance>()

  protected readonly t = t
  protected readonly pollLimit = ERROR_POLL_LIMIT
  protected readonly linkActive = VUE_LINK_ACTIVE
  protected readonly inbox = useErrorInbox()
  protected readonly open = signal(false)

  /**
   * The rows the inbox renders, each with its link resolved once (resourceLink returns null
   * for an unroutable resource, which then renders as TEXT — UC-INF-58).
   */
  protected readonly inboxRows = computed(() =>
    this.inbox.unseen().map((row) => ({
      key: row.key,
      entry: row.entry,
      link: resourceLink(row.entry),
      resource: resourceText(row.entry),
      time: timeText(row.entry),
    })),
  )

  constructor() {
    // The badge's own lifetime starts and stops the poll; two badges share one timer
    // (reference-counted), and the last one torn down stops it.
    this.inbox.start()
    inject(DestroyRef).onDestroy(this.inbox.stop)
  }

  /**
   * EVERY id this component renders goes through here, including the drawer's: the shell
   * renders two badges, and nothing in the DOM stops both inboxes being open at once.
   */
  protected tid(id: string): string {
    return `${this.instance()}-${id}`
  }

  /** "Seen" is recorded on CLOSE (see useErrorInbox.markSeen), never on open. */
  protected setOpen(next: boolean) {
    if (this.open() && !next) this.inbox.markSeen()
    this.open.set(next)
  }
}

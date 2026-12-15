// UC-INF-46 — the app-level "this page does not exist" screen.
//
// THE DEFECT. Until the catch-all in app.routes.ts existed, an unknown URL rendered the
// shell with a COMPLETELY EMPTY <main>. REQ-UX-06 asks every screen to define its error
// state, and a blank landmark is not one.
//
// SAME SHAPE AS THE RECORD-LEVEL FAILURE STATES, deliberately (REQ-UX-15/22): the kit
// EmptyState with exactly one control in its action slot. No hand-rolled layout and no <h1>
// — matching OrganisationDetailView's `failed` branch rather than inventing a second
// error-page pattern.
//
// ⚠ THE COPY MAY NOT OVER-CLAIM. All the router knows is that no route matched, so the copy
// says the address matches no page and stops there. It never says the page was deleted.
//
// ⚠ NAVIGATE THROUGH THE ROUTER, NEVER BY HREF. The whole app lives under the /ui/ base
// href, so a hardcoded `/` would leave the SPA and land on the ingest gateway's own root.
// `router.navigate(['/'])` is resolved against the base for free.
import { Component, inject } from '@angular/core'
import { Router } from '@angular/router'
import { AppButton, EmptyState, EmptyStateAction } from '@/components/kit'
import { t } from '@/i18n'

@Component({
  selector: 'app-not-found-view',
  imports: [AppButton, EmptyState, EmptyStateAction],
  templateUrl: './not-found-view.html',
  styleUrl: './not-found-view.css',
})
export class NotFoundView {
  private readonly router = inject(Router)
  protected readonly t = t

  protected goToDashboard() {
    void this.router.navigate(['/'])
  }
}

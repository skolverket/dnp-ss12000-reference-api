// Per-route document.title (00 D11, WCAG 2.4.2): the breadcrumb trail, current page first,
// then index.html's own <title>. Built from existing i18n keys only, so it follows a locale
// switch. The record name a detail view publishes is left out on purpose: the title lands in
// browser history and screen shares, and some persons have a protected identity.
// Routes without a trail (dashboard, not-found) keep the plain index.html title.
import { Injectable, effect, inject, signal } from '@angular/core'
import { Title } from '@angular/platform-browser'
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router'
import { breadcrumbTrail } from '@/components/shell/app-breadcrumbs'

@Injectable()
export class PageTitle extends TitleStrategy {
  private readonly title = inject(Title)
  private readonly appName = this.title.getTitle()
  private readonly snapshot = signal<RouterStateSnapshot | null>(null)

  constructor() {
    super()
    effect(() => {
      const snapshot = this.snapshot()
      if (!snapshot) return
      const trail = breadcrumbTrail(snapshot.root, null).map((crumb) => crumb.label)
      this.title.setTitle([...trail.reverse(), this.appName].join(' – '))
    })
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.snapshot.set(snapshot)
  }
}

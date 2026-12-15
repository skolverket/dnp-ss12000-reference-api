import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core'
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withRouterConfig,
} from '@angular/router'
import { routes } from './app.routes'
import { PageTitle } from './page-title'

// Zoneless and OnPush are the Angular 22 defaults: no zone.js, no provideZoneChangeDetection.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // A Back the leave guard cancels steps forward again, as vue-router did; the default
      // ('replace') would overwrite the previous history entry with the form's URL.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    { provide: TitleStrategy, useClass: PageTitle },
  ],
}

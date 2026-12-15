import { Component } from '@angular/core'
import { AppShell } from './components/shell/app-shell'

// app.ts: the shell owns the whole layout, including the <router-outlet>.
@Component({
  selector: 'app-root',
  imports: [AppShell],
  templateUrl: './app.html',
})
export class App {}

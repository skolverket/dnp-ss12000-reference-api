// AppTabs has no Vue spec; these pin what replaced reka's Tabs (DOM state and keyboard).
import { Component, signal } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { describe, expect, it } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { AppTabPanel, AppTabs } from './app-tabs'
import type { TabDef } from './types'

@Component({
  imports: [AppTabs, AppTabPanel],
  template: `<app-tabs class="monitoring__tabs" [tabs]="tabs" [(value)]="active" ariaLabel="Flikar">
    <ng-template app-tab-panel="first"><p class="panel-first">Första</p></ng-template>
    <ng-template app-tab-panel="second"><p class="panel-second">Andra</p></ng-template>
    <ng-template app-tab-panel="third"><p class="panel-third">Tredje</p></ng-template>
  </app-tabs>`,
})
class Host {
  readonly tabs: TabDef[] = [
    { value: 'first', label: 'Ett', testid: 'tab-first' },
    { value: 'second', label: 'Två' },
    { value: 'third', label: 'Tre' },
  ]
  readonly active = signal<string | undefined>('first')
}

async function mountTabs() {
  const fixture = TestBed.createComponent(Host)
  await settle(fixture)
  const root = fixture.nativeElement as HTMLElement
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  return { fixture, root, tabs }
}

const key = (target: Element, name: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

describe('AppTabs — replaces reka Tabs (Angular port)', () => {
  it('renders reka’s tablist, tabs and panels with their state attributes', async () => {
    const { root, tabs } = await mountTabs()
    const host = root.querySelector('app-tabs')!
    expect(host.classList).toContain('app-tabs')
    expect(host.classList).toContain('monitoring__tabs')
    expect(host.hasAttribute('data-testid')).toBe(false)

    const list = root.querySelector('[role="tablist"]')!
    expect(list.classList).toContain('app-tabs__list')
    expect(list.getAttribute('aria-label')).toBe('Flikar')

    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(tabs.map((tab) => tab.getAttribute('data-state'))).toEqual([
      'active',
      'inactive',
      'inactive',
    ])
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    expect(tabs[0].getAttribute('data-testid')).toBe('tab-first')
    expect(tabs[1].hasAttribute('data-testid')).toBe(false)

    const panels = [...root.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
    // reka's TabsTrigger aria-controls, pointing at a panel that exists for inactive tabs too.
    tabs.forEach((tab, index) => {
      expect(tab.getAttribute('aria-controls')).toBe(panels[index].id)
      expect(root.querySelector(`#${tab.getAttribute('aria-controls')}`)).toBe(panels[index])
      expect(panels[index].getAttribute('aria-labelledby')).toBe(tab.id)
    })
    expect(panels.map((panel) => panel.hidden)).toEqual([false, true, true])
    expect(panels[0].getAttribute('aria-labelledby')).toBe(tabs[0].id)
    expect(panels[0].getAttribute('data-state')).toBe('active')
    // Only the selected panel's content is mounted (reka unmounted the others).
    expect(root.querySelector('.panel-first')).not.toBeNull()
    expect(root.querySelector('.panel-second')).toBeNull()
  })

  it('selects on click and writes the value back', async () => {
    const { fixture, root, tabs } = await mountTabs()
    tabs[1].click()
    await settle(fixture)

    expect(fixture.componentInstance.active()).toBe('second')
    expect(tabs[1].getAttribute('data-state')).toBe('active')
    expect(root.querySelector('.panel-first')).toBeNull()
    expect(root.querySelector('.panel-second')).not.toBeNull()
  })

  it('moves focus with wrapping arrows and Home/End, selection following focus', async () => {
    const { fixture, tabs } = await mountTabs()
    tabs[0].focus()

    key(tabs[0], 'ArrowLeft')
    expect(document.activeElement).toBe(tabs[2])
    expect(fixture.componentInstance.active()).toBe('third')

    key(tabs[2], 'ArrowRight')
    expect(document.activeElement).toBe(tabs[0])
    key(tabs[0], 'End')
    expect(document.activeElement).toBe(tabs[2])
    key(tabs[2], 'Home')
    expect(document.activeElement).toBe(tabs[0])
    key(tabs[0], 'ArrowRight')
    await settle(fixture)
    expect(fixture.componentInstance.active()).toBe('second')
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])
  })

  it('makes the first tab the Tab stop while no tab is selected', async () => {
    const { fixture, tabs } = await mountTabs()
    fixture.componentInstance.active.set(undefined)
    await settle(fixture)
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
  })
})

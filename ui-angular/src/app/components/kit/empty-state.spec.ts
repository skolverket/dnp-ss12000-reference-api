// EmptyState, AppBadge and AppSkeleton have no Vue spec; these pin their DOM and the slot
// detection that replaced Vue's `$slots.x` checks.
import { Component, input } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { describe, expect, it } from 'vitest'
import { settle } from '../../../testing/mountWithI18n'
import { AppBadge } from './app-badge'
import { AppSkeleton } from './app-skeleton'
import { EmptyState, EmptyStateAction, EmptyStateIcon } from './empty-state'

@Component({
  imports: [EmptyState, EmptyStateIcon, EmptyStateAction],
  template: `<app-empty-state [message]="'Inga grupper.'" [description]="description()">
    @if (slots()) {
      <svg app-empty-state-icon class="icon"></svg>
    }
    @if (slots()) {
      <button type="button" app-empty-state-action>Skapa</button>
    }
  </app-empty-state>`,
})
class EmptyHost {
  readonly slots = input(false)
  readonly description = input<string>()
}

async function mount<T>(component: new () => T, inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(component)
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value)
  await settle(fixture)
  return fixture.nativeElement as HTMLElement
}

describe('EmptyState (Angular port)', () => {
  it('renders only the message without slots or description', async () => {
    const root = await mount(EmptyHost)
    const state = root.querySelector('.empty-state')!
    expect([...state.children].map((child) => child.className)).toEqual(['empty-state__message'])
    expect(state.textContent?.trim()).toBe('Inga grupper.')
  })

  it('wraps the icon and action slots and shows the description', async () => {
    const root = await mount(EmptyHost, { slots: true, description: 'Skapa den första.' })
    const state = root.querySelector('.empty-state')!
    expect([...state.children].map((child) => child.className)).toEqual([
      'empty-state__icon',
      'empty-state__message',
      'empty-state__description',
      'empty-state__action',
    ])
    expect(root.querySelector('.empty-state__icon > svg')).not.toBeNull()
    expect(root.querySelector('.empty-state__action > button')!.textContent).toBe('Skapa')
  })
})

@Component({
  imports: [AppBadge],
  template: `<span app-badge class="dashboard__badge" [variant]="variant()">3 fel</span>`,
})
class BadgeHost {
  readonly variant = input<'error' | 'warning' | 'info' | 'success' | 'neutral'>('neutral')
}

describe('AppBadge (Angular port)', () => {
  it.each([
    ['error', 'lucide-circle-alert'],
    ['warning', 'lucide-triangle-alert'],
    ['info', 'lucide-info'],
    ['success', 'lucide-circle-check'],
  ] as const)('renders the %s variant with its icon', async (variant, icon) => {
    const badge = (await mount(BadgeHost, { variant })).querySelector('span')!
    expect([...badge.classList]).toEqual(
      expect.arrayContaining(['app-badge', `app-badge--${variant}`, 'dashboard__badge']),
    )
    expect(badge.querySelector('.app-badge__icon')!.classList).toContain(icon)
    expect(badge.textContent?.trim()).toBe('3 fel')
  })

  it('renders neutral without an icon', async () => {
    const badge = (await mount(BadgeHost)).querySelector('span')!
    expect(badge.classList).toContain('app-badge--neutral')
    expect(badge.querySelector('svg')).toBeNull()
  })
})

@Component({
  imports: [AppSkeleton],
  template: `<app-skeleton class="detail__title" [lines]="3" /> <app-skeleton block />`,
})
class SkeletonHost {}

describe('AppSkeleton (Angular port)', () => {
  it('is the aria-hidden skeleton box itself, with N lines or one block', async () => {
    const root = await mount(SkeletonHost)
    const [lines, block] = root.querySelectorAll('app-skeleton')

    expect(lines.className).toContain('app-skeleton')
    expect(lines.classList).toContain('detail__title')
    expect(lines.getAttribute('aria-hidden')).toBe('true')
    expect(lines.querySelectorAll('.app-skeleton__line')).toHaveLength(3)

    expect(block.classList).toContain('app-skeleton--block')
    expect(block.children).toHaveLength(0)
  })
})

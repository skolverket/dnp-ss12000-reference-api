// DOM helpers shared by the specs (they were copied into each one).
import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { Router } from '@angular/router'
import { vi } from 'vitest'
import { useToast } from '@/components/kit/useToast'
import { settle } from './mountWithI18n'

/** `textContent`, NOT trimmed (VTU's `text()` was): trim where a test compares exactly. */
export const text = (el: Element | null | undefined) => el?.textContent ?? ''

/**
 * A fresh in-memory `localStorage` for ONE test (test-setup.ts unstubs it afterwards). Every
 * spec file shares one module graph and one real storage, so a test that stores a setting
 * through the real one would hand it to whichever test runs next.
 */
export function stubLocalStorage() {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  })
}

/** Empty the module-level toast queue (test-setup.ts does this after every test). */
export function clearToasts() {
  const { toasts, dismiss } = useToast()
  for (const toast of toasts()) dismiss(toast.id)
}

/**
 * The user actions the routed view specs share, each followed by a render. `fixture` is a
 * getter because those specs create a new harness in every test.
 */
export function userActions(fixture: () => ComponentFixture<unknown>) {
  return {
    click: async (el: Element) => {
      ;(el as HTMLElement).click()
      await settle(fixture())
    },
    /** VTU `setValue`: write the value, fire `input`, let Angular render. */
    setValue: async (el: Element, value: string) => {
      ;(el as HTMLInputElement).value = value
      el.dispatchEvent(new Event('input'))
      await settle(fixture())
    },
    submit: async (root: Element) => {
      root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
      await settle(fixture())
    },
    /**
     * Start a navigation WITHOUT awaiting it: the leave guard may hold it (Vue `router.push`).
     * NOT `settle`: a held navigation is a pending task, so `whenStable()` would wait for it.
     */
    navigate: async (url: string) => {
      void TestBed.inject(Router).navigateByUrl(url)
      await new Promise((resolve) => setTimeout(resolve))
      fixture().detectChanges()
    },
  }
}

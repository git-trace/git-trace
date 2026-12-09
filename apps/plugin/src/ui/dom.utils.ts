// Small DOM helpers for the panel and the merge editor.
import { ICONS, type IconName } from './icons.constants.ts'

export const $ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T => root.querySelector(sel) as T

export const $$ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T[] => [...root.querySelectorAll<T>(sel)]

export const icon = (name: IconName, cls = ''): string =>
  `<svg class="c-icon ${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`

/** Fills every empty [data-icon] element under root with its icon. */
export const applyIcons = (root: ParentNode = document): void => {
  for (const el of $$('[data-icon]', root)) {
    if (!el.firstElementChild)
      el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon as IconName))
  }
}

/** The element under an event's target matching sel, typed, or null. */
export const closest = <T extends HTMLElement = HTMLElement>(e: Event, sel: string): T | null => {
  const t = e.target
  return t instanceof Element ? (t.closest(sel) as T | null) : null
}

/** Reads a JSON preference from localStorage; the fallback when it is missing or unreadable. */
export const readPref = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export const writePref = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or disabled: the preference only lasts this session
  }
}

/** Runs fn at most once per animation frame. */
export const rafThrottle = (fn: () => void): (() => void) => {
  let frame = 0
  return () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      fn()
    })
  }
}

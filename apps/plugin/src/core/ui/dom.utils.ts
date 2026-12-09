// Small DOM and storage helpers for the panel and the editor tabs.
import { ICONS, type IconName } from './icons.constants.ts'

export const $ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T => root.querySelector(sel) as T

export const $$ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T[] => Array.from(root.querySelectorAll<T>(sel))

// Attributes of the <svg> that wraps every icon; the artwork in ICONS is drawn for this setup.
const SVG_ATTRS: Record<string, string> = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.4',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
}
const SVG_ATTR_TEXT = Object.entries(SVG_ATTRS)
  .map(([name, value]) => `${name}="${value}"`)
  .join(' ')

/** Markup of one icon; `cls` adds classes next to the base c-icon. */
export const icon = (name: IconName, cls = ''): string =>
  `<svg class="c-icon ${cls}" ${SVG_ATTR_TEXT}>${ICONS[name]}</svg>`

/** Draws the icon named by data-icon into every element under root that has no content yet. */
export const applyIcons = (root: ParentNode = document): void => {
  $$('[data-icon]', root)
    .filter((slot) => !slot.firstElementChild)
    .forEach((slot) => slot.insertAdjacentHTML('afterbegin', icon(slot.dataset.icon as IconName)))
}

/** The nearest element matching sel at or above an event's target (typed), or null. */
export const closest = <T extends HTMLElement = HTMLElement>(e: Event, sel: string): T | null => {
  if (!(e.target instanceof Element)) return null
  return e.target.closest(sel) as T | null
}

/** A JSON value from localStorage; `fallback` when it is absent or cannot be read. */
export const readPref = <T>(key: string, fallback: T): T => {
  try {
    const stored = localStorage.getItem(key)
    if (stored === null) return fallback
    return JSON.parse(stored) as T
  } catch {
    return fallback
  }
}

export const writePref = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage unavailable or full: the preference lasts for this session only
  }
}

/** Wraps fn so that bursts of calls run it once, on the next animation frame. */
export const rafThrottle = (fn: () => void): (() => void) => {
  let queued = 0
  return () => {
    if (queued) return
    queued = requestAnimationFrame(() => {
      queued = 0
      fn()
    })
  }
}

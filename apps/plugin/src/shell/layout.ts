// Panel layout: tabs, draggable splitters with remembered sizes, and the narrow (stacked) mode the
// panel switches to in a slim sidebar.
import { $, $$, readPref, writePref } from '../core/ui/dom.utils.ts'
import { refreshLogRows } from '../modules/log/ui/log.view.ts'
import { loadBoard } from '../modules/worktrees/ui/board.view.ts'
import { loadStatus } from '../modules/changes/ui/changes.view.ts'
import { toastError } from '../core/ui/overlay.ts'
import { state, type Tab } from './panel.store.ts'
import { PREF_KEYS } from '../core/ui/ui.constants.ts'

const NARROW_PX = 760

export const setTab = (tab: Tab): void => {
  state.tab = tab
  for (const t of $$('.c-tab')) {
    const on = t.dataset.tab === tab
    t.classList.toggle('is-active', on)
    t.setAttribute('aria-selected', String(on))
  }
  $('#logView').hidden = tab !== 'log'
  $('#changesView').hidden = tab !== 'changes'
  $('#boardView').hidden = tab !== 'board'
  if (tab === 'changes' && state.repo)
    void loadStatus().catch((err) => toastError('Could not read changes', err))
  if (tab === 'board') void loadBoard(true)
}

const setSize = (name: string, value: string): void =>
  document.documentElement.style.setProperty(`--${name}`, value)

const clamp = (v: number, lo: number, hi: number): number =>
  Math.round(Math.min(Math.max(v, lo), hi))

/** The CSS variable a splitter drag sets, and its value at the pointer. */
const sizeAt = (which: string, rect: DOMRect, e: PointerEvent): [string, string] => {
  if (state.narrow) {
    const name = which === 'changes' ? 'changes-h' : 'details-h'
    return [name, `${clamp(rect.bottom - e.clientY, 80, rect.height - 120)}px`]
  }
  if (which === 'branches')
    return ['branches-w', `${clamp(e.clientX - rect.left, 120, rect.width * 0.5)}px`]
  if (which === 'details')
    return ['details-w', `${clamp(rect.right - e.clientX, 200, rect.width * 0.6)}px`]
  return ['changes-w', `${clamp(e.clientX - rect.left, 200, rect.width * 0.7)}px`]
}

const setupSplitters = (): void => {
  for (const [k, v] of Object.entries(readPref<Record<string, string>>(PREF_KEYS.sizes, {})))
    setSize(k, v)
  for (const sp of $$('.c-splitter')) {
    sp.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      const rect = (sp.parentElement as HTMLElement).getBoundingClientRect()
      let last: [string, string] | null = null
      sp.classList.add('is-dragging')
      sp.setPointerCapture(e.pointerId)
      const move = (ev: PointerEvent): void => {
        last = sizeAt(sp.dataset.split as string, rect, ev)
        setSize(...last)
      }
      const up = (): void => {
        sp.classList.remove('is-dragging')
        sp.removeEventListener('pointermove', move)
        sp.removeEventListener('pointerup', up)
        if (last)
          writePref(PREF_KEYS.sizes, { ...readPref(PREF_KEYS.sizes, {}), [last[0]]: last[1] })
      }
      sp.addEventListener('pointermove', move)
      sp.addEventListener('pointerup', up)
    })
    // Double click restores the default size.
    sp.addEventListener('dblclick', () => {
      const sizes = readPref<Record<string, string>>(PREF_KEYS.sizes, {})
      for (const k of Object.keys(sizes))
        if (k.startsWith(sp.dataset.split as string)) {
          document.documentElement.style.removeProperty(`--${k}`)
          delete sizes[k]
        }
      writePref(PREF_KEYS.sizes, sizes)
    })
  }
}

const setupNarrow = (): void => {
  const app = $('#app')
  const check = (): void => {
    const narrow = app.clientWidth < NARROW_PX
    if (narrow === state.narrow) return
    state.narrow = narrow
    app.classList.toggle('is-narrow', narrow)
    refreshLogRows()
  }
  new ResizeObserver(check).observe(app)
  check()
}

export const initLayout = (): void => {
  for (const t of $$('.c-tab')) t.addEventListener('click', () => setTab(t.dataset.tab as Tab))
  $('#toggleBranches').addEventListener('click', () => {
    const open = $('#logView').classList.toggle('is-branches-open')
    $('#toggleBranches').classList.toggle('is-on', open)
    if (open) $('#branchFilter').focus()
  })
  setupSplitters()
  setupNarrow()
}

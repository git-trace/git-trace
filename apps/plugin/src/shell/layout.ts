// Panel layout: the tabs, splitters whose sizes are remembered, and the stacked "narrow" mode used
// when the sidebar is slim.
import { $, $$, readPref, writePref } from '../core/ui/dom.utils.ts'
import { refreshLogRows } from '../modules/log/ui/log.view.ts'
import { loadBoard } from '../modules/worktrees/ui/board.view.ts'
import { loadStatus } from '../modules/changes/ui/changes.view.ts'
import { toastError } from '../core/ui/overlay.ts'
import { state, type Tab } from './panel.store.ts'
import { PREF_KEYS } from '../core/ui/ui.constants.ts'

/** Below this width of the panel the log, details and changes stack vertically. */
const NARROW_BELOW_PX = 760

const TAB_PANES: Record<Tab, string> = {
  log: '#logView',
  changes: '#changesView',
  board: '#boardView',
}

/** Shows one tab, hides the others, and loads the data the newly shown tab needs. */
export const setTab = (tab: Tab): void => {
  state.tab = tab
  $$('.c-tab').forEach((button) => {
    const active = button.dataset.tab === tab
    button.classList.toggle('is-active', active)
    button.setAttribute('aria-selected', String(active))
  })
  for (const [name, selector] of Object.entries(TAB_PANES)) $(selector).hidden = name !== tab
  if (tab === 'changes' && state.repo) {
    const reportFailure = (err: unknown): void => toastError('Could not read changes', err)
    void loadStatus().catch(reportFailure)
  }
  if (tab === 'board') void loadBoard(true)
}

// Splitters ---------------------------------------------------------------------------------------

type SizeVar = { name: string; value: string }
type SizeStore = Record<string, string>

const applySize = ({ name, value }: SizeVar): void => {
  const { style } = document.documentElement
  style.setProperty(`--${name}`, value)
}

const clampPx = (value: number, min: number, max: number): string =>
  `${Math.round(Math.min(Math.max(value, min), max))}px`

/** The CSS variable a drag of the splitter `which` sets, and its value for the pointer position. */
const sizeUnderPointer = (which: string, box: DOMRect, e: PointerEvent): SizeVar => {
  if (state.narrow) {
    // Stacked: every splitter resizes the pane below it, measured from the bottom edge.
    const name = which === 'changes' ? 'changes-h' : 'details-h'
    return { name, value: clampPx(box.bottom - e.clientY, 80, box.height - 120) }
  }
  const fromLeft = e.clientX - box.left
  switch (which) {
    case 'branches':
      return { name: 'branches-w', value: clampPx(fromLeft, 120, box.width * 0.5) }
    case 'details':
      return { name: 'details-w', value: clampPx(box.right - e.clientX, 200, box.width * 0.6) }
    default:
      return { name: 'changes-w', value: clampPx(fromLeft, 200, box.width * 0.7) }
  }
}

const savedSizes = (): SizeStore => readPref<SizeStore>(PREF_KEYS.sizes, {})

/** Starts dragging a splitter on pointerdown; the size is saved when the pointer is released. */
const beginDrag = (handle: HTMLElement, down: PointerEvent): void => {
  down.preventDefault()
  const box = (handle.parentElement as HTMLElement).getBoundingClientRect()
  const which = handle.dataset.split as string
  const gesture = new AbortController()
  let latest: SizeVar | null = null
  handle.classList.add('is-dragging')
  handle.setPointerCapture(down.pointerId)
  handle.addEventListener(
    'pointermove',
    (e) => {
      latest = sizeUnderPointer(which, box, e)
      applySize(latest)
    },
    { signal: gesture.signal },
  )
  handle.addEventListener(
    'pointerup',
    () => {
      gesture.abort()
      handle.classList.remove('is-dragging')
      if (latest) writePref(PREF_KEYS.sizes, { ...savedSizes(), [latest.name]: latest.value })
    },
    { signal: gesture.signal },
  )
}

/** Forgets the saved sizes that belong to a splitter, so its panes return to the stylesheet's size. */
const resetSplitter = (handle: HTMLElement): void => {
  const which = handle.dataset.split as string
  const sizes = savedSizes()
  for (const name of Object.keys(sizes).filter((key) => key.startsWith(which))) {
    document.documentElement.style.removeProperty(`--${name}`)
    delete sizes[name]
  }
  writePref(PREF_KEYS.sizes, sizes)
}

const setupSplitters = (): void => {
  for (const [name, value] of Object.entries(savedSizes())) applySize({ name, value })
  for (const handle of $$('.c-splitter')) {
    handle.addEventListener('pointerdown', (e) => beginDrag(handle, e))
    handle.addEventListener('dblclick', () => resetSplitter(handle))
  }
}

// Narrow mode -------------------------------------------------------------------------------------

const watchWidth = (): void => {
  const shell = $('#app')
  const measure = (): void => {
    const narrow = shell.clientWidth < NARROW_BELOW_PX
    if (narrow === state.narrow) return
    state.narrow = narrow
    shell.classList.toggle('is-narrow', narrow)
    setBranchesOpen(false)
    refreshLogRows()
  }
  new ResizeObserver(measure).observe(shell)
  measure()
}

// Branch drawer (narrow mode) -----------------------------------------------------------------------

/** Opens or closes the branch drawer and keeps its toggle button in step. */
export const setBranchesOpen = (open: boolean): void => {
  $('#logView').classList.toggle('is-branches-open', open)
  $('#toggleBranches').classList.toggle('is-on', open)
}

const flipBranchDrawer = (): void => {
  const open = !$('#logView').classList.contains('is-branches-open')
  setBranchesOpen(open)
  if (open) $('#branchFilter').focus()
}

const setupBranchDrawer = (): void => {
  const view = $('#logView')
  $('#toggleBranches').addEventListener('click', flipBranchDrawer)
  // The open drawer covers its own toggle. The scrim beside it is the view's ::after, so a press
  // there targets the view itself: that closes the drawer without reaching the log underneath.
  view.addEventListener('pointerdown', (e) => {
    if (e.target === view) setBranchesOpen(false)
  })
  $('#branchesPane').addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') setBranchesOpen(false)
  })
}

export const initLayout = (): void => {
  $$('.c-tab').forEach((button) => {
    button.addEventListener('click', () => setTab(button.dataset.tab as Tab))
  })
  setupBranchDrawer()
  setupSplitters()
  watchWidth()
}

// The quick-pick: a search box over a grouped list, opened under the button that asked for it (the
// branch chip, the sync menu) to pick one item with the keyboard or the mouse. One is open at a time;
// long lists are virtual, so thousands of remote branches stay smooth.
import { $, closest, icon } from './dom.utils.ts'
import { esc } from './format.utils.ts'
import { closePopups, onClosePopups } from './overlay.ts'
import {
  type QuickPickItem,
  type QuickPickRow,
  filterItems,
  firstHighlight,
  stepPickable,
  toRows,
} from './quick-pick.utils.ts'
import { type VirtualList, createVirtualList } from './virtual-list.ts'

export type { QuickPickItem } from './quick-pick.utils.ts'

export type QuickPickOptions<T> = {
  /** Opens under this element; null (or a hidden one) puts it at the top centre of the panel. */
  anchor: HTMLElement | null
  placeholder: string
  /** A function gets the query, for items that depend on it ("Create new branch 'x'"). */
  items: QuickPickItem<T>[] | ((query: string) => QuickPickItem<T>[])
  onPick: (value: T, query: string) => unknown
  /** Shown when nothing matches. */
  empty?: string
}

/** Height of every row, header or item; the stylesheet sets the same (_c-quick-pick.css). */
const ROW_HEIGHT = 28
const EDGE_PX = 6
const NO_MATCH = 'No match'

type Session = {
  options: QuickPickOptions<unknown>
  rows: QuickPickRow<unknown>[]
  active: number | null
}

let root: HTMLElement | null = null
let list: VirtualList | null = null
let session: Session | null = null
let stopOutside: (() => void) | null = null

const input = (): HTMLInputElement => $<HTMLInputElement>('.c-qp_input', root ?? undefined)

const rowHtml = (i: number): string => {
  const row = session?.rows[i]
  if (!row) return ''
  if (row.kind === 'group')
    return `<div class="c-qp_group" role="presentation">${esc(row.label)}</div>`
  const { item } = row
  const active = i === session?.active
  const classes = [
    'c-qp_item',
    active && 'is-active',
    item.current && 'is-current',
    item.disabled && 'is-disabled',
  ]
  const tip = item.disabled ? item.why : item.detail
  const attrs = [
    `class="${classes.filter(Boolean).join(' ')}"`,
    `id="qp-row-${i}" data-i="${i}" role="option" aria-selected="${active}"`,
    item.disabled ? 'aria-disabled="true"' : '',
    tip ? `title="${esc(tip)}"` : '',
  ]
  const cells = [
    `<span class="c-qp_ico">${item.icon ? icon(item.icon) : ''}</span>`,
    `<span class="c-qp_label">${esc(item.label)}</span>`,
    item.description ? `<span class="c-qp_desc">${esc(item.description)}</span>` : '',
    `<span class="c-qp_detail">${esc(item.detail ?? '')}</span>`,
    item.current ? `<span class="c-qp_tick">${icon('check')}</span>` : '',
  ]
  return `<div ${attrs.filter(Boolean).join(' ')}>${cells.join('')}</div>`
}

const showActive = (): void => {
  if (!session || !list) return
  list.refresh()
  if (session.active !== null) list.scrollTo(session.active)
  const id = session.active === null ? '' : `qp-row-${session.active}`
  input().setAttribute('aria-activedescendant', id)
}

/** Recomputes the rows for the text in the search box and puts the highlight back at the start. */
const refilter = (): void => {
  if (!session || !list || !root) return
  const query = input().value
  const source = session.options.items
  const items = typeof source === 'function' ? source(query) : source
  session.rows = toRows(filterItems(items, query))
  session.active = firstHighlight(session.rows, query)
  $('.c-qp_list', root).scrollTop = 0
  list.setCount(session.rows.length)
  const empty = $('.c-qp_empty', root)
  empty.hidden = session.rows.length > 0
  empty.textContent = session.options.empty ?? NO_MATCH
  showActive()
}

export const closeQuickPick = (): void => {
  if (!session) return
  session.options.anchor?.setAttribute('aria-expanded', 'false')
  session = null
  if (root) root.hidden = true
  stopOutside?.()
  stopOutside = null
}

/** Closes first, then runs the choice: it may open a dialog or another quick-pick. */
const pick = (index: number | null): void => {
  const row = index === null ? undefined : session?.rows[index]
  if (!session || row?.kind !== 'item' || row.item.disabled) return
  const { onPick, anchor } = session.options
  const query = input().value
  closeQuickPick()
  // The search box is gone: give the focus back to the button, unless the choice opens a dialog.
  anchor?.focus()
  void onPick(row.item.value, query)
}

const move = (dir: 1 | -1): void => {
  if (!session) return
  const next = stepPickable(session.rows, session.active, dir)
  if (next === null) return
  session.active = next
  showActive()
}

const onKey = (e: KeyboardEvent): void => {
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      move(e.key === 'ArrowDown' ? 1 : -1)
      break
    case 'Enter':
      pick(session?.active ?? null)
      break
    case 'Escape': {
      const anchor = session?.options.anchor
      closeQuickPick()
      anchor?.focus()
      break
    }
    default:
      return
  }
  e.preventDefault()
  e.stopPropagation()
}

/** Hovering moves the highlight, but never onto a row that cannot be picked. */
const onHover = (e: MouseEvent): void => {
  const row = closest(e, '.c-qp_item:not(.is-disabled)')
  if (!session || !row) return
  const index = Number(row.dataset.i)
  if (index === session.active) return
  session.active = index
  showActive()
}

const build = (): HTMLElement => {
  const box = document.createElement('div')
  box.className = 'c-qp'
  box.setAttribute('role', 'dialog')
  box.hidden = true
  box.innerHTML = [
    `<label class="c-search">${icon('search')}`,
    '<input class="c-qp_input" autocomplete="off" spellcheck="false" role="combobox"',
    ' aria-expanded="true" aria-controls="qpList" aria-autocomplete="list" /></label>',
    '<div class="c-qp_list" id="qpList" role="listbox"></div>',
    '<div class="c-qp_empty" hidden></div>',
  ].join('')
  document.body.append(box)
  const scroller = $('.c-qp_list', box)
  list = createVirtualList({ scroller, rowHeight: ROW_HEIGHT, render: rowHtml })
  scroller.addEventListener('mousemove', onHover)
  scroller.addEventListener('click', (e) => {
    const row = closest(e, '.c-qp_item')
    if (row) pick(Number(row.dataset.i))
  })
  const field = $<HTMLInputElement>('.c-qp_input', box)
  field.addEventListener('input', refilter)
  field.addEventListener('keydown', onKey)
  onClosePopups(closeQuickPick)
  return box
}

const isShown = (el: HTMLElement | null): el is HTMLElement =>
  el !== null && el.getClientRects().length > 0

const place = (box: HTMLElement, anchor: HTMLElement | null): void => {
  if (!isShown(anchor)) {
    Object.assign(box.style, { top: '8px', left: `${(innerWidth - box.offsetWidth) / 2}px` })
    return
  }
  const at = anchor.getBoundingClientRect()
  const left = Math.max(EDGE_PX, Math.min(at.left, innerWidth - box.offsetWidth - EDGE_PX))
  Object.assign(box.style, { top: `${at.bottom + 4}px`, left: `${left}px` })
}

/** Opens a quick-pick; opening the same one again from the same anchor while it is open closes it. */
export const openQuickPick = <T>(options: QuickPickOptions<T>): void => {
  // Toggling needs the same picker from the same anchor: Pull from… and Push to… share the "…" button.
  const open = session?.options
  const toggledOff =
    open !== undefined &&
    options.anchor !== null &&
    open.anchor === options.anchor &&
    open.placeholder === options.placeholder
  closePopups()
  if (toggledOff) return
  root ??= build()
  const box = root
  session = { options: options as QuickPickOptions<unknown>, rows: [], active: null }
  const field = input()
  field.value = ''
  field.placeholder = options.placeholder
  box.setAttribute('aria-label', options.placeholder)
  box.hidden = false
  place(box, options.anchor)
  options.anchor?.setAttribute('aria-expanded', 'true')
  refilter()
  field.focus()

  // A press outside closes it; one on the anchor is left to the anchor's own click, which toggles.
  const onOutside = (e: MouseEvent): void => {
    const target = e.target as Node
    if (!box.contains(target) && !options.anchor?.contains(target)) closeQuickPick()
  }
  document.addEventListener('mousedown', onOutside, true)
  stopOutside = () => document.removeEventListener('mousedown', onOutside, true)
}

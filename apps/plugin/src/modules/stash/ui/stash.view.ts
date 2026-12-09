// The Stashes group under the working-tree changes (newest first, with quick apply and drop) and the
// pane that shows one stash's diff. Dialogs for the writes live in stash.dialogs.ts.
import type { Stash } from '#src/modules/stash/stash.types.ts'
import { icon, writePref } from '../../../core/ui/dom.utils.ts'
import { diffMessage, showDiff, statsHtml } from '../../diff/ui/diff.view.ts'
import { esc, relativeTime } from '../../../core/ui/format.utils.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { STASH_TEXT } from './stash.constants.ts'
import { stashKey, stashTitle, stashTooltip } from './stash.format.ts'

type Attrs = Record<string, string | number>

/** One element: classes, attributes (escaped) and already-built inner markup. */
const el = (tag: string, cls: string, inner = '', attrs: Attrs = {}): string => {
  const extra = Object.entries(attrs).map(([name, value]) => ` ${name}="${esc(value)}"`)
  return `<${tag} class="${cls}"${extra.join('')}>${inner}</${tag}>`
}

export const iconBtn = (name: Parameters<typeof icon>[0], title: string, attrs: string): string => {
  const label = esc(title)
  return `<button class="c-icon_btn" aria-label="${label}" title="${label}" ${attrs}>${icon(name)}</button>`
}

/** A small icon button that triggers panel action `action` (for list row `index`, when given). */
const actionBtn = (
  name: Parameters<typeof icon>[0],
  title: string,
  action: string,
  index?: number,
): string =>
  iconBtn(name, title, `data-a="${action}"${index === undefined ? '' : ` data-k="${index}"`}`)

const groupHeader = (count: number, open: boolean, canStash: boolean): string => {
  const caret = el('span', open ? 'c-group_caret is-open' : 'c-group_caret', icon('chevron'))
  const counter = el('span', 'c-group_n', String(count || ''))
  const push = canStash ? actionBtn('stash', 'Stash changes…', 'stashPush') : ''
  const inner = [caret, 'Stashes', counter, el('span', 'l-spacer'), push].join('')
  return el('div', 'c-group is-stash', inner, {
    'data-a': 'toggleStashes',
    title: open ? 'Collapse' : 'Expand',
  })
}

const stashRow = (s: Stash, index: number): string => {
  const actions = [
    actionBtn('check', 'Apply (keep the stash)', 'stashApply', index),
    actionBtn('trash', 'Drop…', 'stashDrop', index),
  ].join('')
  const cells = [
    el('span', 'c-st', icon('stash')),
    el('span', 'c-file_name', esc(stashTitle(s))),
    el('span', 'c-file_dir', esc(relativeTime(s.date * 1000))),
    el('span', 'c-file_acts', actions),
  ]
  const cls = state.changeSel === stashKey(s) ? 'c-file is-stash is-selected' : 'c-file is-stash'
  return el('div', cls, cells.join(''), { 'data-stash': index, title: stashTooltip(s) })
}

/** The group header and rows; the header offers "Stash changes…" while there is something to stash. */
export const stashSectionHtml = (anyChanges: boolean): string => {
  const { stashes, stashesOpen } = state
  if (stashes.length === 0 && !anyChanges) return ''
  const header = groupHeader(stashes.length, stashesOpen, anyChanges)
  if (!stashesOpen) return header
  if (stashes.length === 0) return header + el('div', 'c-muted c-stash_none', STASH_TEXT.emptyList)
  return header + stashes.map(stashRow).join('')
}

export const toggleStashes = (): void => {
  const open = !state.stashesOpen
  state.stashesOpen = open
  writePref(PREF_KEYS.stashesOpen, open)
}

const diffPaneShell = (s: Stash): string => {
  const head = [
    el('span', 'c-st', icon('stash')),
    el('span', 'c-pane_title', esc(stashTitle(s)), { title: s.message }),
    el('span', 'js-stats'),
    el('span', 'c-muted', esc(s.ref)),
  ]
  return el('div', 'c-pane_head', head.join('')) + el('div', 'c-diff')
}

/** Fills the pane with one stash's diff; a result that arrives after another stash was picked is dropped. */
export const showStashDiff = async (pane: HTMLElement, s: Stash): Promise<void> => {
  const key = stashKey(s)
  const stillShown = (): boolean => pane.getAttribute('data-key') === key
  pane.setAttribute('data-key', key)
  pane.innerHTML = diffPaneShell(s)
  const host = pane.querySelector<HTMLElement>('.c-diff')
  if (!host) return
  diffMessage(host, 'Loading…')
  try {
    const stash = s.ref
    const res = await git('git.diff', { stash })
    if (!stillShown()) return
    const slot = pane.querySelector('.js-stats')
    if (slot) slot.innerHTML = statsHtml(showDiff(host, res, { files: true }))
  } catch (err) {
    diffMessage(host, errorText(err))
  }
}

/** Reloads the list; true when it changed (and the panel should redraw). */
export const loadStashes = async (): Promise<boolean> => {
  const askedFor = state.repo
  const fresh = await git('git.stashes')
  if (askedFor !== state.repo) return false
  const fingerprint = JSON.stringify(fresh)
  if (fingerprint === state.sig.stashes) return false
  state.sig.stashes = fingerprint
  state.stashes = fresh
  return true
}

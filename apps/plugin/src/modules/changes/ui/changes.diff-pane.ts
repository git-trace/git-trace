// The diff area next to the changes list: the diff of one working-tree file, shown in the panel or
// opened in an editor tab.
import { $ } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { git, state, type ChangeGroup, type ChangeRow } from '../../../shell/panel.store.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { diffMessage, statsHtml } from '../../diff/ui/diff.view.ts'
import { showFileDiff } from '../../diff/ui/image-diff.ts'
import { tag } from '../../log/ui/markup.ts'
import { EMPTY_PANE_HTML, diffEl, rowKey } from './changes.dom.ts'

/** Empties the pane (or fills it with a notice) and forgets which file it showed. */
export const clearChangesDiff = (html = EMPTY_PANE_HTML): void => {
  const pane = diffEl()
  delete pane.dataset.key
  pane.innerHTML = html
}

/** The request that asks the worker for the diff of a row. */
export const diffQuery = (row: ChangeRow) => {
  const staged = row.group === 'staged'
  return {
    path: row.path,
    oldPath: staged ? row.oldPath : undefined,
    staged,
    untracked: row.group === 'untracked',
  }
}

const GROUP_CAPTION: Record<ChangeGroup, string> = {
  conflicts: 'Conflict',
  staged: 'Staged',
  unstaged: 'Working tree',
  untracked: 'New file',
}

const paneFrame = (row: ChangeRow): string => {
  const letter = row.status === '?' ? 'N' : row.status
  const head = [
    tag('span', { class: `c-st is-${letter}` }, esc(letter)),
    tag('span', { class: 'c-pane_title', title: row.path }, esc(row.path)),
    tag('span', { class: 'js-stats' }),
    tag('span', { class: 'c-muted' }, GROUP_CAPTION[row.group]),
  ]
  return tag('div', { class: 'c-pane_head' }, head.join('')) + tag('div', { class: 'c-diff' })
}

/** Shows the diff of a row. A quiet call is a background refresh: it keeps the scroll position. */
export const showWorkingDiff = async (row: ChangeRow, quiet = false): Promise<void> => {
  const pane = diffEl()
  const key = rowKey(row)
  const sameFileShown = pane.dataset.key === key && pane.querySelector('.c-diff') !== null
  if (!quiet || !sameFileShown) {
    pane.setAttribute('data-key', key)
    pane.innerHTML = paneFrame(row)
    diffMessage($('.c-diff', pane), 'Loading…')
  }
  const host = $('.c-diff', pane)
  try {
    const query = diffQuery(row)
    const reply = await git('git.diff', query)
    // The user may have picked another file, or the pane was redrawn, while git was working.
    if (pane.dataset.key !== key || !host.isConnected) return
    $('.js-stats', pane).innerHTML = statsHtml(showFileDiff(host, state.repo ?? '', query, reply))
  } catch (err) {
    if (!quiet) diffMessage(host, errorText(err))
  }
}

export const openWorkingTab = (row: ChangeRow, newTab = false): Promise<void> => {
  const staged = row.group === 'staged'
  return openDiffTab(
    diffQuery(row),
    row.status,
    staged ? 'Staged' : 'Working tree',
    staged ? 'staged' : 'changes',
    newTab,
  )
}

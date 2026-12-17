// Mouse handling of the Changes tab: the buttons in rows and headers, selecting a file or stash,
// double click on a conflict, and the context menus.
import { closest } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, copyText, showMenu } from '../../../core/ui/overlay.ts'
import { changeGroups, state, type ChangeRow } from '../../../shell/panel.store.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { openDiffTab, wantsNewTab } from '../../diff/ui/diff-tab.service.ts'
import { stashApply, stashDrop, stashMenu, stashPush } from '../../stash/ui/stash.dialogs.ts'
import { stashKey } from '../../stash/ui/stash.format.ts'
import { showStashDiff, toggleStashes } from '../../stash/ui/stash.view.ts'
import { clearChangesDiff, openWorkingTab, showWorkingDiff } from './changes.diff-pane.ts'
import { diffEl, listEl, rowKey } from './changes.dom.ts'
import { renderChanges, rowAt, setSelection } from './changes.list.ts'

type StashEntry = (typeof state.stashes)[number]

/** What a clicked button refers to: its row, its stash, and the button itself. */
type Target = { row: ChangeRow | null; stash: StashEntry | null; button: HTMLElement }

const SILENT = { quiet: true }
const ROLLBACK_ALL_TITLE = 'Rollback all changes?'

const discardRow = async (row: ChangeRow): Promise<void> => {
  const isNew = row.group === 'untracked'
  const answer = await ask({
    title: isNew ? 'Delete file?' : 'Rollback changes?',
    message: isNew
      ? `${row.path} will be deleted from disk.`
      : `Local changes to ${row.path} will be lost.`,
    ok: isNew ? 'Delete' : 'Rollback',
    danger: true,
  })
  if (!answer) return
  await tryAct('discard', isNew ? { untracked: [row.path] } : { paths: [row.path] }, SILENT)
}

const discardAllTracked = async (): Promise<void> => {
  const paths = changeGroups().unstaged.map((row) => row.path)
  const count = plural(paths.length, 'tracked file')
  const answer = await ask({
    title: ROLLBACK_ALL_TITLE,
    message: `Unstaged and staged changes to ${count} will be lost. Unversioned files are kept.`,
    ok: 'Rollback',
    danger: true,
  })
  if (answer) await tryAct('discard', { paths }, SILENT)
}

const stageWholeGroup = (button: HTMLElement): Promise<boolean> => {
  const groups = changeGroups()
  const members = button.dataset.g === 'untracked' ? groups.untracked : groups.unstaged
  return tryAct('stage', { paths: members.map((row) => row.path) }, SILENT)
}

// Button handlers by data-a. A handler that needs a row or stash does nothing without one.
const BUTTONS = new Map<string, (t: Target) => unknown>([
  ['merge', ({ row }) => row && conflictsDialog.resolve(row.path)],
  ['resolveAll', () => conflictsDialog.open()],
  ['stage', ({ row }) => row && tryAct('stage', { paths: [row.path] }, SILENT)],
  [
    'unstage',
    ({ row }) => {
      // A rename is two paths in the index; both have to go back.
      return (
        row &&
        tryAct('unstage', { paths: row.oldPath ? [row.path, row.oldPath] : [row.path] }, SILENT)
      )
    },
  ],
  ['unstageAll', () => tryAct('unstageAll', {}, SILENT)],
  ['stageGroup', ({ button }) => stageWholeGroup(button)],
  ['discard', ({ row }) => row && discardRow(row)],
  ['discardGroup', () => discardAllTracked()],
  [
    'toggleStashes',
    () => {
      toggleStashes()
      renderChanges()
    },
  ],
  ['stashPush', () => stashPush()],
  ['stashApply', ({ stash }) => stash && stashApply(stash)],
  ['stashDrop', ({ stash }) => stash && stashDrop(stash)],
])

const runButton = (action: string, button: HTMLElement): void => {
  const handler = BUTTONS.get(action)
  if (!handler) return
  const row = button.dataset.i === undefined ? null : rowAt(button.dataset.i)
  const stash =
    button.dataset.k === undefined ? null : (state.stashes[Number(button.dataset.k)] ?? null)
  void handler({ row, stash, button })
}

const pickStash = (el: HTMLElement, newTab: boolean): void => {
  const stash = state.stashes[Number(el.dataset.stash)]
  setSelection(stashKey(stash))
  el.classList.add('is-selected')
  if (state.diffInTab || newTab) {
    const where = `${stash.ref} · ${stash.message}`
    void openDiffTab({ stash: stash.ref }, 'S', where, stash.ref, newTab)
  } else {
    void showStashDiff(diffEl(), stash)
  }
}

const pickRow = (el: HTMLElement, newTab: boolean): void => {
  const row = rowAt(el.dataset.i)
  if (!row) return
  setSelection(rowKey(row))
  el.classList.add('is-selected')
  void (state.diffInTab || newTab ? openWorkingTab(row, newTab) : showWorkingDiff(row))
}

const onListClick = (event: MouseEvent): void => {
  const button = closest(event, '[data-a]')
  if (button) {
    event.stopPropagation()
    runButton(button.dataset.a as string, button)
    return
  }
  const stashEl = closest(event, '.c-file.is-stash')
  if (stashEl) return pickStash(stashEl, wantsNewTab(event))
  const rowEl = closest(event, '.c-file')
  if (rowEl) pickRow(rowEl, wantsNewTab(event))
}

const onListDoubleClick = (ev: MouseEvent): void => {
  const rowEl = closest(ev, '.c-file:not(.is-stash)')
  const row = rowEl ? rowAt(rowEl.dataset.i) : null
  if (row?.group === 'conflicts') void conflictsDialog.resolve(row.path)
}

const resolveSide = (row: ChangeRow, side: 'ours' | 'theirs'): Promise<boolean> =>
  tryAct('resolveSide', { paths: [row.path], side }, SILENT)

const conflictMenu = (ev: MouseEvent, row: ChangeRow): void =>
  showMenu(ev, [
    { label: 'Merge…', run: () => conflictsDialog.resolve(row.path) },
    { label: 'Accept Yours', run: () => resolveSide(row, 'ours') },
    { label: 'Accept Theirs', run: () => resolveSide(row, 'theirs') },
    '-',
    { label: 'Show All Conflicts…', run: () => conflictsDialog.open() },
  ])

const fileMenu = (ev: MouseEvent, row: ChangeRow): void => {
  // Untracked files have no history. A file deleted in the tree is blamed as it was committed.
  const hasHistory = row.group !== 'untracked'
  const deleted = row.worktree === 'D' || row.index === 'D'
  showMenu(ev, [
    { label: 'Open Diff in New Tab', run: () => openWorkingTab(row, true) },
    '-',
    {
      label: 'Blame',
      disabled: !hasHistory,
      run: () => openBlameTab(state.repo, row.path, deleted ? 'HEAD' : null, 'blame'),
    },
    {
      label: 'File History',
      disabled: !hasHistory,
      run: () => openBlameTab(state.repo, row.oldPath ?? row.path, null, 'history'),
    },
    { label: 'Copy Path', run: () => copyText(row.path) },
  ])
}

const onListContextMenu = (ev: MouseEvent): void => {
  const stashEl = closest(ev, '.c-file.is-stash')
  if (stashEl) return stashMenu(ev, state.stashes[Number(stashEl.dataset.stash)])
  const rowEl = closest(ev, '.c-file')
  const row = rowEl ? rowAt(rowEl.dataset.i) : null
  if (!row) return
  if (row.group === 'conflicts') conflictMenu(ev, row)
  else fileMenu(ev, row)
}

export const initChanges = (): void => {
  const list = listEl()
  list.addEventListener('click', onListClick)
  list.addEventListener('dblclick', onListDoubleClick)
  list.addEventListener('contextmenu', onListContextMenu)
  clearChangesDiff()
}

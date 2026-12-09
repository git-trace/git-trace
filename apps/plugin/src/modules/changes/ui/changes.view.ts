// The Changes tab: conflicts, staged, unstaged and unversioned files with their actions, the stashes,
// and the diff of the selected file or stash.
import { renderBanner } from './banner.view.ts'
import { updateCommitButtons } from './commit-box.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { fileRowHtml } from '../../log/ui/file-row.view.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { diffMessage, statsHtml } from '../../diff/ui/diff.view.ts'
import { showFileDiff } from '../../diff/ui/image-diff.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, copyText, showMenu } from '../../../core/ui/overlay.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import {
  type ChangeGroup,
  type ChangeRow,
  changeGroups,
  git,
  state,
} from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import {
  iconBtn,
  loadStashes,
  showStashDiff,
  stashApply,
  stashDrop,
  stashKey,
  stashMenu,
  stashPush,
  stashSectionHtml,
  toggleStashes,
} from '../../stash/ui/stash.view.ts'
import { refreshAll } from '../../workspaces/ui/workspace.controller.ts'

let rows: ChangeRow[] = []
const list = (): HTMLElement => $('#changesList')
const diffPane = (): HTMLElement => $('#changesDiff')
const keyOf = (f: ChangeRow): string => `${f.group}:${f.path}`

const NO_FILE =
  '<div class="c-empty"><strong>No file selected</strong>Pick a file to see its diff.</div>'

export const clearChangesDiff = (html = NO_FILE): void => {
  delete diffPane().dataset.key
  diffPane().innerHTML = html
}

const SECTIONS: { group: ChangeGroup; title: string; head: string; row: (i: number) => string }[] =
  [
    {
      group: 'conflicts',
      title: 'Merge Conflicts',
      head: iconBtn('merge', 'Resolve conflicts…', 'data-a="resolveAll"'),
      row: (i) =>
        iconBtn('merge', 'Merge…', `data-a="merge" data-i="${i}"`) +
        iconBtn('plus', 'Mark as resolved (stage)', `data-a="stage" data-i="${i}"`),
    },
    {
      group: 'staged',
      title: 'Staged',
      head: iconBtn('minus', 'Unstage all', 'data-a="unstageAll"'),
      row: (i) => iconBtn('minus', 'Unstage', `data-a="unstage" data-i="${i}"`),
    },
    {
      group: 'unstaged',
      title: 'Changes',
      head:
        iconBtn('plus', 'Stage all changes', 'data-a="stageGroup" data-g="unstaged"') +
        iconBtn('undo', 'Rollback all changes…', 'data-a="discardGroup"'),
      row: (i) =>
        iconBtn('plus', 'Stage', `data-a="stage" data-i="${i}"`) +
        iconBtn('undo', 'Rollback…', `data-a="discard" data-i="${i}"`),
    },
    {
      group: 'untracked',
      title: 'Unversioned Files',
      head: iconBtn('plus', 'Add all to Git', 'data-a="stageGroup" data-g="untracked"'),
      row: (i) =>
        iconBtn('plus', 'Add to Git', `data-a="stage" data-i="${i}"`) +
        iconBtn('trash', 'Delete…', `data-a="discard" data-i="${i}"`),
    },
  ]

export const renderChanges = (): void => {
  const groups = changeGroups()
  rows = []
  const html = SECTIONS.map((s) => {
    const files = groups[s.group]
    if (!files.length) return ''
    const body = files
      .map((f) => {
        const i = rows.push(f) - 1
        return fileRowHtml(
          f,
          i,
          `<span class="c-file_acts">${s.row(i)}</span>`,
          state.changeSel === keyOf(f),
        )
      })
      .join('')
    return `<div class="c-group is-${s.group}">${esc(s.title)}<span class="c-group_n">${files.length}</span><span class="l-spacer"></span>${s.head}</div>${body}`
  }).join('')
  const scroll = list().scrollTop
  list().innerHTML =
    (html ||
      '<div class="c-empty"><strong>Working tree clean</strong>Edits to tracked files and new files show up here.</div>') +
    stashSectionHtml(!!html)
  list().scrollTop = scroll
  updateCommitButtons()
}

/** The diff of a changed file; quiet keeps the scroll position on a background refresh. */
const showWorkingDiff = async (f: ChangeRow, quiet = false): Promise<void> => {
  const pane = diffPane()
  const key = keyOf(f)
  const where =
    f.group === 'staged'
      ? 'Staged'
      : f.group === 'untracked'
        ? 'New file'
        : f.group === 'conflicts'
          ? 'Conflict'
          : 'Working tree'
  if (!quiet || pane.dataset.key !== key || !pane.querySelector('.c-diff')) {
    pane.dataset.key = key
    const st = f.status === '?' ? 'N' : f.status
    pane.innerHTML = `<div class="c-pane_head"><span class="c-st is-${esc(st)}">${esc(st)}</span><span class="c-pane_title" title="${esc(f.path)}">${esc(f.path)}</span><span class="js-stats"></span><span class="c-muted">${where}</span></div><div class="c-diff"></div>`
    diffMessage($('.c-diff', pane), 'Loading…')
  }
  const host = $('.c-diff', pane)
  try {
    const query = {
      path: f.path,
      oldPath: f.group === 'staged' ? f.oldPath : undefined,
      staged: f.group === 'staged',
      untracked: f.group === 'untracked',
    }
    const res = await git('git.diff', query)
    if (pane.dataset.key !== key || !host.isConnected) return
    $('.js-stats', pane).innerHTML = statsHtml(showFileDiff(host, state.repo ?? '', query, res))
  } catch (err) {
    if (!quiet) diffMessage(host, errorText(err))
  }
}

const openWorkingTab = (f: ChangeRow): Promise<void> => {
  const staged = f.group === 'staged'
  const query = {
    path: f.path,
    oldPath: staged ? f.oldPath : undefined,
    staged,
    untracked: f.group === 'untracked',
  }
  return openDiffTab(
    query,
    f.status,
    staged ? 'Staged' : 'Working tree',
    staged ? 'staged' : 'changes',
  )
}

/** Reads the status: redraws the list and banner, follows conflicts, keeps the open diff current. */
export const loadStatus = async (): Promise<void> => {
  const repo = state.repo
  const status = await git('git.status')
  if (repo !== state.repo) return
  state.status = status
  const sig = JSON.stringify(status)
  if (sig === state.sig.status) return
  state.sig.status = sig
  // A commit or checkout made outside the panel: the branch chip, tree and log are behind.
  const b = state.branches
  const cur = b?.locals.find((l) => l.current)
  const moved =
    b &&
    status.oid &&
    (b.head.sha !== status.oid ||
      (b.head.branch ?? null) !== status.branch ||
      (cur && status.upstream && (cur.ahead !== status.ahead || cur.behind !== status.behind)))
  if (moved) setTimeout(() => void refreshAll(), 300)
  $('#changesCount').textContent = status.files.length ? String(status.files.length) : ''
  const conflicts = status.files.filter((f) => f.kind === 'conflict').length
  const before = state.conflictCount
  state.conflictCount = conflicts
  // pull --rebase --autostash and stash pop keep the stash when applying it conflicts.
  if (conflicts && !status.inProgress && ['pull', 'stashPop', 'stashApply'].includes(state.lastOp))
    state.stashConflict = true
  else if (!conflicts && state.stashConflict) {
    state.stashConflict = false
    state.stashKept = !status.inProgress && state.lastOp !== 'stashApply'
  }
  renderBanner()
  // An operation just stopped on conflicts: show them, like the dialogs that follow other actions.
  if (before === 0 && conflicts > 0 && !conflictsDialog.isOpen()) void conflictsDialog.open()
  else void conflictsDialog.refresh()
  renderChanges()
  const sel = state.changeSel
  if (!sel || sel.startsWith('stash:')) return
  const f = rows.find((r) => keyOf(r) === sel)
  if (f) void showWorkingDiff(f, true)
  else {
    state.changeSel = null
    clearChangesDiff(
      '<div class="c-empty"><strong>No changes left in this file</strong>It was committed, staged elsewhere or rolled back.</div>',
    )
  }
}

/** Stashes changed: redraw, and drop the diff of a stash that is gone. */
export const refreshStashes = async (): Promise<void> => {
  if (!(await loadStashes())) return
  if (
    state.changeSel?.startsWith('stash:') &&
    !state.stashes.some((s) => stashKey(s) === state.changeSel)
  ) {
    state.changeSel = null
    clearChangesDiff()
  }
  if (state.status) renderChanges()
}

const select = (key: string): void => {
  state.changeSel = key
  for (const el of list().querySelectorAll('.c-file.is-selected'))
    el.classList.remove('is-selected')
}

/** Selects the first changed file and shows its diff (a palette command's "select first"). */
export const selectFirstChange = (): void => {
  const f = rows[0]
  if (!f) return
  select(keyOf(f))
  renderChanges()
  void showWorkingDiff(f)
}

const discard = async (f: ChangeRow): Promise<void> => {
  const untracked = f.group === 'untracked'
  const ok = await ask({
    title: untracked ? 'Delete file?' : 'Rollback changes?',
    message: untracked
      ? `${f.path} will be deleted from disk.`
      : `Local changes to ${f.path} will be lost.`,
    ok: untracked ? 'Delete' : 'Rollback',
    danger: true,
  })
  if (ok)
    await tryAct('discard', untracked ? { untracked: [f.path] } : { paths: [f.path] }, {
      quiet: true,
    })
}

const onButton = async (a: string, b: HTMLElement): Promise<void> => {
  const f = b.dataset.i !== undefined ? rows[Number(b.dataset.i)] : null
  const s = b.dataset.k !== undefined ? state.stashes[Number(b.dataset.k)] : null
  const g = changeGroups()
  if (a === 'merge' && f) await conflictsDialog.resolve(f.path)
  else if (a === 'resolveAll') await conflictsDialog.open()
  else if (a === 'stage' && f) await tryAct('stage', { paths: [f.path] }, { quiet: true })
  else if (a === 'unstage' && f)
    await tryAct('unstage', { paths: f.oldPath ? [f.path, f.oldPath] : [f.path] }, { quiet: true })
  else if (a === 'unstageAll') await tryAct('unstageAll', {}, { quiet: true })
  else if (a === 'stageGroup')
    await tryAct(
      'stage',
      { paths: (b.dataset.g === 'untracked' ? g.untracked : g.unstaged).map((x) => x.path) },
      { quiet: true },
    )
  else if (a === 'discard' && f) await discard(f)
  else if (a === 'discardGroup') {
    const n = g.unstaged.length
    const ok = await ask({
      title: 'Rollback all changes?',
      message: `Unstaged and staged changes to ${n} tracked file${n === 1 ? '' : 's'} will be lost. Unversioned files are kept.`,
      ok: 'Rollback',
      danger: true,
    })
    if (ok) await tryAct('discard', { paths: g.unstaged.map((x) => x.path) }, { quiet: true })
  } else if (a === 'toggleStashes') {
    toggleStashes()
    renderChanges()
  } else if (a === 'stashPush') await stashPush()
  else if (a === 'stashApply' && s) await stashApply(s)
  else if (a === 'stashDrop' && s) await stashDrop(s)
}

export const initChanges = (): void => {
  list().addEventListener('click', (e) => {
    const b = closest(e, '[data-a]')
    if (b) {
      e.stopPropagation()
      return void onButton(b.dataset.a as string, b)
    }
    const stashRow = closest(e, '.c-file.is-stash')
    if (stashRow) {
      const s = state.stashes[Number(stashRow.dataset.stash)]
      select(stashKey(s))
      stashRow.classList.add('is-selected')
      if (state.diffInTab)
        return void openDiffTab({ stash: s.ref }, 'S', `${s.ref} · ${s.message}`, s.ref)
      return void showStashDiff(diffPane(), s)
    }
    const row = closest(e, '.c-file')
    if (!row) return
    const f = rows[Number(row.dataset.i)]
    select(keyOf(f))
    row.classList.add('is-selected')
    if (state.diffInTab) return void openWorkingTab(f)
    void showWorkingDiff(f)
  })
  list().addEventListener('dblclick', (e) => {
    const row = closest(e, '.c-file:not(.is-stash)')
    const f = row ? rows[Number(row.dataset.i)] : null
    if (f?.group === 'conflicts') void conflictsDialog.resolve(f.path)
  })
  list().addEventListener('contextmenu', (e) => {
    const stashRow = closest(e, '.c-file.is-stash')
    if (stashRow) return stashMenu(e, state.stashes[Number(stashRow.dataset.stash)])
    const row = closest(e, '.c-file')
    const f = row ? rows[Number(row.dataset.i)] : null
    if (!f) return
    if (f.group !== 'conflicts') {
      // Untracked files have no history; a file deleted here is blamed as committed.
      const tracked = f.group !== 'untracked'
      const gone = f.worktree === 'D' || f.index === 'D'
      return showMenu(e, [
        {
          label: 'Blame',
          disabled: !tracked,
          run: () => openBlameTab(state.repo, f.path, gone ? 'HEAD' : null, 'blame'),
        },
        {
          label: 'File History',
          disabled: !tracked,
          run: () => openBlameTab(state.repo, f.oldPath ?? f.path, null, 'history'),
        },
        { label: 'Copy Path', run: () => copyText(f.path) },
      ])
    }
    showMenu(e, [
      { label: 'Merge…', run: () => conflictsDialog.resolve(f.path) },
      {
        label: 'Accept Yours',
        run: () => tryAct('resolveSide', { paths: [f.path], side: 'ours' }, { quiet: true }),
      },
      {
        label: 'Accept Theirs',
        run: () => tryAct('resolveSide', { paths: [f.path], side: 'theirs' }, { quiet: true }),
      },
      '-',
      { label: 'Show All Conflicts…', run: () => conflictsDialog.open() },
    ])
  })
  clearChangesDiff()
}

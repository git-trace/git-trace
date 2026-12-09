// The Worktrees tab: every worktree of the project as a card, with its agent, how far it is from the
// base branch, and the files it would conflict on or shares with another worktree.
import type { AgentState, Board, BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { $, closest, icon, readPref, writePref } from '../../../core/ui/dom.utils.ts'
import { esc, plural, relativeTime } from '../../../core/ui/format.utils.ts'
import { setTab } from '../../../shell/layout.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { currentWorkspace, state } from '../../../shell/panel.store.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { pickWorkspace, setRepo } from '../../workspaces/ui/workspace.controller.ts'

const AGENTS: Record<AgentState, [string, string]> = {
  working: ['Agent working', 'is-working'],
  permission: ['Agent needs you', 'is-wait'],
  done: ['Agent finished', 'is-done'],
  active: ['Agent idle', 'is-idle'],
  inactive: ['No agent running', 'is-none'],
}
const REFRESH_MS = 30_000

let board: Board | null = null
let sig = ''
let token = 0

const list = (): HTMLElement => $('#boardList')
/** The base branch picked for this project, remembered across sessions. */
const projectKey = (): string => currentWorkspace()?.root ?? state.repo ?? ''
const savedBase = (): string | undefined =>
  readPref<Record<string, string>>(PREF_KEYS.boardBase, {})[projectKey()]

const fileList = (files: string[], count = files.length): string =>
  esc(files.slice(0, 3).join(', ')) + (count > 3 ? ` and ${count - 3} more` : '')

const flagsHtml = (r: BoardRow, b: Board): string => {
  const out: string[] = []
  if (r.error)
    out.push(`<div class="c-wt_flag is-bad">${icon('warn')}<span>${esc(r.error)}</span></div>`)
  if (r.conflicts.length) {
    const what = b.exact ? 'Conflicts with' : 'May conflict with'
    out.push(
      `<div class="c-wt_flag is-bad" title="${esc(r.conflicts.join('\n'))}">${icon('warn')}<span>${what} ${esc(b.base)}: ${fileList(r.conflicts)}</span></div>`,
    )
  } else if (!r.isBase && r.ahead && !r.error) {
    const what = b.exact ? 'Merges cleanly into' : 'No overlap with'
    out.push(
      `<div class="c-wt_flag is-ok">${icon('check')}<span>${what} ${esc(b.base)}</span></div>`,
    )
  }
  for (const o of r.overlaps)
    out.push(
      `<div class="c-wt_flag is-warn" title="${esc(o.files.join('\n'))}">${icon('merge')}<span>Also changed in ${esc(o.name)}: ${fileList(o.files, o.count)}</span></div>`,
    )
  return out.join('')
}

const statsHtml = (r: BoardRow, b: Board): string => {
  const parts: string[] = []
  if (r.isBase) parts.push('<span class="c-wt_base">base</span>')
  else
    parts.push(
      `<span title="Commits ahead of and behind ${esc(b.base)}"><b class="is-ahead">↑${r.ahead}</b> <b class="is-behind">↓${r.behind}</b> vs ${esc(b.base)}</span>`,
    )
  if (r.upstream && (r.upAhead || r.upBehind))
    parts.push(
      `<span title="Against ${esc(r.upstream)}">${r.upAhead ? `⇡${r.upAhead}` : ''}${r.upBehind ? ` ⇣${r.upBehind}` : ''} ${esc(r.upstream)}</span>`,
    )
  parts.push(
    r.dirty
      ? `<span class="is-dirty">${plural(r.dirty, 'uncommitted file')}</span>`
      : '<span class="c-muted">clean</span>',
  )
  return parts.join('<span class="c-wt_sep">·</span>')
}

const cardHtml = (r: BoardRow, i: number, b: Board): string => {
  const [agentTitle, agentCls] = r.agent ? AGENTS[r.agent] : ['Not open in Orca', 'is-none']
  const btn = (a: string, ic: Parameters<typeof icon>[0], title: string, off = false): string =>
    `<button class="c-icon_btn" data-wt="${a}" data-i="${i}" title="${title}" aria-label="${title}"${off ? ' disabled' : ''}>${icon(ic)}</button>`
  return `<article class="c-wt${r.path === state.repo ? ' is-current' : ''}" data-i="${i}">
    <header class="c-wt_head">
      <span class="c-wt_agent ${agentCls}" title="${agentTitle}"></span>
      <span class="c-wt_name" title="${esc(r.path)}">${esc(r.name)}</span>
      <span class="c-wt_branch">${icon('branch')}<span>${esc(r.branch ?? 'detached')}</span></span>
      <span class="l-spacer"></span>
      ${btn('log', 'history', 'Show its log')}
      ${btn('diff', 'changes', `Diff of its commits against ${b.base}`, r.isBase || !r.ahead || !r.mergeBase)}
      ${btn('open', 'open', 'Open in Orca', !r.workspaceId)}
    </header>
    <div class="c-wt_last">${r.lastTime ? `<span class="c-wt_time" title="${esc(new Date(r.lastTime).toLocaleString())}">${esc(relativeTime(r.lastTime))}</span>` : ''}<span class="c-wt_subject">${esc(r.lastSubject)}</span></div>
    <div class="c-wt_stats">${statsHtml(r, b)}</div>
    ${flagsHtml(r, b)}
  </article>`
}

const render = (b: Board): void => {
  const select = $<HTMLSelectElement>('#boardBase')
  const options = b.branches.includes(b.base) ? b.branches : [b.base, ...b.branches]
  select.innerHTML = options
    .map((n) => `<option value="${esc(n)}"${n === b.base ? ' selected' : ''}>${esc(n)}</option>`)
    .join('')
  const note = $('#boardNote')
  note.textContent = b.exact ? '' : 'approximate'
  note.title = b.exact
    ? ''
    : 'Git older than 2.38: conflicts are files changed on both sides, not a real merge.'
  list().innerHTML = b.rows.length
    ? b.rows.map((r, i) => cardHtml(r, i, b)).join('')
    : '<div class="c-empty"><strong>No worktrees</strong>This repository has no other worktrees.</div>'
}

/** Reads the board; quiet keeps what is shown while it reads, and on a failed read. */
export const loadBoard = async (quiet = false): Promise<void> => {
  const repo = state.repo
  if (!repo) return
  const t = ++token
  if (!quiet || !board)
    list().innerHTML =
      '<div class="c-empty"><span class="c-spinner"></span>Reading worktrees…</div>'
  try {
    const b = await request('worktrees.board', { repo, base: savedBase() }, 90_000)
    if (t !== token || repo !== state.repo) return
    const s = JSON.stringify(b) + state.repo
    if (s === sig) return
    sig = s
    board = b
    render(b)
  } catch (err) {
    if (t !== token) return
    if (!quiet)
      list().innerHTML = `<div class="c-empty"><strong>Could not read worktrees</strong>${esc(errorText(err))}</div>`
  }
}

/** The repository changed: forget the board shown, so the next read starts clean. */
export const resetBoard = (): void => {
  board = null
  sig = ''
}

const onAction = async (a: string, r: BoardRow): Promise<void> => {
  if (a === 'open' && r.workspaceId)
    await request('workspace.focus', { workspaceId: r.workspaceId }).catch((err) =>
      toastError('Could not open the workspace in Orca', err),
    )
  else if (a === 'log') {
    const w = state.workspaces.find((x) => x.path === r.path)
    if (w) await pickWorkspace(w)
    else await setRepo(r.path)
    setTab('log')
  } else if (a === 'diff' && board && r.mergeBase) {
    const name = r.branch ?? r.head.slice(0, 8)
    // Commits are shared by every worktree of a project, so the shown repository can read the range.
    await openDiffTab(
      { hash: r.head, parent: r.mergeBase },
      'M',
      `${name} vs ${board.base}`,
      `${name} vs ${board.base}`,
    )
  }
}

export const initBoard = (): void => {
  list().addEventListener('click', (e) => {
    const b = closest(e, '[data-wt]')
    const r = b && board?.rows[Number(b.dataset.i)]
    if (b && r) void onAction(b.dataset.wt as string, r)
  })
  $('#boardBase').addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value
    writePref(PREF_KEYS.boardBase, { ...readPref(PREF_KEYS.boardBase, {}), [projectKey()]: value })
    void loadBoard()
  })
  $('#boardRefresh').addEventListener('click', () => void loadBoard(true))
  // Agents finish and commit on their own: a light poll while the tab is shown.
  setInterval(() => {
    if (state.tab === 'board' && document.visibilityState !== 'hidden') void loadBoard(true)
  }, REFRESH_MS)
}

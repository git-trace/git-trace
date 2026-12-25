// The Worktrees tab: every worktree of the project as a card, with its agent, how far it is from the
// base branch, and the files it would conflict on or shares with another worktree.
import type { Board, BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { $, closest, readPref, writePref } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { setTab } from '../../../shell/layout.ts'
import { currentWorkspace, state } from '../../../shell/panel.store.ts'
import { openInOrca, pickWorkspace, setRepo } from '../../workspaces/ui/workspace.controller.ts'
import { cardHtml } from './board-card.ts'

const POLL_MS = 30_000
const READ_TIMEOUT_MS = 90_000

let shownBoard: Board | null = null
let shownPrint = ''
let readTicket = 0

const cards = (): HTMLElement => $('#boardList')

/** Projects are told apart by their root, so a base picked in one worktree holds for its siblings. */
const prefKey = (): string => currentWorkspace()?.root ?? state.repo ?? ''
const rememberedBase = (): string | undefined =>
  readPref<Record<string, string>>(PREF_KEYS.boardBase, {})[prefKey()]

const renderBoard = (board: Board): void => {
  const choices = board.branches.includes(board.base)
    ? board.branches
    : [board.base, ...board.branches]
  $<HTMLSelectElement>('#boardBase').innerHTML = choices
    .map(
      (name) =>
        `<option value="${esc(name)}"${name === board.base ? ' selected' : ''}>${esc(name)}</option>`,
    )
    .join('')
  const approx = $('#boardNote')
  approx.textContent = board.exact ? '' : 'approximate'
  approx.title = board.exact
    ? ''
    : 'Git older than 2.38: conflicts are files changed on both sides, not a real merge.'
  cards().innerHTML = board.rows.length
    ? board.rows.map((row, i) => cardHtml(row, i, board, row.path === state.repo)).join('')
    : '<div class="c-empty"><strong>No worktrees</strong>This repository has no other worktrees.</div>'
}

/** Reads the board. `quiet` keeps what is on screen while reading, and when a read fails. */
export const loadBoard = async (quiet = false): Promise<void> => {
  const { repo } = state
  if (!repo) return
  const ticket = ++readTicket
  if (!quiet || !shownBoard) {
    cards().innerHTML =
      '<div class="c-empty"><span class="c-spinner"></span>Reading worktrees…</div>'
  }
  try {
    const board = await request(
      'worktrees.board',
      { repo, base: rememberedBase() },
      READ_TIMEOUT_MS,
    )
    if (ticket !== readTicket || repo !== state.repo) return
    const print = JSON.stringify(board) + state.repo
    if (print === shownPrint) return
    shownPrint = print
    shownBoard = board
    renderBoard(board)
  } catch (err) {
    if (ticket !== readTicket || quiet) return
    cards().innerHTML = `<div class="c-empty"><strong>Could not read worktrees</strong>${esc(errorText(err))}</div>`
  }
}

/** The shown repository changed: the board, and one still being read, is about another project. */
export const resetBoard = (): void => {
  readTicket += 1
  shownBoard = null
  shownPrint = ''
  cards().innerHTML = ''
  $<HTMLSelectElement>('#boardBase').innerHTML = ''
  $('#boardNote').textContent = ''
}

const showLogOf = async (row: BoardRow): Promise<void> => {
  const ws = state.workspaces.find((w) => w.path === row.path)
  await (ws ? pickWorkspace(ws) : setRepo(row.path))
  setTab('log')
}

const showDiffOf = async (row: BoardRow, board: Board): Promise<void> => {
  if (!row.mergeBase) return
  const label = `${row.branch ?? row.head.slice(0, 8)} vs ${board.base}`
  // Commits are shared by all worktrees of a project, so the repository on show can read the range.
  await openDiffTab({ hash: row.head, parent: row.mergeBase }, 'M', label, label)
}

const runAction = async (action: string, row: BoardRow): Promise<void> => {
  if (action === 'open' && row.workspaceId) await openInOrca(row.workspaceId)
  else if (action === 'log') await showLogOf(row)
  else if (action === 'diff' && shownBoard) await showDiffOf(row, shownBoard)
}

export const initBoard = (): void => {
  cards().addEventListener('click', (e) => {
    const button = closest(e, '[data-wt]')
    const row = button ? shownBoard?.rows[Number(button.dataset.i)] : undefined
    if (button && row) void runAction(button.dataset.wt as string, row)
  })
  $('#boardBase').addEventListener('change', (e) => {
    const picked = (e.target as HTMLSelectElement).value
    const saved = readPref<Record<string, string>>(PREF_KEYS.boardBase, {})
    writePref(PREF_KEYS.boardBase, { ...saved, [prefKey()]: picked })
    void loadBoard()
  })
  $('#boardRefresh').addEventListener('click', () => void loadBoard(true))
  // Agents finish and commit on their own: poll lightly while the tab is on screen.
  setInterval(() => {
    if (state.tab === 'board' && document.visibilityState !== 'hidden') void loadBoard(true)
  }, POLL_MS)
}

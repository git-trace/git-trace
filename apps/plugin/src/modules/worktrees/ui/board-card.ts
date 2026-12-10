// Markup of one worktree card on the Worktrees tab (pure strings; the tab wires the clicks).
import type { AgentState, Board, BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import { HOST_NAME } from '../../../core/shared/host-name.ts'
import { icon } from '../../../core/ui/dom.utils.ts'
import { esc, plural, relativeTime } from '../../../core/ui/format.utils.ts'

/** Tooltip and status class of the dot showing what Orca's agent in a worktree is doing. */
const AGENT_DOT: Record<AgentState, { title: string; cls: string }> = {
  working: { title: 'Agent working', cls: 'is-working' },
  permission: { title: 'Agent needs you', cls: 'is-wait' },
  done: { title: 'Agent finished', cls: 'is-done' },
  active: { title: 'Agent idle', cls: 'is-idle' },
  inactive: { title: 'No agent running', cls: 'is-none' },
}
const NO_WORKSPACE_DOT = { title: `Not open in ${HOST_NAME}`, cls: 'is-none' }

const FILES_SHOWN = 3

/** "a, b, c and 4 more": `total` is the real count when `files` was already cut short. */
const fileSummary = (files: string[], total = files.length): string => {
  const head = esc(files.slice(0, FILES_SHOWN).join(', '))
  return total > FILES_SHOWN ? `${head} and ${total - FILES_SHOWN} more` : head
}

const flag = (
  tone: 'bad' | 'ok' | 'warn',
  glyph: Parameters<typeof icon>[0],
  text: string,
  hover = '',
): string => {
  const title = hover ? ` title="${esc(hover)}"` : ''
  return `<div class="c-wt_flag is-${tone}"${title}>${icon(glyph)}<span>${text}</span></div>`
}

const flagsOf = (row: BoardRow, board: Board): string => {
  const out: string[] = []
  if (row.error) out.push(flag('bad', 'warn', esc(row.error)))
  if (row.conflicts.length) {
    const verb = board.exact ? 'Conflicts with' : 'May conflict with'
    out.push(
      flag(
        'bad',
        'warn',
        `${verb} ${esc(board.base)}: ${fileSummary(row.conflicts)}`,
        row.conflicts.join('\n'),
      ),
    )
  } else if (!row.isBase && row.ahead && !row.error) {
    const verb = board.exact ? 'Merges cleanly into' : 'No overlap with'
    out.push(flag('ok', 'check', `${verb} ${esc(board.base)}`))
  }
  for (const other of row.overlaps) {
    const text = `Also changed in ${esc(other.name)}: ${fileSummary(other.files, other.count)}`
    out.push(flag('warn', 'merge', text, other.files.join('\n')))
  }
  return out.join('')
}

const statsOf = (row: BoardRow, board: Board): string => {
  const chips: string[] = []
  if (row.isBase) {
    chips.push('<span class="c-wt_base">base</span>')
  } else {
    const counts = `<b class="is-ahead">↑${row.ahead}</b> <b class="is-behind">↓${row.behind}</b>`
    chips.push(
      `<span title="Commits ahead of and behind ${esc(board.base)}">${counts} vs ${esc(board.base)}</span>`,
    )
  }
  if (row.upstream && (row.upAhead || row.upBehind)) {
    const arrows =
      (row.upAhead ? `⇡${row.upAhead}` : '') + (row.upBehind ? ` ⇣${row.upBehind}` : '')
    chips.push(`<span title="Against ${esc(row.upstream)}">${arrows} ${esc(row.upstream)}</span>`)
  }
  chips.push(
    row.dirty
      ? `<span class="is-dirty">${plural(row.dirty, 'uncommitted file')}</span>`
      : '<span class="c-muted">clean</span>',
  )
  return chips.join('<span class="c-wt_sep">·</span>')
}

const lastCommitOf = (row: BoardRow): string => {
  const when = row.lastTime
    ? `<span class="c-wt_time" title="${esc(new Date(row.lastTime).toLocaleString())}">${esc(relativeTime(row.lastTime))}</span>`
    : ''
  return `<div class="c-wt_last">${when}<span class="c-wt_subject">${esc(row.lastSubject)}</span></div>`
}

const actionButton = (
  action: 'log' | 'diff' | 'open',
  index: number,
  glyph: Parameters<typeof icon>[0],
  label: string,
  disabled = false,
): string => {
  const hint = esc(label)
  const off = disabled ? ' disabled' : ''
  return `<button class="c-icon_btn" data-wt="${action}" data-i="${index}" title="${hint}" aria-label="${hint}"${off}>${icon(glyph)}</button>`
}

/** One card: agent dot, name, branch, actions, last commit, distance from the base and the flags. */
export const cardHtml = (row: BoardRow, index: number, board: Board, isShown: boolean): string => {
  const dot = row.agent ? AGENT_DOT[row.agent] : NO_WORKSPACE_DOT
  const noDiff = row.isBase || !row.ahead || !row.mergeBase
  const head = [
    `<span class="c-wt_agent ${dot.cls}" title="${dot.title}"></span>`,
    `<span class="c-wt_name" title="${esc(row.path)}">${esc(row.name)}</span>`,
    `<span class="c-wt_branch">${icon('branch')}<span>${esc(row.branch ?? 'detached')}</span></span>`,
    '<span class="l-spacer"></span>',
    actionButton('log', index, 'history', 'Show its log'),
    actionButton('diff', index, 'changes', `Diff of its commits against ${board.base}`, noDiff),
    actionButton('open', index, 'open', `Open in ${HOST_NAME}`, !row.workspaceId),
  ].join('')
  return [
    `<article class="c-wt${isShown ? ' is-current' : ''}" data-i="${index}">`,
    `<header class="c-wt_head">${head}</header>`,
    lastCommitOf(row),
    `<div class="c-wt_stats">${statsOf(row, board)}</div>`,
    flagsOf(row, board),
    '</article>',
  ].join('')
}

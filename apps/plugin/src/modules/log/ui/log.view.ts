// The commit log tab: a virtual list of rows with the graph, read page by page from the worker as the
// list is scrolled, plus selection and keyboard movement. Filters live in log-filters.view.ts.
import type { Commit } from '#src/core/shared/git.types.ts'
import type { LogPage } from '#src/modules/log/log.types.ts'
import type { Filters } from '../../../shell/panel.store.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { onAvatarsChange } from '../../avatars/ui/avatars.store.ts'
import { emptyNotice } from './markup.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { LANE_W, LOG_ROW_H, MAX_LANES } from '../../../core/ui/ui.constants.ts'
import { createVirtualList, type VirtualList } from '../../../core/ui/virtual-list.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { loadDetails, resetDetails } from './details.view.ts'
import { createGraph } from './graph-layout.ts'
import { bindLogFilters, fillBranchPicker, logQuery, setSearch } from './log-filters.view.ts'
import { showCommitMenu } from './log-menu.ts'
import { LOADING_ROW, logRowHtml } from './log-render.ts'

const MAX_REFRESH_ROWS = 5000
// A search by changed text can walk the whole history; the worker gives up a little before this.
const LOG_TIMEOUT_MS = 120_000
// Start the next page when the view comes this close to the last loaded row.
const PAGE_AHEAD_ROWS = 40

let rowList: VirtualList
let widestLane = 1

/** A cheap fingerprint of a page: commit hashes with their refs, so a refresh can tell "unchanged". */
const fingerprint = (page: LogPage): string => {
  const parts = page.commits.map((c) => {
    const refs = c.refs.map((r) => `${r.type}${r.name}${r.current ? '*' : ''}`)
    return `${c.hash}:${refs.join(',')}`
  })
  return parts.join('|') + (page.hasMore ? '+' : '')
}

const setBusy = (busy: boolean): void => {
  state.loadingLog = busy
}

const patchFilters = (change: Partial<Filters>): void => {
  Object.assign(state.filters, change)
}

const indexOfHash = (hash: string | null): number =>
  hash === null ? -1 : state.commits.findIndex((c) => c.hash === hash)

const paintRow = (index: number): string => {
  const commit = state.commits[index]
  if (!commit) return LOADING_ROW
  return logRowHtml(index, commit, state.rows[index], {
    selected: commit.hash === state.selected,
    headSha: state.branches?.head.sha,
    narrow: state.narrow,
  })
}

/**
 * Lays out `commits` below the rows already held (or from the top after `restart`), widens the graph
 * column to the widest lane seen and tells the list how many rows it now has.
 */
const appendCommits = (commits: Commit[], restart: boolean): void => {
  if (restart) {
    Object.assign(state, { graph: createGraph(), commits: [], rows: [] })
    widestLane = 1
  }
  const laidOut = state.graph.add(commits)
  state.commits.push(...commits)
  state.rows.push(...laidOut)
  widestLane = laidOut.reduce((widest, row) => Math.max(widest, row.width), widestLane)
  const columnPx = Math.min(widestLane, MAX_LANES) * LANE_W + 12
  document.documentElement.style.setProperty('--graph-w', `${columnPx}px`)
  rowList.setCount(state.commits.length + (state.hasMore ? 1 : 0))
}

const setNotice = (html: string | null): void => {
  const box = $('#logEmpty')
  box.hidden = html === null
  box.innerHTML = html ?? ''
}

const noticeForNoCommits = (): string => {
  const { text, author, since, ref } = state.filters
  const filtered = Boolean(text || author || since) || ref !== 'all'
  return filtered
    ? emptyNotice(
        'No matching commits',
        'Clear the search, user, date or branch filter to see more.',
        false,
      )
    : emptyNotice('No commits yet', 'Make the first commit from the Changes tab.', false)
}

const pageQuery = (skip: number, limit: number) => ({ ...logQuery(state.filters), skip, limit })

/**
 * Reads the log from the top, for a new repository or a changed filter. The selected commit stays
 * selected when it is still in the new list. A newer request makes an older answer void.
 */
export const loadLog = async (keepSelection = true): Promise<void> => {
  const ticket = ++state.logToken
  setBusy(true)
  const answer = await git('git.log', pageQuery(0, state.pageSize), LOG_TIMEOUT_MS).then(
    (page) => ({ page }),
    (failure: unknown) => ({ failure }),
  )
  if (ticket !== state.logToken) return
  setBusy(false)

  if ('failure' in answer) {
    state.hasMore = false
    appendCommits([], true)
    setNotice(esc(errorText(answer.failure)))
    return
  }
  const { page } = answer
  state.hasMore = page.hasMore
  state.sig.log = fingerprint(page)
  appendCommits(page.commits, true)
  $('#rows').scrollTop = 0
  setNotice(page.commits.length > 0 ? null : noticeForNoCommits())

  const kept = keepSelection ? indexOfHash(state.selected) : -1
  if (kept < 0) return resetDetails()
  rowList.scrollTo(kept, 'center')
  if (state.details?.hash !== state.selected) void loadDetails(state.selected as string)
}

/** The next page, requested when the list scrolls near its end. Only a restart voids it. */
const loadNextPage = async (): Promise<void> => {
  if (!state.hasMore || state.loadingLog) return
  const ticket = state.logToken
  setBusy(true)
  try {
    const page = await git(
      'git.log',
      pageQuery(state.commits.length, state.pageSize),
      LOG_TIMEOUT_MS,
    )
    if (ticket !== state.logToken) return
    state.hasMore = page.hasMore
    appendCommits(page.commits, false)
    state.sig.log = fingerprint({ commits: state.commits, hasMore: state.hasMore })
  } catch (failure) {
    toastError('Could not load more commits', failure)
  } finally {
    if (ticket === state.logToken) setBusy(false)
  }
}

/** Re-reads what is loaded in the background and redraws only if a commit or a ref changed. */
export const refreshLog = async (): Promise<void> => {
  const repoAtStart = state.repo
  const ticket = ++state.logToken
  const rowsWanted = Math.min(Math.max(state.pageSize, state.commits.length), MAX_REFRESH_ROWS)
  const page = await git('git.log', pageQuery(0, rowsWanted), LOG_TIMEOUT_MS)
  if (ticket !== state.logToken || repoAtStart !== state.repo) return
  const latest = fingerprint(page)
  if (latest === state.sig.log) return
  state.sig.log = latest
  state.hasMore = page.hasMore
  appendCommits(page.commits, true)
  setNotice(page.commits.length > 0 ? null : noticeForNoCommits())
  // The selected commit vanished (amended, reset, filtered out): show that, not a stale view.
  if (state.selected && indexOfHash(state.selected) < 0) resetDetails()
}

export const selectRow = (index: number, scrollIntoView = true): void => {
  const commit = state.commits[index]
  if (!commit) return
  state.selected = commit.hash
  if (scrollIntoView) rowList.scrollTo(index)
  rowList.refresh()
  void loadDetails(commit.hash)
}

/** Drops the selection and closes the details. */
export const clearSelection = (): void => {
  resetDetails()
  rowList.refresh()
}

/** Shows a commit: selects it when it is loaded, otherwise searches the log for its hash. */
export const gotoCommit = async (hash: string): Promise<void> => {
  const loaded = indexOfHash(hash)
  if (loaded >= 0) return selectRow(loaded)
  setSearch(hash, 'message')
  await loadLog(false)
  if (state.commits.length > 0) selectRow(0)
}

export const setRefFilter = (ref: string): void => {
  patchFilters({ ref })
  fillBranchPicker()
  void loadLog()
}

/** Redraws the rows in view: dates change form in a narrow panel, and HEAD may have moved. */
export const refreshLogRows = (): void => rowList?.refresh()

/** Where the arrow, paging and Home/End keys take the selection; null for any other key. */
const keyTarget = (key: string, from: number, lastRow: number, pageRows: number): number | null => {
  switch (key) {
    case 'ArrowDown':
      return Math.min(from + 1, lastRow)
    case 'ArrowUp':
      return Math.max(from - 1, 0)
    case 'PageDown':
      return Math.min(from + pageRows, lastRow)
    case 'PageUp':
      return Math.max(from - pageRows, 0)
    case 'Home':
      return 0
    case 'End':
      return lastRow
    default:
      return null
  }
}

const onRowsKey = (e: KeyboardEvent): void => {
  if (state.commits.length === 0) return
  if (e.key === 'Escape' && state.selected) {
    e.preventDefault()
    return clearSelection()
  }
  const target = keyTarget(
    e.key,
    indexOfHash(state.selected),
    state.commits.length - 1,
    rowList.pageSize(),
  )
  if (target === null) return
  e.preventDefault()
  if (target !== indexOfHash(state.selected)) selectRow(target)
}

const onRowsContextMenu = (e: MouseEvent): void => {
  const row = closest(e, '.c-log_row[data-i]')
  if (!row) return
  const index = Number(row.dataset.i)
  const commit = state.commits[index]
  if (!commit) return
  if (commit.hash !== state.selected) selectRow(index, false)
  showCommitMenu(e, commit)
}

export const initLog = (): void => {
  const scroller = $('#rows')
  rowList = createVirtualList({
    scroller,
    rowHeight: LOG_ROW_H,
    render: paintRow,
    onRender: (_firstShown, lastShown) => {
      if (state.hasMore && lastShown > state.commits.length - PAGE_AHEAD_ROWS) void loadNextPage()
    },
  })
  scroller.addEventListener('click', (e) => {
    const row = closest(e, '.c-log_row[data-i]')
    if (row) selectRow(Number(row.dataset.i), false)
  })
  scroller.addEventListener('contextmenu', onRowsContextMenu)
  scroller.addEventListener('keydown', onRowsKey)
  // Pictures arrive after the rows were drawn: draw the visible ones again.
  onAvatarsChange(refreshLogRows)
  bindLogFilters({ reload: () => void loadLog(), pickRef: setRefFilter })
}

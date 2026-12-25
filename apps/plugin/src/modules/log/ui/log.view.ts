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
import { createDots, createGraph } from './graph-layout.ts'
import { bindLogFilters, fillBranchPicker, logQuery, setSearch } from './log-filters.view.ts'
import { showCommitMenu } from './log-menu.ts'
import { LOADING_ROW, logRowHtml } from './log-render.ts'

// A quiet refresh compares this many rows; a new commit or a moved ref nearly always shows there.
const MAX_REFRESH_ROWS = 5000
// A search by changed text can walk the whole history; the worker gives up a little before this.
const LOG_TIMEOUT_MS = 120_000
// Start the next page when the view comes this close to the last loaded row.
const PAGE_AHEAD_ROWS = 40

let rowList: VirtualList
let widestLane = 1
// The question the rows on show answer: which repository, which filters. Null while there is no answer.
let shownQuery: string | null = null
// The search for a commit to go to, until its answer is on show: a refresh may be the one to bring it.
let goingTo: string | null = null

const wantedQuery = (): string => JSON.stringify([state.repo, logQuery(state.filters)])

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

/** True when the filters leave out commits. A branch does not: its log has every ancestor. */
const hidesCommits = ({ text, author, since }: Filters): boolean => Boolean(text || author || since)

/**
 * Lays out `commits` below the rows already held (or from the top after `restart`), widens the graph
 * column to the widest lane seen and tells the list how many rows it now has.
 */
const appendCommits = (commits: Commit[], restart: boolean): void => {
  if (restart) {
    const graph = hidesCommits(state.filters) ? createDots() : createGraph()
    Object.assign(state, { graph, commits: [], rows: [] })
    widestLane = 1
  }
  const laidOut = state.graph.add(commits)
  state.commits = state.commits.concat(commits)
  state.rows = state.rows.concat(laidOut)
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
  const filtered = hidesCommits(state.filters) || state.filters.ref !== 'all'
  return filtered
    ? emptyNotice(
        'No matching commits',
        'Clear the search, user, date or branch filter to see more.',
        false,
      )
    : emptyNotice('No commits yet', 'Make the first commit from the Changes tab.', false)
}

/**
 * Reads the log on from `held`, its first commits, until there are `wanted` of them, or until
 * `isCurrent` says nobody waits for them. The worker ends an answer early when more would not fit in it.
 *
 * Commits are asked for by their place in the log, and places move when it changes. So each answer
 * starts with the last commit held: when another one is there, all of it is read again from the top,
 * and `goesOn` is false because the answer no longer begins with `held`.
 */
const readCommits = async (
  held: Commit[],
  wanted: number,
  isCurrent: () => boolean,
): Promise<LogPage & { goesOn: boolean }> => {
  const query = logQuery(state.filters)
  let goesOn = true
  let commits = held
  let hasMore = true
  // 0 once an answer had room for the held commit only; the one after it then has to come alone.
  let overlap = 1
  while (hasMore && commits.length < wanted && isCurrent()) {
    const skip = Math.max(commits.length - overlap, 0)
    const page = await git('git.log', { ...query, skip, limit: wanted - skip }, LOG_TIMEOUT_MS)
    const repeated = commits.slice(skip)
    if (repeated.some((commit, i) => page.commits[i]?.hash !== commit.hash)) {
      goesOn = false
      commits = []
      continue
    }
    const further = page.commits.slice(repeated.length)
    commits = commits.concat(further)
    hasMore = page.hasMore && page.commits.length > 0
    overlap = further.length > 0 ? 1 : 0
  }
  return { commits, hasMore, goesOn }
}

/**
 * Starts a read of the log from the top, which voids every read before it, a next page included. That
 * one leaves the busy flag to the newer read, so whatever comes of it, this read must `end`.
 */
const startReading = () => {
  const ticket = ++state.logToken
  const { repo } = state
  setBusy(true)
  return {
    isCurrent: (): boolean => ticket === state.logToken && repo === state.repo,
    end: (): void => {
      if (ticket === state.logToken) setBusy(false)
    },
  }
}

const clearRows = (): void => {
  shownQuery = null
  state.hasMore = false
  appendCommits([], true)
}

/**
 * Reads the log from the top, for a new repository or a changed filter. The selected commit stays
 * selected when it is still in the new list. A newer request makes an older answer void.
 */
export const loadLog = async (keepSelection = true): Promise<void> => {
  const { isCurrent, end } = startReading()
  const answer = await readCommits([], state.pageSize, isCurrent).then(
    (page) => ({ page }),
    (failure: unknown) => ({ failure }),
  )
  end()
  if (!isCurrent()) return

  if ('failure' in answer) {
    clearRows()
    setNotice(esc(errorText(answer.failure)))
    return
  }
  const { page } = answer
  shownQuery = wantedQuery()
  state.hasMore = page.hasMore
  appendCommits(page.commits, true)
  $('#rows').scrollTop = 0
  setNotice(page.commits.length > 0 ? null : noticeForNoCommits())

  const found = goingTo === shownQuery && page.commits.length > 0
  goingTo = null
  if (found) return selectRow(0)
  const kept = keepSelection ? indexOfHash(state.selected) : -1
  if (kept < 0) return resetDetails()
  rowList.scrollTo(kept, 'center')
  if (state.details?.hash !== state.selected) void loadDetails(state.selected as string)
}

/** Empties the log for another repository. Whatever is still being read is for the one before. */
export const resetLog = (): void => {
  state.logToken += 1
  setBusy(false)
  clearRows()
  setNotice(null)
}

/** Puts a newer reading of the same log in place of the rows on show, where the reader is. */
const redraw = (page: LogPage): void => {
  state.hasMore = page.hasMore
  appendCommits(page.commits, true)
  setNotice(page.commits.length > 0 ? null : noticeForNoCommits())
  // The selected commit vanished (amended, reset, filtered out): show that, not a stale view.
  if (state.selected && indexOfHash(state.selected) < 0) resetDetails()
}

/** The next page, requested when the list scrolls near its end. Only a restart voids it. */
const loadNextPage = async (): Promise<void> => {
  if (!state.hasMore || state.loadingLog) return
  const { logToken: ticket, repo } = state
  const isCurrent = (): boolean => ticket === state.logToken && repo === state.repo
  setBusy(true)
  try {
    const held = state.commits
    const page = await readCommits(held, held.length + state.pageSize, isCurrent)
    if (!isCurrent()) return
    if (!page.goesOn) return redraw(page)
    state.hasMore = page.hasMore
    appendCommits(page.commits.slice(held.length), false)
  } catch (failure) {
    toastError('Could not load more commits', failure)
  } finally {
    if (ticket === state.logToken) setBusy(false)
  }
}

/** The first `count` rows on show, as the page that would bring them. */
const shownPage = (count: number): LogPage => ({
  commits: state.commits.slice(0, count),
  hasMore: state.commits.length > count || state.hasMore,
})

const redrawIfChanged = async (isCurrent: () => boolean): Promise<void> => {
  const loaded = state.commits.length
  const compared = Math.max(state.pageSize, Math.min(loaded, MAX_REFRESH_ROWS))
  let page = await readCommits([], compared, isCurrent)
  if (!isCurrent() || fingerprint(page) === fingerprint(shownPage(page.commits.length))) return
  // The rows further down are read again too, so that the list does not shrink under the reader.
  if (page.hasMore && loaded > compared) {
    page = await readCommits(page.commits, loaded, isCurrent)
    if (!isCurrent()) return
  }
  redraw(page)
}

/**
 * Re-reads what is loaded in the background and redraws only if a commit or a ref changed. While the
 * log of other filters is still being read, this read replaces that one: it then has to show the new
 * list, or say why there is none, because the rows on show belong to the filters before.
 */
export const refreshLog = async (): Promise<void> => {
  if (shownQuery !== wantedQuery()) return loadLog()
  const { isCurrent, end } = startReading()
  try {
    await redrawIfChanged(isCurrent)
  } finally {
    end()
    // A next page this made void, or that was due meanwhile, is asked for when the rows are drawn.
    if (isCurrent()) rowList.refresh()
  }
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
  goingTo = wantedQuery()
  await loadLog(false)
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

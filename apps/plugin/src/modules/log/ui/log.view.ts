// The commit log: a virtual list of rows with the graph, paged from the worker as you scroll, plus
// the text, branch, user and date filters above it.
import type { Commit } from '#src/core/shared/git.types.ts'
import type { LogPage } from '#src/modules/log/log.types.ts'
import {
  checkout,
  cherryPick,
  newBranch,
  newTag,
  resetTo,
  revertCommit,
} from '../../branches/ui/branch-ops.service.ts'
import { renderDetailsEmpty, loadDetails, copyMessage } from './details.view.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { esc, shortRev } from '../../../core/ui/format.utils.ts'
import { createGraph } from './graph-layout.ts'
import { LOADING_ROW, logRowHtml } from './log-render.ts'
import { copyText, showMenu, toastError } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { LANE_W, LOG_ROW_H, MAX_LANES } from '../../../core/ui/ui.constants.ts'
import { createVirtualList, type VirtualList } from '../../../core/ui/virtual-list.ts'

let list: VirtualList
let lanes = 1

const logSig = (page: LogPage): string =>
  page.commits
    .map(
      (c) => c.hash + ':' + c.refs.map((r) => r.type + r.name + (r.current ? '*' : '')).join(','),
    )
    .join('|') + (page.hasMore ? '+' : '')

const renderRow = (i: number): string => {
  const c = state.commits[i]
  if (!c) return LOADING_ROW
  return logRowHtml(i, c, state.rows[i], {
    selected: c.hash === state.selected,
    headSha: state.branches?.head.sha,
    narrow: state.narrow,
  })
}

/** Lays out commits from row 0 (reset) or after the loaded ones, and sizes the graph column. */
const layout = (commits: Commit[], reset: boolean): void => {
  if (reset) {
    state.graph = createGraph()
    state.commits = []
    state.rows = []
    lanes = 1
  }
  const rows = state.graph.add(commits)
  state.commits.push(...commits)
  state.rows.push(...rows)
  for (const r of rows) lanes = Math.max(lanes, r.width)
  document.documentElement.style.setProperty(
    '--graph-w',
    `${Math.min(lanes, MAX_LANES) * LANE_W + 12}px`,
  )
  list.setCount(state.commits.length + (state.hasMore ? 1 : 0))
}

const showEmpty = (text: string | null): void => {
  const el = $('#logEmpty')
  el.hidden = !text
  el.innerHTML = text ?? ''
}

const emptyText = (): string => {
  const f = state.filters
  return f.text || f.author || f.since || f.ref !== 'all'
    ? '<strong>No matching commits</strong>Clear the text, user, date or branch filter to see more.'
    : '<strong>No commits yet</strong>Make the first commit from the Changes tab.'
}

const query = (skip: number, limit: number) => ({ ...state.filters, skip, limit })

/** Reads the log from the top: a new repository or filter. Keeps the selected commit when it is still listed. */
export const loadLog = async (keepSelection = true): Promise<void> => {
  const token = ++state.logToken
  state.loadingLog = true
  let page: LogPage
  try {
    page = await git('git.log', query(0, state.pageSize))
  } catch (err) {
    if (token !== state.logToken) return
    state.loadingLog = false
    state.hasMore = false
    layout([], true)
    return showEmpty(esc(errorText(err)))
  }
  if (token !== state.logToken) return
  state.loadingLog = false
  state.hasMore = page.hasMore
  state.sig.log = logSig(page)
  layout(page.commits, true)
  $('#rows').scrollTop = 0
  showEmpty(page.commits.length ? null : emptyText())
  const keep =
    keepSelection && state.selected ? state.commits.findIndex((c) => c.hash === state.selected) : -1
  if (keep >= 0) {
    list.scrollTo(keep, 'center')
    if (state.details?.hash !== state.selected) void loadDetails(state.selected as string)
  } else renderDetailsEmpty()
}

/** The next page, when the list scrolls near its end. Keeps the token: only a reset invalidates. */
const loadMore = async (): Promise<void> => {
  if (state.loadingLog || !state.hasMore) return
  const token = state.logToken
  state.loadingLog = true
  try {
    const page = await git('git.log', query(state.commits.length, state.pageSize))
    if (token !== state.logToken) return
    state.hasMore = page.hasMore
    layout(page.commits, false)
    state.sig.log = logSig({ commits: state.commits, hasMore: state.hasMore })
  } catch (err) {
    toastError('Could not load more commits', err)
  } finally {
    if (token === state.logToken) state.loadingLog = false
  }
}

/** Re-reads the loaded part of the log in the background; redraws only when commits or refs changed. */
export const refreshLog = async (): Promise<void> => {
  const repo = state.repo
  const token = ++state.logToken
  const page = await git(
    'git.log',
    query(0, Math.min(Math.max(state.pageSize, state.commits.length), 5000)),
  )
  if (token !== state.logToken || repo !== state.repo) return
  const sig = logSig(page)
  if (sig === state.sig.log) return
  state.sig.log = sig
  state.hasMore = page.hasMore
  layout(page.commits, true)
  showEmpty(page.commits.length ? null : emptyText())
  // The selected commit is gone (amended, reset or filtered out): say so instead of a stale view.
  if (state.selected && !state.commits.some((c) => c.hash === state.selected)) renderDetailsEmpty()
}

export const selectRow = (i: number, scroll = true): void => {
  const c = state.commits[i]
  if (!c) return
  state.selected = c.hash
  if (scroll) list.scrollTo(i)
  list.refresh()
  void loadDetails(c.hash)
}

/** Unselects the commit and closes its details. */
export const clearSelection = (): void => {
  renderDetailsEmpty()
  list.refresh()
}

/** Shows a commit: selects it when loaded, else searches the log for its hash. */
export const gotoCommit = async (hash: string): Promise<void> => {
  const i = state.commits.findIndex((c) => c.hash === hash)
  if (i >= 0) return selectRow(i)
  $<HTMLInputElement>('#textFilter').value = hash
  state.filters.text = hash
  await loadLog(false)
  if (state.commits.length) selectRow(0)
}

export const renderBranchSelect = (): void => {
  const b = state.branches
  const sel = $<HTMLSelectElement>('#branchSelect')
  const ref = state.filters.ref
  const opt = (v: string, label = v): string => `<option value="${esc(v)}">${esc(label)}</option>`
  const opts = [opt('all', 'All branches'), opt('HEAD')]
  if (b) {
    opts.push(`<optgroup label="Local">${b.locals.map((l) => opt(l.name)).join('')}</optgroup>`)
    if (b.remotes.length)
      opts.push(`<optgroup label="Remote">${b.remotes.map((r) => opt(r.name)).join('')}</optgroup>`)
  }
  const known =
    ['all', 'HEAD'].includes(ref) ||
    b?.locals.some((l) => l.name === ref) ||
    b?.remotes.some((r) => r.name === ref)
  if (!known) opts.push(opt(ref))
  sel.innerHTML = opts.join('')
  sel.value = ref
}

export const setRefFilter = (ref: string): void => {
  state.filters.ref = ref
  renderBranchSelect()
  void loadLog()
}

let authorsLoaded = ''
/** Authors fill the User filter on first use: reading them walks the whole history. */
const loadAuthors = async (): Promise<void> => {
  if (authorsLoaded === state.repo) return
  authorsLoaded = state.repo ?? ''
  try {
    const authors = await git('git.authors')
    const sel = $<HTMLSelectElement>('#userSelect')
    const cur = sel.value
    sel.innerHTML =
      '<option value="">User</option>' +
      authors.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('')
    sel.value = cur
  } catch {
    authorsLoaded = ''
  }
}

/** Filters back to defaults for a new repository. */
export const resetLogFilters = (): void => {
  authorsLoaded = ''
  for (const id of ['#textFilter', '#userSelect', '#dateSelect']) $<HTMLInputElement>(id).value = ''
  $<HTMLSelectElement>('#userSelect').innerHTML = '<option value="">User</option>'
}

const onRowContext = (e: MouseEvent): void => {
  const el = closest(e, '.c-log_row[data-i]')
  if (!el) return
  const i = Number(el.dataset.i)
  const c = state.commits[i]
  if (!c) return
  if (c.hash !== state.selected) selectRow(i, false)
  const here = c.refs.filter((r) => r.type === 'local' && !r.current)
  showMenu(e, [
    { head: `${shortRev(c.hash)} ${c.subject}` },
    { label: 'Copy Revision Number', run: () => copyText(c.hash) },
    { label: 'Copy Commit Message', run: () => copyMessage(c) },
    '-',
    ...here.map((r) => ({ label: `Checkout '${r.name}'`, run: () => checkout(r.name) })),
    { label: 'Checkout Revision (Detached)', run: () => checkout(c.hash, { detach: true }) },
    { label: 'New Branch…', run: () => newBranch(c.hash) },
    { label: 'New Tag…', run: () => newTag(c.hash) },
    '-',
    { label: 'Cherry-Pick', run: () => cherryPick(c) },
    { label: 'Revert Commit', run: () => revertCommit(c) },
    {
      label: 'Reset Current Branch to Here…',
      run: () => resetTo(c),
      danger: true,
      disabled: !state.branches?.head.sha,
    },
  ])
}

const onKey = (e: KeyboardEvent): void => {
  if (!state.commits.length) return
  if (e.key === 'Escape' && state.selected) {
    e.preventDefault()
    return clearSelection()
  }
  const cur = state.commits.findIndex((c) => c.hash === state.selected)
  const last = state.commits.length - 1
  const page = list.pageSize()
  const moves: Record<string, number> = {
    ArrowDown: Math.min(cur + 1, last),
    ArrowUp: Math.max(cur - 1, 0),
    PageDown: Math.min(cur + page, last),
    PageUp: Math.max(cur - page, 0),
    Home: 0,
    End: last,
  }
  if (!(e.key in moves)) return
  e.preventDefault()
  if (moves[e.key] !== cur) selectRow(moves[e.key])
}

let textTimer = 0
export const initLog = (): void => {
  const rows = $('#rows')
  list = createVirtualList({
    scroller: rows,
    rowHeight: LOG_ROW_H,
    render: renderRow,
    onRender: (_first, lastVisible) => {
      if (state.hasMore && lastVisible > state.commits.length - 40) void loadMore()
    },
  })
  rows.addEventListener('click', (e) => {
    const el = closest(e, '.c-log_row[data-i]')
    if (el) selectRow(Number(el.dataset.i), false)
  })
  rows.addEventListener('contextmenu', onRowContext)
  rows.addEventListener('keydown', onKey)

  const text = $<HTMLInputElement>('#textFilter')
  const applyText = (): void => {
    clearTimeout(textTimer)
    if (state.filters.text === text.value.trim()) return
    state.filters.text = text.value.trim()
    void loadLog()
  }
  text.addEventListener('input', () => {
    clearTimeout(textTimer)
    textTimer = setTimeout(applyText, 350)
  })
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyText()
    else if (e.key === 'Escape' && text.value) {
      text.value = ''
      applyText()
    }
  })
  $<HTMLSelectElement>('#branchSelect').addEventListener('change', (e) => {
    state.branchSel = null
    setRefFilter((e.target as HTMLSelectElement).value)
  })
  const user = $<HTMLSelectElement>('#userSelect')
  user.addEventListener('pointerdown', () => void loadAuthors())
  user.addEventListener('focus', () => void loadAuthors())
  user.addEventListener('change', () => {
    state.filters.author = user.value
    void loadLog()
  })
  $<HTMLSelectElement>('#dateSelect').addEventListener('change', (e) => {
    state.filters.since = (e.target as HTMLSelectElement).value
    void loadLog()
  })
}

/** Redraws rows in view: dates switch form in a narrow panel, HEAD moved. */
export const refreshLogRows = (): void => list?.refresh()

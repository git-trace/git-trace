// Which repository the panel shows: Orca's workspaces, following Orca's focus, the person's picks,
// and the refresh that re-reads everything about the repository.
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { loadBoard, resetBoard } from '../../worktrees/ui/board.view.ts'
import { loadBranches } from '../../branches/ui/branch-tree.view.ts'
import { clearChangesDiff, loadStatus, refreshStashes } from '../../changes/ui/changes.view.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { resetDetails } from '../../log/ui/details.view.ts'
import { $, writePref } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { resetLogFilters } from '../../log/ui/log-filters.view.ts'
import { loadLog, refreshLog } from '../../log/ui/log.view.ts'
import { toast, toastError } from '../../../core/ui/overlay.ts'
import { emptyFilters, state } from '../../../shell/panel.store.ts'
import { request } from '../../../core/ui/request.service.ts'
import { renderSwitcher } from './switcher.view.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'

const refreshing = new Map<string, Promise<void>>()

/**
 * Re-reads branches, status, stashes and the log. A background refresh (after an action, a fetch, the
 * window regaining focus) only redraws what changed, keeping scroll positions, selection and diffs.
 */
export const refreshAll = (background = true): Promise<void> => {
  const repo = state.repo
  if (!repo) return Promise.resolve()
  const key = `${repo}\n${background}`
  const running = refreshing.get(key)
  if (running) return running
  const run = (async () => {
    // Branches first: the log's HEAD marker and the status comparison read them.
    const first = await Promise.allSettled([loadBranches(), refreshStashes()])
    const rest = await Promise.allSettled([
      loadStatus(),
      background ? refreshLog() : loadLog(false),
    ])
    const failed = [...first, ...rest].find((r) => r.status === 'rejected')
    if (failed && repo === state.repo)
      toastError('Could not read the repository', (failed as PromiseRejectedResult).reason)
  })().finally(() => refreshing.delete(key))
  refreshing.set(key, run)
  return run
}

const showFatal = (text: string): void => {
  const el = $('#logEmpty')
  el.hidden = false
  el.innerHTML = `<strong>Nothing to show</strong>${esc(text)}`
}

export const setRepo = async (path: string | null): Promise<void> => {
  state.repo = path
  state.filters = emptyFilters()
  state.sig = { log: '', branches: '', status: '', stashes: '' }
  state.stashes = []
  state.branches = null
  state.status = null
  state.branchSel = null
  state.changeSel = null
  state.conflictCount = null
  state.stashConflict = false
  state.stashKept = false
  state.lastOp = ''
  resetLogFilters()
  conflictsDialog.close()
  renderSwitcher()
  resetDetails()
  clearChangesDiff()
  $('#branchTree').innerHTML = ''
  resetBoard()
  if (path) await refreshAll(false)
  if (path && state.tab === 'board') void loadBoard()
}

/**
 * Which workspace Orca has focused. Orca names it by display name and branch, which several workspaces
 * can share, so ties go to what the person last picked or what the panel shows. undefined when Orca
 * reports no focus (Settings is open), null when the match stays ambiguous: neither moves the panel.
 */
const resolveFocus = (ctx: RepoContext): string | null | undefined => {
  if (!ctx.hasContext) return undefined
  const ids = ctx.candidates.length ? ctx.candidates : ctx.focused ? [ctx.focused] : []
  if (ids.length <= 1) return ids[0] ?? null
  const shown = state.workspaces.find((w) => w.path === state.repo)?.id
  return [state.lastPickedId, shown, state.focusedId].find((p) => p && ids.includes(p)) ?? null
}

let seq = 0
let listSig = ''
/**
 * Reads Orca's workspaces. Follows Orca's focus only when the focused workspace actually changes:
 * workspace.changed also fires for terminals opening and closing, which must not move the panel.
 */
export const loadWorkspaces = async (): Promise<void> => {
  const mine = ++seq
  const pickSeq = state.pickSeq
  let ctx: RepoContext
  try {
    ctx = await request('repo.context')
  } catch (err) {
    if (mine === seq && !state.repo) showFatal(String((err as Error)?.message ?? err))
    return
  }
  // A newer read started, or the person picked a workspace meanwhile: this answer is stale.
  if (mine !== seq) return
  const sig = JSON.stringify(ctx.workspaces)
  const listChanged = sig !== listSig
  listSig = sig
  state.workspaces = ctx.workspaces

  const fid = resolveFocus(ctx)
  const firstLoad = state.focusedId === undefined
  const focusMoved = !!fid && fid !== state.focusedId
  if (focusMoved) state.focusedId = fid
  else if (firstLoad && fid === null) state.focusedId = null

  const focused = state.workspaces.find((w) => w.id === state.focusedId && w.git)
  const plain =
    focusMoved && !firstLoad && state.repo
      ? state.workspaces.find((w) => w.id === state.focusedId && !w.git)
      : null
  if (plain)
    toast(
      `${plain.name} is not a Git repository`,
      'The panel keeps showing the previous repository.',
      { timeout: 4000 },
    )
  let next = state.repo
  if (focusMoved && focused && state.follow && pickSeq === state.pickSeq) next = focused.path
  if (!next) {
    const last = state.workspaces.find((w) => w.id === state.lastPickedId && w.git)
    next = focused?.path ?? last?.path ?? state.workspaces.find((w) => w.git)?.path ?? null
  } else if (!state.workspaces.some((w) => w.path === next)) {
    // The workspace was removed from Orca.
    next = focused?.path ?? state.workspaces.find((w) => w.git)?.path ?? null
  }
  if (next !== state.repo) await setRepo(next)
  else if (listChanged || focusMoved) renderSwitcher()
  if (!next) showFatal('Add a Git repository or worktree to Orca to see it here.')
}

let wsTimer = 0
export const scheduleWorkspaces = (): void => {
  clearTimeout(wsTimer)
  wsTimer = setTimeout(() => void loadWorkspaces(), 300)
}

/** Shows a workspace's Git; openInOrca also brings it up in Orca's window. */
export const pickWorkspace = async (
  w: WorkspaceEntry | undefined,
  openInOrca = false,
): Promise<void> => {
  if (!w?.git) return
  // A pick wins over any workspace read in flight, and breaks later ties toward it.
  state.pickSeq++
  seq++
  state.lastPickedId = w.id
  writePref(PREF_KEYS.lastPicked, w.id)
  if (openInOrca) {
    // Orca will report this focus by name only; record it so it is not read as a move elsewhere.
    state.focusedId = w.id
    request('workspace.focus', { workspaceId: w.id }).catch((err) =>
      toastError('Could not open the workspace in Orca', err),
    )
  }
  if (w.path !== state.repo) await setRepo(w.path)
}

// Which repository the panel shows: Orca's workspaces, following Orca's focus, the person's picks.
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { loadBoard, resetBoard } from '../../worktrees/ui/board.view.ts'
import { drawBranches } from '../../branches/ui/branch-tree.view.ts'
import { resetChanges } from '../../changes/ui/changes.view.ts'
import { switchCommitBox } from '../../changes/ui/commit-box.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { resetDetails } from '../../log/ui/details.view.ts'
import { resetLogFilters } from '../../log/ui/log-filters.view.ts'
import { resetLog } from '../../log/ui/log.view.ts'
import { closeRebase } from '../../rebase/ui/rebase.dialog.ts'
import { HOST_NAME } from '../../../core/shared/host-name.ts'
import { $, writePref } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { cancelDialog, hideMenu, toast, toastError } from '../../../core/ui/overlay.ts'
import { closeQuickPick } from '../../../core/ui/quick-pick.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { drawJobs } from '../../../shell/jobs.view.ts'
import { emptyFilters, state } from '../../../shell/panel.store.ts'
import { forgetRefreshes, refreshAll } from './repo-refresh.ts'
import { renderSwitcher } from './switcher.view.ts'
import { nextRepoPath, resolveFocus } from './workspace-follow.utils.ts'

export { refreshAll } from './repo-refresh.ts'

const READ_DEBOUNCE_MS = 300

/** Fills the log area with a message when there is no repository to show. */
const showNothing = (reason: string): void => {
  const area = $('#logEmpty')
  area.hidden = false
  area.innerHTML = `<strong>Nothing to show</strong>${esc(reason)}`
}

const noStashFlags = { stashKept: false, stashConflict: false }

/**
 * Shows another repository (or none). Everything tied to the previous one leaves the screen before the
 * first read: a row that stayed until the new data came would act on the new repository, which may
 * well have a file, a branch or a commit of the same name.
 */
export const setRepo = async (path: string | null): Promise<void> => {
  const previous = state.repo
  const fresh = {
    repo: path,
    filters: emptyFilters(),
    sig: { branches: '', stashes: '', status: '' },
    stashes: [],
    branches: null,
    status: null,
    branchSel: null,
    changeSel: null,
    conflictCount: null,
    ...noStashFlags,
    lastOp: '',
  } satisfies Partial<typeof state>
  Object.assign(state, fresh)
  // An open menu, picker or dialog is about the previous repository; what it does would run on this
  // one, and between worktrees of a project it would even work, since they share their commits.
  hideMenu()
  closeQuickPick()
  cancelDialog()
  closeRebase()
  conflictsDialog.close()
  switchCommitBox(previous, path)
  resetLogFilters()
  renderSwitcher()
  resetLog()
  resetDetails()
  resetChanges()
  drawBranches()
  resetBoard()
  drawJobs()
  forgetRefreshes()
  if (!path) return
  await refreshAll(false)
  if (state.tab === 'board') void loadBoard()
}

/** Brings a workspace up in Orca's own window. */
export const openInOrca = async (workspaceId: string): Promise<void> => {
  try {
    await request('workspace.focus', { workspaceId })
  } catch (err) {
    toastError(`Could not open the workspace in ${HOST_NAME}`, err)
  }
}

let readTicket = 0
let lastListPrint = ''

const focusHints = () => ({
  lastPickedId: state.lastPickedId,
  shownId: state.workspaces.find((w) => w.path === state.repo)?.id,
  focusedId: state.focusedId,
})

/** Applies a fresh Orca report to the focus bookkeeping; true when the focus moved to another workspace. */
const trackFocus = (ctx: RepoContext): { moved: boolean; firstRead: boolean } => {
  const seen = resolveFocus(ctx, focusHints())
  const firstRead = state.focusedId === undefined
  const moved = Boolean(seen) && seen !== state.focusedId
  if (moved) state.focusedId = seen
  else if (firstRead && seen === null) state.focusedId = null
  return { moved, firstRead }
}

/**
 * Reads Orca's workspaces. The panel follows Orca's focus only when the focused workspace really
 * changes: `workspace.changed` also fires for terminals opening and closing, which must not move it.
 */
export const loadWorkspaces = async (): Promise<void> => {
  const ticket = ++readTicket
  const pickAtStart = state.pickSeq
  let ctx: RepoContext
  try {
    ctx = await request('repo.context')
  } catch (err) {
    if (ticket === readTicket && !state.repo) showNothing(errorText(err))
    return
  }
  // A newer read began, or the person picked a workspace in the meantime: this answer is stale.
  if (ticket !== readTicket) return

  const print = JSON.stringify(ctx.workspaces)
  const listChanged = print !== lastListPrint
  lastListPrint = print
  const { workspaces } = ctx
  state.workspaces = workspaces

  const { moved, firstRead } = trackFocus(ctx)
  const focusedWs = state.workspaces.find((w) => w.id === state.focusedId)
  const focused = focusedWs?.git ? focusedWs : undefined
  if (moved && !firstRead && state.repo && focusedWs && !focusedWs.git) {
    toast(
      `${focusedWs.name} is not a Git repository`,
      'The panel keeps showing the previous repository.',
      {
        timeout: 4000,
      },
    )
  }

  const next = nextRepoPath({
    workspaces: state.workspaces,
    current: state.repo,
    focused,
    followFocus: moved && state.follow && pickAtStart === state.pickSeq,
    lastPickedId: state.lastPickedId,
  })
  const repoChanges = next !== state.repo
  if (repoChanges) await setRepo(next)
  else if (listChanged || moved) renderSwitcher()
  if (!next) showNothing(`Add a Git repository or worktree to ${HOST_NAME} to see it here.`)
}

let readTimer = 0
export const scheduleWorkspaces = (): void => {
  clearTimeout(readTimer)
  readTimer = setTimeout(() => void loadWorkspaces(), READ_DEBOUNCE_MS)
}

/** Shows a workspace's Git; `alsoInOrca` brings it up in Orca's window too. */
export const pickWorkspace = async (
  ws: WorkspaceEntry | undefined,
  alsoInOrca = false,
): Promise<void> => {
  if (!ws?.git) return
  // A pick beats any workspace read still in flight, and decides later ties in its favour.
  state.pickSeq += 1
  readTicket += 1
  state.lastPickedId = ws.id
  writePref(PREF_KEYS.lastPicked, ws.id)
  if (alsoInOrca) {
    // Orca will report this focus by name only; note it so it is not read as a move elsewhere.
    state.focusedId = ws.id
    void openInOrca(ws.id)
  }
  if (ws.path !== state.repo) await setRepo(ws.path)
}

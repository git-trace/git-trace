// Re-reads everything about the shown repository: branches, stashes, status and the log.
import { loadBranches } from '../../branches/ui/branch-tree.view.ts'
import { loadStatus, refreshStashes } from '../../changes/ui/changes.view.ts'
import { loadLog, refreshLog } from '../../log/ui/log.view.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { state } from '../../../shell/panel.store.ts'

const inFlight = new Map<string, Promise<void>>()

const reloadViews = async (repo: string, quiet: boolean): Promise<void> => {
  // Branches and stashes first: the log's HEAD marker and the status comparison read them.
  const groundwork = await Promise.allSettled([loadBranches(), refreshStashes()])
  const views = await Promise.allSettled([loadStatus(), quiet ? refreshLog() : loadLog(false)])
  const failure = [...groundwork, ...views].find(
    (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
  )
  if (failure && repo === state.repo) toastError('Could not read the repository', failure.reason)
}

/**
 * A quiet refresh (after an action, a fetch, the window regaining focus) only redraws what changed and
 * keeps scroll positions, selection and open diffs. Equal calls made while one runs share it.
 */
export const refreshAll = (background = true): Promise<void> => {
  const { repo } = state
  if (!repo) return Promise.resolve()
  const slot = `${repo}|${background ? 'quiet' : 'full'}`
  const shared = inFlight.get(slot)
  if (shared) return shared
  const job = reloadViews(repo, background).finally(() => {
    if (inFlight.get(slot) === job) inFlight.delete(slot)
  })
  inFlight.set(slot, job)
  return job
}

/**
 * The panel moved to another repository. A refresh still running belongs to an earlier visit, and the
 * views dropped part of its answers since: coming back must read again instead of waiting for it.
 */
export const forgetRefreshes = (): void => inFlight.clear()

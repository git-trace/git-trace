// Git Trace worker entry. It starts the status tracker, builds the shared context and lets the core
// and each module register their requests and commands. The work itself lives in src/core and
// src/modules.
import type { OrcaWorkerApi } from 'orca/worker'
import { registerCore } from './core/worker/core.worker.ts'
import { createWorkerContext } from './core/worker/worker-context.ts'
import { registerAvatars } from './modules/avatars/worker/avatars.worker.ts'
import { registerBlame } from './modules/blame/worker/blame.worker.ts'
import { registerBranches } from './modules/branches/worker/branches.worker.ts'
import { registerChanges } from './modules/changes/worker/changes.worker.ts'
import { registerConflicts } from './modules/conflicts/worker/conflicts.worker.ts'
import { registerDiff } from './modules/diff/worker/diff.worker.ts'
import { registerLog } from './modules/log/worker/log.worker.ts'
import { registerRebase } from './modules/rebase/worker/rebase.worker.ts'
import { registerStash } from './modules/stash/worker/stash.worker.ts'
import { registerStatusBar } from './modules/status-bar/worker/status-bar.worker.ts'
import { createStatusTracker } from './modules/status-bar/worker/status-tracker.ts'
import { registerWorkspaces } from './modules/workspaces/worker/workspaces.worker.ts'
import { registerWorktrees } from './modules/worktrees/worker/worktrees.worker.ts'

let stopTracking: (() => void) | null = null

const activate = async (orca: OrcaWorkerApi): Promise<void> => {
  const statusTracker = createStatusTracker(orca)
  stopTracking = statusTracker.stop
  const ctx = createWorkerContext(orca, statusTracker)

  registerCore(orca, ctx)
  registerWorkspaces(orca, ctx)
  registerBranches(orca, ctx)
  registerLog(orca, ctx)
  registerRebase(orca)
  registerChanges(orca, ctx)
  registerStash(orca)
  registerDiff(orca)
  registerConflicts(orca, ctx)
  registerBlame(orca)
  registerAvatars(orca)
  registerWorktrees(orca, ctx)
  await registerStatusBar(orca, ctx)
}

/** Stops the status and fetch timers. */
export const deactivate = (): void => {
  stopTracking?.()
  stopTracking = null
}

export default activate

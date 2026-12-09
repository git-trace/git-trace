// Git Trace worker: builds the shared context (status bar tracker, git writes, view requests) and
// lets each module register its requests and commands. The work lives in src/core and src/modules.
import type { OrcaWorkerApi } from 'orca/worker'
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { type PullMode, runAction } from './core/worker/action-dispatch.ts'
import { registerCore } from './core/worker/core.worker.ts'
import { revealPanel } from './core/worker/reveal-panel.ts'
import { registerBlame } from './modules/blame/worker/blame.worker.ts'
import { registerBranches } from './modules/branches/worker/branches.worker.ts'
import { registerChanges } from './modules/changes/worker/changes.worker.ts'
import { registerConflicts } from './modules/conflicts/worker/conflicts.worker.ts'
import { registerDiff } from './modules/diff/worker/diff.worker.ts'
import { registerLog } from './modules/log/worker/log.worker.ts'
import { registerStash } from './modules/stash/worker/stash.worker.ts'
import { registerStatusBar } from './modules/status-bar/worker/status-bar.worker.ts'
import { createStatusTracker } from './modules/status-bar/worker/status-tracker.ts'
import { registerWorkspaces } from './modules/workspaces/worker/workspaces.worker.ts'
import { registerWorktrees } from './modules/worktrees/worker/worktrees.worker.ts'

let stopTracker: (() => void) | null = null

const activate = async (orca: OrcaWorkerApi): Promise<void> => {
  const tracker = createStatusTracker(orca)
  stopTracker = tracker.stop
  const pullMode = async (): Promise<PullMode> => {
    const mode = await orca.settings.get('pullMode').catch(() => 'merge')
    return mode === 'rebase' || mode === 'ff-only' ? mode : 'merge'
  }
  const act: WorkerContext['act'] = async (repo, action, from = null) => {
    try {
      return await runAction(repo, action, { pullMode })
    } finally {
      // Success or not, the repository may have changed (a pull that stopped on conflicts).
      if (repo === tracker.repo()) void tracker.refresh()
      orca.panels.post('repo.changed', { repo, reason: action.op, from })
    }
  }

  // A view a command asks for; a panel that is not loaded yet collects it with ui.pending.
  let pending: { view: ViewRequest; at: number } | null = null
  const show = (view: ViewRequest): void => {
    pending = { view, at: Date.now() }
    orca.panels.post('ui.show', view)
  }
  const showFromCommand = async (view: ViewRequest): Promise<string> => {
    show(view)
    return (await revealPanel('git'))
      ? 'Shown in the Git panel'
      : 'Shown in the Git panel (open it from the right sidebar if it is hidden)'
  }
  const takePending = (): ViewRequest | null => {
    const p = pending
    pending = null
    return p && Date.now() - p.at < 20_000 ? p.view : null
  }
  const ctx: WorkerContext = { tracker, act, show, showFromCommand, takePending }

  registerCore(orca, ctx)
  registerWorkspaces(orca, ctx)
  registerBranches(orca, ctx)
  registerLog(orca, ctx)
  registerChanges(orca, ctx)
  registerStash(orca)
  registerDiff(orca)
  registerConflicts(orca, ctx)
  registerBlame(orca)
  registerWorktrees(orca, ctx)
  await registerStatusBar(orca, ctx)
}

/** Clears the status and fetch timers. */
export const deactivate = (): void => {
  stopTracker?.()
  stopTracker = null
}

export default activate

// Builds the context every module's register function receives: running git writes, and asking the
// open panels (or one that opens later) to show a view.
import type { OrcaWorkerApi } from 'orca/worker'
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import type { StatusTracker } from '#src/modules/status-bar/worker/status-tracker.ts'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { countConflicts } from '../../modules/conflicts/worker/conflicts.ts'
import { CONFLICT_PRONE } from '../shared/action-names.constants.ts'
import { runAction, type PullMode } from './action-dispatch.ts'
import { laneOf, stopHint } from './git-write.ts'
import { createJobs } from './jobs.ts'
import { revealPanel } from './reveal-panel.ts'

/** A view requested while no panel was loaded stays available this long. */
const PENDING_VIEW_TTL_MS = 20_000

export const createWorkerContext = (orca: OrcaWorkerApi, tracker: StatusTracker): WorkerContext => {
  const pullMode = async (): Promise<PullMode> => {
    const setting = await orca.settings.get('pullMode').catch(() => 'merge')
    return setting === 'rebase' || setting === 'ff-only' ? setting : 'merge'
  }

  const announceChange = (repo: string, reason: string, from: string | null): void =>
    orca.panels.post('repo.changed', { repo, reason, from })

  const jobs = createJobs({
    announce: (list) => orca.panels.post('jobs.changed', { jobs: list }),
    stopHint: (repo, op) => stopHint(repo, laneOf(op)),
    conflictsAfter: async (repo, op) => (CONFLICT_PRONE.has(op) ? countConflicts(repo) : 0),
  })

  const act: WorkerContext['act'] = (repo, action, { panel = null, ...waiting }) => {
    const work = async (): Promise<string> => {
      try {
        return await runAction(repo, action, { pullMode })
      } finally {
        // Even a failed action can leave changes behind (a pull that stopped on conflicts).
        if (tracker.repo() === repo) void tracker.refresh()
        announceChange(repo, action.op, panel)
      }
    }
    return jobs.run(repo, action.op, work, waiting)
  }

  // The last requested view, kept for a panel that is not loaded yet (it asks with ui.pending).
  let waiting: { view: ViewRequest; since: number } | null = null

  const show = (view: ViewRequest): void => {
    waiting = { view, since: Date.now() }
    orca.panels.post('ui.show', { ...view })
  }

  const showFromCommand = async (view: ViewRequest): Promise<string> => {
    show(view)
    const revealed = await revealPanel('git')
    const hint = revealed ? '' : ' (open it from the right sidebar if it is hidden)'
    return `Shown in the Git panel${hint}`
  }

  const takePending = (): ViewRequest | null => {
    const taken = waiting
    waiting = null
    if (!taken) return null
    return Date.now() - taken.since < PENDING_VIEW_TTL_MS ? taken.view : null
  }

  return { tracker, act, jobs, show, showFromCommand, takePending }
}

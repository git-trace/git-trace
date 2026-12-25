// What the worker shares with every module's register function.
import type { GitAction } from '#src/core/shared/action.types.ts'
import type { ActionReply } from '#src/core/shared/job.types.ts'
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import type { Jobs, Waiting } from '#src/core/worker/jobs.ts'
import type { StatusTracker } from '#src/modules/status-bar/worker/status-tracker.ts'

/**
 * Runs a write, refreshes the status bar and tells the panels the repository changed. Answers when it is
 * done, or that it is still running when `asked` cannot wait any longer; `panel` is the one that asked.
 */
export type ActFn = (
  repo: string,
  action: GitAction,
  asked: Waiting & { panel?: string | null },
) => Promise<ActionReply>

export type WorkerContext = {
  tracker: StatusTracker
  act: ActFn
  jobs: Jobs
  /** Asks the open panels to show a view. */
  show: (view: ViewRequest) => void
  /** Like show, for a palette command: also brings the panel forward and says what happened. */
  showFromCommand: (view: ViewRequest) => Promise<string>
  /** The view a command asked for while no panel was open, if it is still fresh. */
  takePending: () => ViewRequest | null
}

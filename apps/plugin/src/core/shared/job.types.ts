// A git write as the panels see it: while it runs, and after it ended without anyone waiting for it.
import type { GitActionOp } from '#src/core/shared/action.types.ts'

export type Job = {
  /** Never used twice, not even by a worker that was started again. */
  id: string
  repo: string
  op: GitActionOp
  state: 'running' | 'done' | 'failed'
  /** When it started, in milliseconds since 1970. */
  since: number
  /** While it runs, how to stop it from a terminal; then what git printed, or why it failed. */
  text: string
  /** How many files are in conflict after a failed merge, pull or rebase. */
  conflicts: number
}

/** The answer to a write. `job` names it when it is still running; null when it is done. */
export type ActionReply = { output: string; job: string | null }

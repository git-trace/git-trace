// Runs a git action through the worker: one at a time, announced with a toast, followed by a refresh.
import type { GitAction, GitActionOp } from '#src/core/shared/action.types.ts'
import { lastLines, plural } from './format.utils.ts'
import { toast, toastError } from './overlay.ts'
import { request } from './request.service.ts'
import { git, state } from '../../shell/panel.store.ts'
import { refreshAll } from '../../modules/workspaces/ui/workspace.controller.ts'

type ActOptions = {
  success?: string
  quiet?: boolean
  timeoutMs?: number
  /** False when a next step refreshes. A failure always does: that step will not come. */
  refresh?: boolean
  /** The repository to act on, for a step that follows something the panel may have moved on from. */
  repo?: string | null
}

/** The fields (without `op`) of the action variant that carries the operation O. */
type VariantArgs<A, O> = A extends { op: infer P } ? (O extends P ? Omit<A, 'op'> : never) : never
type ActionArgs<O extends GitActionOp> = VariantArgs<GitAction, O>

const ACT_TIMEOUT_MS = 120_000
const BUSY_TITLE = 'Another Git action is running'
const BUSY_HINT = 'Wait for it to finish, then try again.'

// Names used in toasts; an operation without an entry is shown under its own id.
const OP_LABELS = new Map<GitActionOp, string>([
  ['fetch', 'Fetch'],
  ['pull', 'Update'],
  ['push', 'Push'],
  ['checkout', 'Checkout'],
  ['createBranch', 'New branch'],
  ['deleteBranch', 'Delete branch'],
  ['merge', 'Merge'],
  ['rebase', 'Rebase'],
  ['rebaseSteps', 'Interactive rebase'],
  ['cherryPick', 'Cherry-pick'],
  ['revert', 'Revert'],
  ['reset', 'Reset'],
  ['commit', 'Commit'],
  ['stashPop', 'Stash pop'],
  ['stashApply', 'Stash apply'],
])
export const opLabel = (op: GitActionOp): string => OP_LABELS.get(op) ?? op

const setActing = (on: boolean): void => {
  state.acting = on
}

/** Runs an action and reports it; rethrows what git said. Resolves false if another action is busy. */
export const act = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // Guards against a double click on Commit or Push running the action twice.
  if (state.acting) {
    toast(BUSY_TITLE, BUSY_HINT, { timeout: 3000 })
    return false
  }
  setActing(true)
  state.lastOp = op
  const action = { op, ...args, repo: o.repo ?? state.repo }
  let done = false
  try {
    const reply = await git('git.action', action as never, o.timeoutMs ?? ACT_TIMEOUT_MS)
    done = true
    if (!o.quiet) toast(o.success ?? `${opLabel(op)} done`, lastLines(reply.output))
    return true
  } finally {
    setActing(false)
    if (!done || o.refresh !== false) void refreshAll()
  }
}

// Operations that can stop half way because of conflicts.
const CONFLICT_PRONE = new Set<GitActionOp>([
  'pull',
  'merge',
  'rebase',
  'rebaseSteps',
  'cherryPick',
  'revert',
  'continue',
  'skip',
  'stashApply',
  'stashPop',
])

/**
 * "3 conflicts" when a failed action left the repository with conflicts, else null. The status is
 * read afresh because git's own message for a pull is only the output of its fetch step.
 */
const conflictStop = async (op: GitActionOp, repo: string | null): Promise<string | null> => {
  if (!CONFLICT_PRONE.has(op) || !repo) return null
  const status = await request('git.status', { repo }).catch(() => null)
  const conflicted = (status?.files ?? []).filter((file) => file.kind === 'conflict')
  return conflicted.length > 0 ? plural(conflicted.length, 'conflict') : null
}

/** Like act, but a failure becomes a toast. Stopping on conflicts is a warning, other failures errors. */
export const tryAct = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // If conflicts existed before the call, git refused to start: that is an error, not a stop.
  const conflictedBefore = (state.conflictCount ?? 0) > 0
  const repo = o.repo ?? state.repo
  try {
    return await act(op, args, { ...o, repo })
  } catch (err) {
    const stoppedOn = conflictedBefore ? null : await conflictStop(op, repo)
    if (stoppedOn === null) {
      toastError(`${opLabel(op)} failed`, err)
    } else {
      toast(`${opLabel(op)} stopped on ${stoppedOn}`, 'Resolve them, then continue or commit.', {
        kind: 'warn',
        timeout: 8000,
      })
    }
    return false
  }
}

// Runs a git action through the worker: one at a time, with a toast for the outcome and a refresh after.
import type { GitAction, GitActionOp } from '#src/core/shared/action.types.ts'
import { lastLines, plural } from './format.utils.ts'
import { toast, toastError } from './overlay.ts'
import { git, state } from '../../shell/panel.store.ts'
import { refreshAll } from '../../modules/workspaces/ui/workspace.controller.ts'

type ActOptions = { success?: string; quiet?: boolean; timeoutMs?: number; refresh?: boolean }
/** The fields of the action variant whose op list includes O. */
type ActionArgs<O extends GitActionOp> = GitAction extends infer A
  ? A extends { op: infer P }
    ? O extends P
      ? Omit<A, 'op'>
      : never
    : never
  : never

const OP_LABELS: Partial<Record<GitActionOp, string>> = {
  fetch: 'Fetch',
  pull: 'Update',
  push: 'Push',
  checkout: 'Checkout',
  createBranch: 'New branch',
  deleteBranch: 'Delete branch',
  merge: 'Merge',
  rebase: 'Rebase',
  cherryPick: 'Cherry-pick',
  revert: 'Revert',
  reset: 'Reset',
  commit: 'Commit',
  stashPop: 'Stash pop',
  stashApply: 'Stash apply',
}
export const opLabel = (op: GitActionOp): string => OP_LABELS[op] ?? op

/** Runs an action and reports it; throws what git said. Resolves false when another action is running. */
export const act = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // A double click on Commit or Push must not run it twice.
  if (state.acting) {
    toast('Another Git action is running', 'Wait for it to finish, then try again.', {
      timeout: 3000,
    })
    return false
  }
  state.acting = true
  state.lastOp = op
  try {
    const res = await git('git.action', { op, ...args } as never, o.timeoutMs ?? 120_000)
    if (!o.quiet) toast(o.success ?? `${opLabel(op)} done`, lastLines(res.output))
    return true
  } finally {
    state.acting = false
    if (o.refresh !== false) void refreshAll()
  }
}

const CONFLICT_OPS = new Set<GitActionOp>([
  'merge',
  'pull',
  'rebase',
  'cherryPick',
  'revert',
  'stashPop',
  'stashApply',
  'continue',
  'skip',
])

/**
 * After a failed action that can stop on conflicts: "3 conflicts" when the repository now has some,
 * else null. Read from the status, since git's message for a pull is the fetch output.
 */
const conflictStop = async (op: GitActionOp): Promise<string | null> => {
  if (!CONFLICT_OPS.has(op)) return null
  const st = await git('git.status').catch(() => null)
  const n = st?.files.filter((f) => f.kind === 'conflict').length ?? 0
  return n ? plural(n, 'conflict') : null
}

/** Like act, but shows a failure instead of throwing. Stopping on conflicts is a warning, not an error. */
export const tryAct = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // Conflicts already there mean git refused to start: that one is an error.
  const hadConflicts = (state.conflictCount ?? 0) > 0
  try {
    return await act(op, args, o)
  } catch (err) {
    const stop = hadConflicts ? null : await conflictStop(op)
    if (stop)
      toast(`${opLabel(op)} stopped on ${stop}`, 'Resolve them, then continue or commit.', {
        kind: 'warn',
        timeout: 8000,
      })
    else toastError(`${opLabel(op)} failed`, err)
    return false
  }
}

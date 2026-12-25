// Runs a write the panel asked for: finds the handler of its `op` among the modules' action maps.
import type { GitAction } from '#src/core/shared/action.types.ts'
import { branchActions } from '../../modules/branches/worker/branches.actions.ts'
import { changesActions } from '../../modules/changes/worker/changes.actions.ts'
import { conflictsActions } from '../../modules/conflicts/worker/conflicts.actions.ts'
import { logActions } from '../../modules/log/worker/log.actions.ts'
import { rebaseActions } from '../../modules/rebase/worker/rebase.actions.ts'
import { stashActions } from '../../modules/stash/worker/stash.actions.ts'
import type { ActionContext } from './action.types.ts'
import { GitError, TIMED_OUT } from './git-runner.ts'

export type { ActionContext, PullMode } from './action.types.ts'

type AnyHandler = (repo: string, action: GitAction, ctx: ActionContext) => Promise<string>

const handlers: Readonly<Record<string, AnyHandler>> = {
  // Each map is typed per `op`; the lookup below only has the op as a string, hence the cast.
  ...(branchActions as unknown as Record<string, AnyHandler>),
  ...(logActions as unknown as Record<string, AnyHandler>),
  ...(changesActions as unknown as Record<string, AnyHandler>),
  ...(stashActions as unknown as Record<string, AnyHandler>),
  ...(conflictsActions as unknown as Record<string, AnyHandler>),
  ...(rebaseActions as unknown as Record<string, AnyHandler>),
}

/** A write that was stopped half way may have changed the repository, or the remote, already. */
const withWarning = (err: unknown): unknown =>
  err instanceof GitError && err.code === TIMED_OUT
    ? new GitError(
        `${err.message} and was stopped. Part of its work may be done already: ` +
          'look at the log and the changes before you try again.',
        err,
      )
    : err

export const runAction = async (
  repo: string,
  a: GitAction,
  ctx: ActionContext,
): Promise<string> => {
  // The op comes from the panel: only the handlers' own keys count ("constructor" is not an action).
  if (!Object.prototype.hasOwnProperty.call(handlers, a.op))
    throw new GitError(`Unknown action: ${(a as { op?: string }).op}`)
  try {
    return await handlers[a.op](repo, a, ctx)
  } catch (err) {
    throw withWarning(err)
  }
}

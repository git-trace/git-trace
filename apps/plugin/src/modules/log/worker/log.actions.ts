// Writes on a commit: cherry-pick, revert and reset. A hash passes the revision guard before git sees it.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { LogAction, ResetMode } from '#src/modules/log/log.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { GitError, runGit, WITH_HOOKS } from '../../../core/worker/git-runner.ts'

const RESET_MODES: readonly ResetMode[] = ['soft', 'mixed', 'hard', 'keep']

const validMode = (mode: ResetMode): ResetMode => {
  if (!RESET_MODES.includes(mode)) throw new GitError('Invalid reset mode')
  return mode
}

export const logActions: ActionHandlers<LogAction> = {
  cherryPick: (repo, { hash }) => runGit(repo, ['cherry-pick', assertRev(hash)], WITH_HOOKS),
  revert: (repo, { hash }) => runGit(repo, ['revert', '--no-edit', assertRev(hash)], WITH_HOOKS),
  reset: (repo, { hash, mode }) => runGit(repo, ['reset', `--${validMode(mode)}`, assertRev(hash)]),
}

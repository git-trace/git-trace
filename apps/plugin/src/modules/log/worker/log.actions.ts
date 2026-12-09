// Writes on commits: cherry-pick, revert and reset. Hashes are validated before git sees them.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { LogAction } from '#src/modules/log/log.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'

export const logActions: ActionHandlers<LogAction> = {
  cherryPick: (repo, a) => runGit(repo, ['cherry-pick', assertRev(a.hash)]),
  revert: (repo, a) => runGit(repo, ['revert', '--no-edit', assertRev(a.hash)]),
  reset: (repo, a) => {
    if (!['soft', 'mixed', 'hard', 'keep'].includes(a.mode))
      throw new GitError('Invalid reset mode')
    return runGit(repo, ['reset', `--${a.mode}`, assertRev(a.hash)])
  },
}

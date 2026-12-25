// Writes on a commit: cherry-pick, revert and reset. A hash passes the revision guard before git sees it.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { LogAction, ResetMode } from '#src/modules/log/log.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { GitError } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'

const RESET_MODES: readonly ResetMode[] = ['soft', 'mixed', 'hard', 'keep']

const validMode = (mode: ResetMode): ResetMode => {
  if (!RESET_MODES.includes(mode)) throw new GitError('Invalid reset mode')
  return mode
}

export const logActions: ActionHandlers<LogAction> = {
  cherryPick: (repo, { hash }) => writeGit(repo, ['cherry-pick', assertRev(hash)]),
  revert: (repo, { hash }) => writeGit(repo, ['revert', '--no-edit', assertRev(hash)]),
  reset: (repo, { hash, mode }) =>
    writeGit(repo, ['reset', `--${validMode(mode)}`, assertRev(hash)]),
}

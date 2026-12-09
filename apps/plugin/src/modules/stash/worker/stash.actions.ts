// Writes on stashes: save, pop, apply, drop and branch. Stash names are validated first.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { StashAction } from '#src/modules/stash/stash.types.ts'
import { assertRefName, assertStash } from '../../../core/worker/git-guards.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

export const stashActions: ActionHandlers<StashAction> = {
  // No paths here, and stash cleans what it saved with pathspec magic.
  stash: (repo, a) =>
    runGit(
      repo,
      ['stash', 'push', '--include-untracked', ...(a.message ? ['-m', String(a.message)] : [])],
      { literalPathspecs: false },
    ),
  stashPop: (repo, a) => runGit(repo, ['stash', 'pop', ...(a.ref ? [assertStash(a.ref)] : [])]),
  stashApply: (repo, a) => runGit(repo, ['stash', 'apply', assertStash(a.ref)]),
  stashDrop: (repo, a) => runGit(repo, ['stash', 'drop', ...(a.ref ? [assertStash(a.ref)] : [])]),
  stashBranch: (repo, a) =>
    runGit(repo, ['stash', 'branch', assertRefName(a.name, 'branch name'), assertStash(a.ref)]),
}

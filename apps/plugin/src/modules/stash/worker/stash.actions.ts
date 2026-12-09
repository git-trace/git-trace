// Writes on stashes: save, pop, apply, drop and branch. Stash names are validated before use.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { StashAction } from '#src/modules/stash/stash.types.ts'
import { assertRefName, assertStash } from '../../../core/worker/git-guards.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

const stashCommand = (verb: string, ...operands: string[]): string[] => ['stash', verb, ...operands]

/** pop and drop take the newest stash when no ref is given. */
const optionalEntry = (ref: string | undefined): string[] => (ref ? [assertStash(ref)] : [])

export const stashActions: ActionHandlers<StashAction> = {
  // Saves untracked files too. The pathspecs stash builds for what it cleans use magic, so literal
  // pathspec mode has to be off for this one call.
  stash: (repo, a) => {
    const note = a.message ? ['-m', String(a.message)] : []
    return runGit(repo, stashCommand('push', '--include-untracked', ...note), {
      literalPathspecs: false,
    })
  },
  stashPop: (repo, a) => runGit(repo, stashCommand('pop', ...optionalEntry(a.ref))),
  stashApply: (repo, a) => runGit(repo, stashCommand('apply', assertStash(a.ref))),
  stashDrop: (repo, a) => runGit(repo, stashCommand('drop', ...optionalEntry(a.ref))),
  stashBranch: (repo, a) => {
    const target = assertRefName(a.name, 'branch name')
    return runGit(repo, stashCommand('branch', target, assertStash(a.ref)))
  },
}

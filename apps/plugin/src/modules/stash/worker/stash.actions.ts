// Writes on stashes: save, pop, apply, drop and branch. Stash names are validated before use.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { StashAction } from '#src/modules/stash/stash.types.ts'
import { assertRefName, assertStash } from '../../../core/worker/git-guards.ts'
import { writeGit } from '../../../core/worker/git-write.ts'

const stashCommand = (verb: string, ...operands: string[]): string[] => ['stash', verb, ...operands]

/** pop and drop take the newest stash when no ref is given. */
const optionalEntry = (ref: string | undefined): string[] => (ref ? [assertStash(ref)] : [])

export const stashActions: ActionHandlers<StashAction> = {
  // Saves untracked files too. The pathspecs stash builds for what it cleans use magic, so literal
  // pathspec mode has to be off for this one call.
  stash: (repo, a) => {
    const note = a.message ? ['-m', String(a.message)] : []
    return writeGit(repo, stashCommand('push', '--include-untracked', ...note), {
      literalPathspecs: false,
    })
  },
  stashPop: (repo, a) => writeGit(repo, stashCommand('pop', ...optionalEntry(a.ref))),
  stashApply: (repo, a) => writeGit(repo, stashCommand('apply', assertStash(a.ref))),
  stashDrop: (repo, a) => writeGit(repo, stashCommand('drop', ...optionalEntry(a.ref))),
  stashBranch: (repo, a) => {
    const target = assertRefName(a.name, 'branch name')
    return writeGit(repo, stashCommand('branch', target, assertStash(a.ref)))
  },
}

// Writes on the working tree and index: stage, unstage, discard, commit, and continuing or
// aborting an operation in progress.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ChangesAction } from '#src/modules/changes/changes.types.ts'
import { OPERATIONS, assertPaths } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'
import { push } from '../../branches/worker/branches.actions.ts'

/** Restores tracked files from HEAD (or the index for files HEAD lacks) and deletes untracked ones. */
const discard = async (repo: string, pathsIn: unknown, untrackedIn: unknown): Promise<string> => {
  const tracked = assertPaths(pathsIn ?? [])
  const untracked = assertPaths(untrackedIn ?? [])
  if (tracked.length) {
    const listed = await runGit(
      repo,
      ['ls-tree', '-z', '--name-only', '--full-tree', 'HEAD', '--', ...tracked],
      { okExitCodes: [0, 128] },
    )
    const inHead = new Set(listed.split('\0').filter(Boolean))
    const fromHead = tracked.filter((p) => inHead.has(p))
    const fromIndex = tracked.filter((p) => !inHead.has(p))
    if (fromHead.length) await runGit(repo, ['checkout', 'HEAD', '--', ...fromHead])
    if (fromIndex.length) await runGit(repo, ['checkout', '--', ...fromIndex])
  }
  if (untracked.length) await runGit(repo, ['clean', '-f', '-q', '--', ...untracked])
  return ''
}

const commit = async (
  repo: string,
  a: Extract<ChangesAction, { op: 'commit' }>,
): Promise<string> => {
  const message = String(a.message ?? '').trim()
  if (!message && !a.amend) throw new GitError('Enter a commit message')
  const args = [
    'commit',
    ...(a.all ? ['-a'] : []),
    ...(a.amend ? ['--amend'] : []),
    ...(message ? ['-F', '-'] : ['--no-edit']),
  ]
  const out = await runGit(repo, args, message ? { input: message } : {})
  if (!a.push) return out
  try {
    await push(repo)
  } catch (err) {
    // The commit exists; "commit failed" would invite a duplicate commit.
    throw new GitError(`Committed, but the push failed: ${(err as Error)?.message ?? err}`, {
      code: 'push_failed',
    })
  }
  return out
}

const assertOperation = (what: unknown, allowed: readonly string[], verb: string): string => {
  if (typeof what !== 'string' || !allowed.includes(what)) throw new GitError(`Nothing to ${verb}`)
  return what
}

const continueOrSkip = (
  repo: string,
  a: Extract<ChangesAction, { op: 'continue' | 'skip' }>,
): Promise<string> => {
  const what = assertOperation(a.what, ['rebase', 'am', 'cherry-pick', 'revert'], a.op)
  // core.editor=true accepts git's prepared message instead of opening an editor.
  return runGit(repo, ['-c', 'core.editor=true', what, `--${a.op}`])
}

export const changesActions: ActionHandlers<ChangesAction> = {
  stage: (repo, a) => runGit(repo, ['add', '--', ...assertPaths(a.paths)]),
  stageAll: (repo) => runGit(repo, ['add', '--all']),
  unstage: (repo, a) =>
    runGit(repo, ['reset', '-q', 'HEAD', '--', ...assertPaths(a.paths)], { okExitCodes: [0, 1] }),
  unstageAll: (repo) => runGit(repo, ['reset', '-q'], { okExitCodes: [0, 1] }),
  discard: (repo, a) => discard(repo, a.paths, a.untracked),
  commit: (repo, a) => commit(repo, a),
  commitMerge: (repo) => runGit(repo, ['commit', '--no-edit']),
  abort: (repo, a) => runGit(repo, [assertOperation(a.what, OPERATIONS, 'abort'), '--abort']),
  continue: (repo, a) => continueOrSkip(repo, a),
  skip: (repo, a) => continueOrSkip(repo, a),
}

// Writes on the index and working tree: stage, unstage, discard, commit, and resuming or aborting
// an operation that stopped half way.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ChangesAction } from '#src/modules/changes/changes.types.ts'
import { OPERATIONS, assertPaths } from '../../../core/worker/git-guards.ts'
import { GitError, runGit, WITH_HOOKS } from '../../../core/worker/git-runner.ts'
import { push } from '../../branches/worker/branches.push.ts'
import { cleanMessage, commitArgv } from './commit.args.ts'

// Operations that can be resumed with --continue or --skip (a merge is finished by committing).
const RESUMABLE = ['rebase', 'am', 'cherry-pick', 'revert']

/** "-- path..." for a validated list of paths, so no path can be read as an option. */
const pathspec = (paths: unknown): string[] => ['--', ...assertPaths(paths)]

/** `git reset --quiet`; exit 1 means some paths still differ, which is fine here. */
const resetQuietly = (repo: string, rest: string[]): Promise<string> =>
  runGit(repo, ['reset', '--quiet', ...rest], { okExitCodes: [0, 1] })

/** Puts tracked files back: from HEAD when it has them, otherwise from the index. */
const restoreTracked = async (repo: string, paths: string[]): Promise<void> => {
  // Exit 128 happens in a repository without any commit; then nothing is in HEAD.
  const listing = await runGit(
    repo,
    ['ls-tree', '--full-tree', '--name-only', '-z', 'HEAD', ...pathspec(paths)],
    { okExitCodes: [0, 128] },
  )
  const known = new Set(listing.split('\0').filter(Boolean))
  const fromHead = paths.filter((p) => known.has(p))
  const fromIndex = paths.filter((p) => !known.has(p))
  if (fromHead.length > 0) await runGit(repo, ['checkout', 'HEAD', ...pathspec(fromHead)])
  if (fromIndex.length > 0) await runGit(repo, ['checkout', ...pathspec(fromIndex)])
}

const discard = async (repo: string, trackedIn: unknown, untrackedIn: unknown): Promise<string> => {
  const tracked = assertPaths(trackedIn ?? [])
  const untracked = assertPaths(untrackedIn ?? [])
  if (tracked.length > 0) await restoreTracked(repo, tracked)
  if (untracked.length > 0)
    await runGit(repo, ['clean', '--force', '--quiet', ...pathspec(untracked)])
  return ''
}

/** Pushes after a commit; a push failure is reported as such because the commit already exists. */
const pushAfterCommit = async (repo: string): Promise<void> => {
  try {
    await push(repo)
  } catch (err) {
    // Saying "commit failed" here would make the user commit the same change again.
    const reason = (err as Error)?.message ?? err
    throw new GitError(`Committed, but the push failed: ${reason}`, { code: 'push_failed' })
  }
}

const commit = async (
  repo: string,
  req: Extract<ChangesAction, { op: 'commit' }>,
): Promise<string> => {
  const text = cleanMessage(req.message)
  if (text === '' && !req.amend) throw new GitError('Enter a commit message')
  const output = await runGit(repo, commitArgv(req, text !== ''), {
    ...WITH_HOOKS,
    ...(text ? { input: text } : {}),
  })
  if (req.push) await pushAfterCommit(repo)
  return output
}

const checkOperation = (what: unknown, allowed: readonly string[], verb: string): string => {
  if (typeof what === 'string' && allowed.includes(what)) return what
  throw new GitError(`Nothing to ${verb}`)
}

const resume = (
  repo: string,
  req: Extract<ChangesAction, { op: 'continue' | 'skip' }>,
): Promise<string> => {
  const what = checkOperation(req.what, RESUMABLE, req.op)
  // Git would open an editor for the commit message; "true" as the editor keeps the prepared one.
  const step = [what, `--${req.op}`]
  return runGit(repo, ['-c', 'core.editor=true', ...step], WITH_HOOKS)
}

const abortOperation = (repo: string, what: unknown): Promise<string> =>
  runGit(repo, [checkOperation(what, OPERATIONS, 'abort'), '--abort'])

export const changesActions: ActionHandlers<ChangesAction> = {
  stage: (repo, req) => runGit(repo, ['add', ...pathspec(req.paths)]),
  stageAll: (repo) => runGit(repo, ['add', '-A']),
  unstage: (repo, req) => resetQuietly(repo, ['HEAD', ...pathspec(req.paths)]),
  unstageAll: (repo) => resetQuietly(repo, []),
  discard: (repo, req) => discard(repo, req.paths, req.untracked),
  commit,
  commitMerge: (repo) => runGit(repo, ['commit', '--no-edit'], WITH_HOOKS),
  abort: (repo, req) => abortOperation(repo, req.what),
  continue: resume,
  skip: resume,
}

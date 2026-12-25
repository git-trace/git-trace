// Writes on the index and working tree: stage, unstage, discard, commit, and resuming or aborting
// an operation that stopped half way.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ChangesAction } from '#src/modules/changes/changes.types.ts'
import { OPERATIONS, assertPaths } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'
import { cleanMessage, commitArgv } from './commit.args.ts'

// Operations that can be resumed with --continue or --skip (a merge is finished by committing).
const RESUMABLE = ['rebase', 'am', 'cherry-pick', 'revert']

/** "-- path..." for a validated list of paths, so no path can be read as an option. */
const pathspec = (paths: unknown): string[] => ['--', ...assertPaths(paths)]

/** `git reset --quiet`; exit 1 means some paths still differ, which is fine here. */
const resetQuietly = (repo: string, rest: string[]): Promise<string> =>
  writeGit(repo, ['reset', '--quiet', ...rest], { okExitCodes: [0, 1] })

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
  if (fromHead.length > 0) await writeGit(repo, ['checkout', 'HEAD', ...pathspec(fromHead)])
  if (fromIndex.length > 0) await writeGit(repo, ['checkout', ...pathspec(fromIndex)])
}

const discard = async (repo: string, trackedIn: unknown, untrackedIn: unknown): Promise<string> => {
  const tracked = assertPaths(trackedIn ?? [])
  const untracked = assertPaths(untrackedIn ?? [])
  if (tracked.length > 0) await restoreTracked(repo, tracked)
  if (untracked.length > 0)
    await writeGit(repo, ['clean', '--force', '--quiet', ...pathspec(untracked)])
  return ''
}

const commit = async (
  repo: string,
  req: Extract<ChangesAction, { op: 'commit' }>,
): Promise<string> => {
  const text = cleanMessage(req.message)
  if (text === '' && !req.amend) throw new GitError('Enter a commit message')
  return writeGit(repo, commitArgv(req, text !== ''), text ? { input: text } : {})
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
  return writeGit(repo, ['-c', 'core.editor=true', ...step])
}

const abortOperation = (repo: string, what: unknown): Promise<string> =>
  writeGit(repo, [checkOperation(what, OPERATIONS, 'abort'), '--abort'])

export const changesActions: ActionHandlers<ChangesAction> = {
  stage: (repo, req) => writeGit(repo, ['add', ...pathspec(req.paths)]),
  stageAll: (repo) => writeGit(repo, ['add', '-A']),
  unstage: (repo, req) => resetQuietly(repo, ['HEAD', ...pathspec(req.paths)]),
  unstageAll: (repo) => resetQuietly(repo, []),
  discard: (repo, req) => discard(repo, req.paths, req.untracked),
  commit,
  commitMerge: (repo) => writeGit(repo, ['commit', '--no-edit']),
  abort: (repo, req) => abortOperation(repo, req.what),
  continue: resume,
  skip: resume,
}

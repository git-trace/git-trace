// Human labels for the two sides of a conflict ("Yours" and "Theirs") in each kind of stopped operation.
import type { Operation } from '#src/core/shared/git.types.ts'
import { gitText } from './git-text.ts'

/** Branch-like name of a revision, falling back to its short hash. */
const nameOfRev = async (repo: string, rev: string): Promise<string> => {
  const named = await gitText(repo, ['name-rev', '--name-only', '--exclude=refs/tags/*', rev], {
    okExitCodes: [0, 128],
  }).catch(() => '')
  if (named && named !== 'undefined' && !/[~^]/.test(named)) return named.replace(/^remotes\//, '')
  return gitText(repo, ['rev-parse', '--short', rev]).catch(() => rev)
}

/** "<hash> <subject>" of one commit. */
const subjectOf = (repo: string, rev: string): Promise<string> =>
  gitText(repo, ['log', '-1', '--format=%h %s', rev, '--'])

const checkedOutName = async (repo: string): Promise<string> => {
  const branch = await gitText(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], {
    okExitCodes: [0, 1],
  })
  return branch || gitText(repo, ['rev-parse', '--short', 'HEAD'])
}

export const DEFAULT_LABELS: [string, string] = ['Your files', 'Incoming changes']

/**
 * [yours, theirs]. While a rebase replays commits git's "ours" is the upstream being built on and
 * "theirs" is the commit being replayed, which the labels spell out.
 */
export const sideLabels = async (repo: string, op: Operation | null): Promise<[string, string]> => {
  switch (op) {
    case 'merge':
      return [await checkedOutName(repo), await nameOfRev(repo, 'MERGE_HEAD')]
    case 'rebase':
      return [
        `Upstream: ${await nameOfRev(repo, 'HEAD')}`,
        `Your commit: ${await subjectOf(repo, 'REBASE_HEAD')}`,
      ]
    case 'am':
      return [await checkedOutName(repo), 'Patch being applied']
    case 'cherry-pick':
      return [
        await checkedOutName(repo),
        `Cherry-pick: ${await subjectOf(repo, 'CHERRY_PICK_HEAD')}`,
      ]
    case 'revert':
      return [await checkedOutName(repo), `Revert of ${await subjectOf(repo, 'REVERT_HEAD')}`]
    default:
      // A stash pop, a squash merge or a plain patch: git leaves no trace saying which.
      return DEFAULT_LABELS
  }
}

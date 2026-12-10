// What an interactive rebase from a chosen commit replays: that commit and every later one up to HEAD,
// oldest first. Merges are refused, because a plain interactive rebase would flatten them.
import type { RebaseCommit } from '#src/modules/rebase/rebase.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { FS, RS } from '../../../core/worker/git-format.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'

// The dialog lists every commit, and the todo carries each of them.
const MAX_COMMITS = 300
const FORMAT = ['%H', '%P', '%an', '%at', '%B'].join(FS) + RS

type ParsedCommit = RebaseCommit & { parents: string[] }

const parseCommits = (out: string): ParsedCommit[] =>
  out
    .split(RS)
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record !== '')
    .map((record) => {
      const [hash, parents, author, seconds, body = ''] = record.split(FS)
      const message = body.trim()
      return {
        hash,
        parents: parents ? parents.split(' ') : [],
        author,
        time: Number(seconds) * 1000,
        subject: message.split('\n')[0],
        message,
      }
    })

/** The full hash of a commit and its first parent, null for a root commit. */
const commitAndParent = async (
  repo: string,
  rev: string,
): Promise<{ hash: string; parent: string | null }> => {
  const line = await runGit(repo, ['rev-list', '--parents', '--max-count=1', rev, '--'])
  const [hash, parent] = line.trim().split(' ')
  return { hash, parent: parent ?? null }
}

/**
 * The rebase that starts at `from`: its base (null when `from` is a root commit, which needs
 * --root) and the commits it replays, oldest first.
 */
export const replayRange = async (
  repo: string,
  from: string,
): Promise<{ base: string | null; commits: RebaseCommit[] }> => {
  const start = await commitAndParent(repo, `${assertRev(from)}^{commit}`)
  const base = start.parent
  const range = base ? `${base}..HEAD` : 'HEAD'
  const out = await runGit(repo, [
    'log',
    '--reverse',
    `--max-count=${MAX_COMMITS + 1}`,
    `--format=${FORMAT}`,
    range,
    '--',
  ])
  const found = parseCommits(out)
  if (found.length > MAX_COMMITS)
    throw new GitError(
      `More than ${MAX_COMMITS} commits from here to HEAD: start from a later one.`,
    )
  // Without merges the range is one line of commits, and the chosen one is its oldest.
  if (!found.some((c) => c.hash === start.hash))
    throw new GitError('This commit is not on the current branch.')
  if (found.some((c) => c.parents.length > 1))
    throw new GitError('A merge lies between this commit and HEAD; rebasing would flatten it.')
  return { base, commits: found.map(({ parents: _parents, ...commit }) => commit) }
}

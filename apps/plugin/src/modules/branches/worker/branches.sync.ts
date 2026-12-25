// Helpers for the actions that talk to a remote: which remote to use, what a branch tracks, and what a
// pull runs. Pushing is in branches.push.ts.
import type { PullMode } from '#src/core/worker/action.types.ts'
import { assertRefName } from '../../../core/worker/git-guards.ts'
import { GitError, gitConfig } from '../../../core/worker/git-runner.ts'
import { remoteNames } from './branches.read.ts'

const NO_REMOTES = 'This repository has no remotes'
const PULL_NEEDS_REMOTE = 'A branch to pull from needs its remote'

/** Options for commands that reach over the network and may be slow. */
export const NETWORK = { timeoutMs: 180_000 }

const PULL_FLAGS: Record<PullMode, string[]> = {
  rebase: ['--rebase', '--autostash'],
  'ff-only': ['--ff-only'],
  merge: ['--no-rebase'],
}

export const pullArgs = (mode: PullMode): string[] => [
  'pull',
  ...(PULL_FLAGS[mode] ?? PULL_FLAGS.merge),
]

/** "origin" when it exists, otherwise the first remote; a repository without remotes cannot push. */
export const defaultRemote = async (repo: string): Promise<string> => {
  const configured = await remoteNames(repo)
  const [first] = configured
  if (first === undefined) throw new GitError(NO_REMOTES)
  return configured.includes('origin') ? 'origin' : first
}

/**
 * The remote and merge ref a branch tracks, read from config. Splitting "remote/branch" would
 * go wrong for a remote whose own name contains a slash.
 */
export const trackedUpstream = async (
  repo: string,
  branch: string,
): Promise<{ remote: string; merge: string } | null> => {
  const [remote, merge] = await Promise.all([
    gitConfig(repo, `branch.${branch}.remote`),
    gitConfig(repo, `branch.${branch}.merge`),
  ])
  // A remote of "." means the branch tracks another local branch, which push cannot target.
  if (!remote || remote === '.' || !merge) return null
  return { remote, merge }
}

/** A remote the panel named, accepted only when the repository has it configured. */
export const assertRemote = async (repo: string, name: unknown): Promise<string> => {
  const known = await remoteNames(repo)
  if (typeof name === 'string' && known.includes(name)) return name
  throw new GitError(`Unknown remote: ${String(name)}`)
}

/**
 * What follows the pull flags: "<remote> refs/heads/<branch>", or nothing to pull from the upstream.
 * The full ref keeps a tag of the same name (which git would prefer) and a leading "+" out of it.
 */
export const pullSource = async (
  repo: string,
  a: { remote?: string; branch?: string },
): Promise<string[]> => {
  if (a.remote === undefined && a.branch === undefined) return []
  if (a.remote === undefined) throw new GitError(PULL_NEEDS_REMOTE)
  const remote = await assertRemote(repo, a.remote)
  return [remote, `refs/heads/${assertRefName(a.branch, 'branch')}`]
}

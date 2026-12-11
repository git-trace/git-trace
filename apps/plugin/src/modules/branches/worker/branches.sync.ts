// Helpers for the actions that talk to a remote: which remote to use, what a branch tracks, and push.
import type { PullMode } from '#src/core/worker/action.types.ts'
import { assertRefName } from '../../../core/worker/git-guards.ts'
import { GitError, gitConfig, runGit } from '../../../core/worker/git-runner.ts'
import { status } from '../../changes/worker/status.read.ts'
import { remoteNames } from './branches.read.ts'

const NO_REMOTES = 'This repository has no remotes'
const DETACHED_PUSH = 'HEAD is detached; check out a branch to push'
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

/**
 * Destination arguments when pushing to a remote the person picked. The full refspec keeps a tag of
 * the same name out of it; a branch without an upstream gets this remote as its upstream.
 */
const pushToRemote = async (
  repo: string,
  remoteInput: string,
  branchInput: string | null | undefined,
): Promise<string[]> => {
  if (!branchInput) throw new GitError(DETACHED_PUSH)
  const branch = assertRefName(branchInput, 'branch')
  const remote = await assertRemote(repo, remoteInput)
  const setUpstream = (await trackedUpstream(repo, branch)) ? [] : ['-u']
  return [...setUpstream, remote, `refs/heads/${branch}:refs/heads/${branch}`]
}

/** Destination arguments when pushing a branch that is not the checked-out one. */
const pushOtherBranch = async (repo: string, branchInput: string): Promise<string[]> => {
  const branch = assertRefName(branchInput, 'branch')
  const tracked = await trackedUpstream(repo, branch)
  if (tracked) return [tracked.remote, `refs/heads/${branch}:${tracked.merge}`]
  return ['-u', await defaultRemote(repo), branch]
}

/**
 * Pushes `branch` (default: the checked-out branch), creating its upstream when it has none. With
 * `remote`, pushes there instead of to the upstream.
 */
export const push = async (
  repo: string,
  branch?: string,
  force?: boolean,
  remote?: string,
): Promise<string> => {
  const current = await status(repo)
  const args = force ? ['push', '--force-with-lease'] : ['push']

  if (remote !== undefined) {
    args.push(...(await pushToRemote(repo, remote, branch ?? current.branch)))
  } else if (branch && branch !== current.branch) {
    args.push(...(await pushOtherBranch(repo, branch)))
  } else if (!current.upstream) {
    if (!current.branch) throw new GitError(DETACHED_PUSH)
    const remote = await defaultRemote(repo)
    args.push('-u', remote, 'HEAD')
  }
  return runGit(repo, args, NETWORK)
}

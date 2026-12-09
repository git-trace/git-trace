// Writes on branches, tags and remotes: fetch, pull, push, checkout, create, rename, delete, merge,
// rebase. Arguments are validated here; nothing the panel sends is passed to git as an option.
import type { ActionHandlers, PullMode } from '#src/core/worker/action.types.ts'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { assertRefName, assertRev } from '../../../core/worker/git-guards.ts'
import { GitError, gitConfig, runGit } from '../../../core/worker/git-runner.ts'
import { status } from '../../changes/worker/status.read.ts'
import { splitRemoteName } from './branches.parse.ts'
import { remoteNames } from './branches.read.ts'

const NETWORK = { timeoutMs: 180_000 }

const pullArgs = (mode: PullMode): string[] =>
  mode === 'rebase'
    ? ['pull', '--rebase', '--autostash']
    : mode === 'ff-only'
      ? ['pull', '--ff-only']
      : ['pull', '--no-rebase']

const defaultRemote = async (repo: string): Promise<string> => {
  const remotes = await remoteNames(repo)
  if (!remotes.length) throw new GitError('This repository has no remotes')
  return remotes.includes('origin') ? 'origin' : remotes[0]
}

/** The upstream a branch tracks, read from config (splitting "remote/x" breaks on "team/a/x"). */
const upstreamOf = async (
  repo: string,
  name: string,
): Promise<{ remote: string; merge: string } | null> => {
  const [remote, merge] = await Promise.all([
    gitConfig(repo, `branch.${name}.remote`),
    gitConfig(repo, `branch.${name}.merge`),
  ])
  return remote && remote !== '.' && merge ? { remote, merge } : null
}

export const push = async (repo: string, branch?: string, force?: boolean): Promise<string> => {
  const st = await status(repo)
  const args = ['push', ...(force ? ['--force-with-lease'] : [])]
  if (branch && branch !== st.branch) {
    // A branch that is not checked out: to its upstream, else the same name on the default remote.
    const name = assertRefName(branch, 'branch')
    const up = await upstreamOf(repo, name)
    if (up) args.push(up.remote, `refs/heads/${name}:${up.merge}`)
    else args.push('-u', await defaultRemote(repo), name)
  } else if (!st.upstream) {
    if (!st.branch) throw new GitError('HEAD is detached; check out a branch to push')
    args.push('-u', await defaultRemote(repo), 'HEAD')
  }
  return runGit(repo, args, NETWORK)
}

const checkout = async (
  repo: string,
  ref: string,
  remote?: boolean,
  detach?: boolean,
): Promise<string> => {
  const target = assertRev(ref)
  if (remote) {
    // A remote branch: check out the local one of the same name, creating a tracking branch.
    const { branch: local } = splitRemoteName(target, await remoteNames(repo))
    const has = await runGit(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${local}`], {
      okExitCodes: [0, 1],
    })
    if (has.trim()) return runGit(repo, ['checkout', local, '--'])
    return runGit(repo, ['checkout', '-b', local, '--track', target, '--'])
  }
  // The trailing "--" reads the name as a ref only: a "docs" ref must never restore a docs/ folder.
  return runGit(repo, ['checkout', ...(detach ? ['--detach'] : []), target, '--'])
}

export const branchActions: ActionHandlers<BranchAction> = {
  fetch: (repo) => runGit(repo, ['fetch', '--all', '--prune', '--tags'], NETWORK),
  pull: async (repo, _a, ctx) => runGit(repo, pullArgs(await ctx.pullMode()), NETWORK),
  push: (repo, a) => push(repo, a.branch, a.force),
  updateBranch: async (repo, a) => {
    // Fast-forward a branch that is not checked out from its upstream.
    const name = assertRefName(a.branch, 'branch')
    const up = await upstreamOf(repo, name)
    if (!up) throw new GitError(`${name} has no upstream branch`)
    return runGit(repo, ['fetch', up.remote, `${up.merge}:refs/heads/${name}`], NETWORK)
  },
  checkout: (repo, a) => checkout(repo, a.ref, a.remote, a.detach),
  createBranch: (repo, a) => {
    const name = assertRefName(a.name, 'branch name')
    const start = a.start ? assertRev(a.start) : 'HEAD'
    return a.checkout
      ? runGit(repo, ['checkout', '-b', name, start, '--'])
      : runGit(repo, ['branch', name, start])
  },
  renameBranch: (repo, a) =>
    runGit(repo, [
      'branch',
      '-m',
      assertRefName(a.from, 'branch'),
      assertRefName(a.to, 'new name'),
    ]),
  deleteBranch: async (repo, a) => {
    const name = assertRefName(a.name, 'branch')
    if (!a.remote) return runGit(repo, ['branch', a.force ? '-D' : '-d', name])
    const { remote, branch } = splitRemoteName(name, await remoteNames(repo))
    return runGit(repo, ['push', remote, '--delete', branch], NETWORK)
  },
  merge: (repo, a) => runGit(repo, ['merge', '--no-edit', assertRev(a.ref)]),
  rebase: (repo, a) => runGit(repo, ['rebase', assertRev(a.ref)]),
  createTag: (repo, a) => {
    const args = [
      'tag',
      ...(a.message ? ['-a', '-F', '-'] : []),
      assertRefName(a.name, 'tag name'),
      assertRev(a.hash),
    ]
    return runGit(repo, args, a.message ? { input: String(a.message) } : {})
  },
  deleteTag: (repo, a) => runGit(repo, ['tag', '-d', assertRefName(a.name, 'tag')]),
}

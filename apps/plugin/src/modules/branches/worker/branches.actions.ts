// Writes on branches, tags and remotes. Every value is checked by the guards before it becomes a
// git argument, so nothing the panel sends can be read by git as an option.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { fetchInTurn, pullBesideFetch } from '../../../core/worker/git-fetch.ts'
import { assertRefName, assertRev } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'
import { splitRemoteName } from './branches.parse.ts'
import { remoteNames } from './branches.read.ts'
import { assertNotPushing, push } from './branches.push.ts'
import { pullArgs, pullSource, trackedUpstream } from './branches.sync.ts'

/** Runs a write with the arguments given as plain parameters. */
const git = (repo: string, ...args: string[]): Promise<string> => writeGit(repo, args)

/** True when a local branch called `name` exists. */
const hasLocalBranch = async (repo: string, name: string): Promise<boolean> => {
  const fullRef = `refs/heads/${name}`
  const found = await runGit(repo, ['rev-parse', '--quiet', '--verify', fullRef], {
    okExitCodes: [0, 1],
  })
  return found.trim() !== ''
}

/** Checks out a remote branch through the local branch of the same name, created to track it. */
const checkoutRemoteBranch = async (repo: string, remoteRef: string): Promise<string> => {
  const { branch } = splitRemoteName(remoteRef, await remoteNames(repo))
  if (await hasLocalBranch(repo, branch)) return git(repo, 'checkout', branch, '--')
  return git(repo, 'checkout', '-b', branch, '--track', remoteRef, '--')
}

const checkout = (repo: string, a: { ref: string; remote?: boolean; detach?: boolean }) => {
  const target = assertRev(a.ref)
  if (a.remote) return checkoutRemoteBranch(repo, target)
  // The closing "--" makes git read the name as a ref only, so a ref called "docs" can never
  // be mistaken for the docs/ folder and restore its files.
  const detach = a.detach ? ['--detach'] : []
  return git(repo, 'checkout', ...detach, target, '--')
}

/** Fast-forwards a branch that is not checked out, straight from the ref it tracks. */
const updateBranch = async (repo: string, branchInput: string): Promise<string> => {
  const branch = assertRefName(branchInput, 'branch')
  const tracked = await trackedUpstream(repo, branch)
  if (!tracked) throw new GitError(`${branch} has no upstream branch`)
  return git(repo, 'fetch', tracked.remote, `${tracked.merge}:refs/heads/${branch}`)
}

/** True when `start` is the branch called `name` on one of the remotes. */
const isRemoteTwin = async (repo: string, start: string, name: string): Promise<boolean> => {
  const short = start.replace(/^refs\/remotes\//, '')
  return (await remoteNames(repo)).some((remote) => short === `${remote}/${name}`)
}

/**
 * Git makes a branch started from origin/main track origin/main, and a push would then land there.
 * Only a branch named after the remote branch it starts from keeps that upstream.
 */
const createBranch = async (
  repo: string,
  a: { name: string; start?: string; checkout?: boolean },
): Promise<string> => {
  const created = assertRefName(a.name, 'branch name')
  const base = a.start ? assertRev(a.start) : 'HEAD'
  const track = (await isRemoteTwin(repo, base, created)) ? [] : ['--no-track']
  return a.checkout
    ? git(repo, 'checkout', ...track, '-b', created, base, '--')
    : git(repo, 'branch', ...track, created, base)
}

const deleteBranch = async (
  repo: string,
  a: { name: string; remote?: boolean; force?: boolean },
): Promise<string> => {
  const target = assertRefName(a.name, 'branch')
  if (!a.remote) {
    assertNotPushing(repo, target)
    return git(repo, 'branch', a.force ? '-D' : '-d', target)
  }
  const parts = splitRemoteName(target, await remoteNames(repo))
  return git(repo, 'push', parts.remote, '--delete', parts.branch)
}

const createTag = (repo: string, a: { name: string; hash: string; message?: string }) => {
  const tagName = assertRefName(a.name, 'tag name')
  const commit = assertRev(a.hash)
  if (!a.message) return git(repo, 'tag', tagName, commit)
  // An annotated tag reads its message from stdin, which keeps it out of the argument list.
  return writeGit(repo, ['tag', '-a', '-F', '-', tagName, commit], { input: String(a.message) })
}

export const branchActions: ActionHandlers<BranchAction> = {
  fetch: async (repo) => (await fetchInTurn(repo, ['--prune', '--tags'])) ?? '',
  pull: async (repo, a, ctx) => {
    const mode = a.rebase ? 'rebase' : await ctx.pullMode()
    const source = await pullSource(repo, a)
    return pullBesideFetch(repo, [...pullArgs(mode), ...source])
  },
  push: (repo, a) => push(repo, a),
  updateBranch: (repo, a) => updateBranch(repo, a.branch),
  checkout: (repo, a) => checkout(repo, a),
  createBranch: (repo, a) => createBranch(repo, a),
  renameBranch: (repo, a) => {
    const from = assertRefName(a.from, 'branch')
    assertNotPushing(repo, from)
    return git(repo, 'branch', '-m', from, assertRefName(a.to, 'new name'))
  },
  deleteBranch: (repo, a) => deleteBranch(repo, a),
  merge: (repo, a) => git(repo, 'merge', '--no-edit', assertRev(a.ref)),
  rebase: (repo, a) => git(repo, 'rebase', assertRev(a.ref)),
  createTag: (repo, a) => createTag(repo, a),
  deleteTag: (repo, a) => git(repo, 'tag', '-d', assertRefName(a.name, 'tag')),
}

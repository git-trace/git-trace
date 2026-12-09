// Every write the panel can ask for, by `op`. Arguments are validated here; nothing the panel
// sends is passed to git as an option.
import type { GitAction } from '#src/shared/git.types.ts'
import { resolveSide, writeResolved } from './conflicts.ts'
import { OPERATIONS, assertPaths, assertRefName, assertRev, assertStash } from './git-guards.ts'
import { splitRemoteName } from './git-parse.ts'
import { remoteNames, status } from './git-read.ts'
import { GitError, gitConfig, runGit } from './git-runner.ts'

const NETWORK = { timeoutMs: 180_000 }

export type PullMode = 'merge' | 'rebase' | 'ff-only'
export type ActionContext = { pullMode: () => Promise<PullMode> }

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

const push = async (repo: string, branch?: string, force?: boolean): Promise<string> => {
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

const commit = async (repo: string, a: Extract<GitAction, { op: 'commit' }>): Promise<string> => {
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

export const runAction = async (
  repo: string,
  a: GitAction,
  ctx: ActionContext,
): Promise<string> => {
  switch (a.op) {
    case 'fetch':
      return runGit(repo, ['fetch', '--all', '--prune', '--tags'], NETWORK)
    case 'pull':
      return runGit(repo, pullArgs(await ctx.pullMode()), NETWORK)
    case 'push':
      return push(repo, a.branch, a.force)
    case 'updateBranch': {
      // Fast-forward a branch that is not checked out from its upstream.
      const name = assertRefName(a.branch, 'branch')
      const up = await upstreamOf(repo, name)
      if (!up) throw new GitError(`${name} has no upstream branch`)
      return runGit(repo, ['fetch', up.remote, `${up.merge}:refs/heads/${name}`], NETWORK)
    }
    case 'checkout':
      return checkout(repo, a.ref, a.remote, a.detach)
    case 'createBranch': {
      const name = assertRefName(a.name, 'branch name')
      const start = a.start ? assertRev(a.start) : 'HEAD'
      return a.checkout
        ? runGit(repo, ['checkout', '-b', name, start, '--'])
        : runGit(repo, ['branch', name, start])
    }
    case 'renameBranch':
      return runGit(repo, [
        'branch',
        '-m',
        assertRefName(a.from, 'branch'),
        assertRefName(a.to, 'new name'),
      ])
    case 'deleteBranch': {
      const name = assertRefName(a.name, 'branch')
      if (!a.remote) return runGit(repo, ['branch', a.force ? '-D' : '-d', name])
      const { remote, branch } = splitRemoteName(name, await remoteNames(repo))
      return runGit(repo, ['push', remote, '--delete', branch], NETWORK)
    }
    case 'merge':
      return runGit(repo, ['merge', '--no-edit', assertRev(a.ref)])
    case 'rebase':
      return runGit(repo, ['rebase', assertRev(a.ref)])
    case 'abort':
      return runGit(repo, [assertOperation(a.what, OPERATIONS, 'abort'), '--abort'])
    case 'continue':
    case 'skip': {
      const what = assertOperation(a.what, ['rebase', 'am', 'cherry-pick', 'revert'], a.op)
      // core.editor=true accepts git's prepared message instead of opening an editor.
      return runGit(repo, ['-c', 'core.editor=true', what, `--${a.op}`])
    }
    case 'cherryPick':
      return runGit(repo, ['cherry-pick', assertRev(a.hash)])
    case 'revert':
      return runGit(repo, ['revert', '--no-edit', assertRev(a.hash)])
    case 'reset':
      if (!['soft', 'mixed', 'hard', 'keep'].includes(a.mode))
        throw new GitError('Invalid reset mode')
      return runGit(repo, ['reset', `--${a.mode}`, assertRev(a.hash)])
    case 'createTag': {
      const args = [
        'tag',
        ...(a.message ? ['-a', '-F', '-'] : []),
        assertRefName(a.name, 'tag name'),
        assertRev(a.hash),
      ]
      return runGit(repo, args, a.message ? { input: String(a.message) } : {})
    }
    case 'deleteTag':
      return runGit(repo, ['tag', '-d', assertRefName(a.name, 'tag')])
    case 'stage':
      return runGit(repo, ['add', '--', ...assertPaths(a.paths)])
    case 'stageAll':
      return runGit(repo, ['add', '--all'])
    case 'unstage':
      return runGit(repo, ['reset', '-q', 'HEAD', '--', ...assertPaths(a.paths)], {
        okExitCodes: [0, 1],
      })
    case 'unstageAll':
      return runGit(repo, ['reset', '-q'], { okExitCodes: [0, 1] })
    case 'discard':
      return discard(repo, a.paths, a.untracked)
    case 'commit':
      return commit(repo, a)
    case 'stash':
      // No paths here, and stash cleans what it saved with pathspec magic.
      return runGit(
        repo,
        ['stash', 'push', '--include-untracked', ...(a.message ? ['-m', String(a.message)] : [])],
        { literalPathspecs: false },
      )
    case 'stashPop':
      return runGit(repo, ['stash', 'pop', ...(a.ref ? [assertStash(a.ref)] : [])])
    case 'stashApply':
      return runGit(repo, ['stash', 'apply', assertStash(a.ref)])
    case 'stashDrop':
      return runGit(repo, ['stash', 'drop', ...(a.ref ? [assertStash(a.ref)] : [])])
    case 'stashBranch':
      return runGit(repo, [
        'stash',
        'branch',
        assertRefName(a.name, 'branch name'),
        assertStash(a.ref),
      ])
    case 'resolveSide':
      return resolveSide(repo, a.paths, a.side)
    case 'writeResolved':
      return writeResolved(repo, String(a.path ?? ''), a.content)
    case 'commitMerge':
      return runGit(repo, ['commit', '--no-edit'])
    default:
      throw new GitError(`Unknown action: ${(a as { op?: string }).op}`)
  }
}

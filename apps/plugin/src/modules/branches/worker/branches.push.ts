// Pushing: which branch of which remote a push lands on. A branch that tracks a remote branch of
// another name is never pushed there by accident: the person picks, or their git config decides.
import type { PushTarget, PushTargets } from '#src/modules/branches/branches.types.ts'
import { assertRefName } from '../../../core/worker/git-guards.ts'
import { GitError, gitConfig, runGit } from '../../../core/worker/git-runner.ts'
import { status } from '../../changes/worker/status.read.ts'
import { FORCE_SAME_NAME, explainOldGit, forceToUpstream } from './branches.force.ts'
import { NETWORK, assertRemote, defaultRemote, trackedUpstream } from './branches.sync.ts'

const DETACHED_PUSH = 'HEAD is detached; check out a branch to push'
const HEADS = 'refs/heads/'

export type PushRequest = { branch?: string; force?: boolean; remote?: string; to?: PushTarget }

/** A branch and the remote branch of another name it tracks, with what git's config says of a push. */
type Mismatch = PushTargets & {
  ownRemote: string
  tracked: { remote: string; merge: string }
  /** Where the config sends the push; null when it leaves the question open. */
  decided: PushTarget | null
}

const checkedOut = async (repo: string): Promise<string> =>
  (
    await runGit(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { okExitCodes: [0, 1] })
  ).trim()

const refExists = async (repo: string, ref: string): Promise<boolean> => {
  const found = await runGit(repo, ['rev-parse', '--quiet', '--verify', ref], {
    okExitCodes: [0, 1],
  })
  return found.trim() !== ''
}

/** The config's own answer: a push remote or push.default=current mean "own", =upstream the upstream. */
const decide = (policy: string, pushRemote: string): PushTarget | null => {
  if (pushRemote || policy === 'current') return 'own'
  return policy === 'upstream' || policy === 'tracking' ? 'upstream' : null
}

/** Null for a branch without an upstream or with one of its own name: there is nothing to choose. */
const mismatchOf = async (repo: string, branch: string): Promise<Mismatch | null> => {
  const tracked = await trackedUpstream(repo, branch)
  if (!tracked || tracked.merge === HEADS + branch) return null
  const [policy, branchRemote, anyRemote, refspec] = await Promise.all([
    gitConfig(repo, 'push.default'),
    gitConfig(repo, `branch.${branch}.pushRemote`),
    gitConfig(repo, 'remote.pushDefault'),
    gitConfig(repo, `remote.${tracked.remote}.push`),
  ])
  // A configured refspec (Gerrit's HEAD:refs/for/main) already says where the checked-out branch goes.
  if (refspec && (await checkedOut(repo)) === branch) return null
  const pushRemote = branchRemote || anyRemote
  const ownRemote = pushRemote || tracked.remote
  const decided = decide(policy, pushRemote)
  return {
    upstream: `${tracked.remote}/${tracked.merge.replace(HEADS, '')}`,
    own: `${ownRemote}/${branch}`,
    ownExists: await refExists(repo, `refs/remotes/${ownRemote}/${branch}`),
    preferred: decided ?? 'own',
    // Who set up pushes apart from the upstream tracks that branch on purpose.
    retracks: decided !== 'own',
    ownRemote,
    tracked,
    decided,
  }
}

/** The choice to offer before pushing `branch`, or null when its upstream has the same name. */
export const pushTargets = async (repo: string, branch: unknown): Promise<PushTargets | null> => {
  const found = await mismatchOf(repo, assertRefName(branch, 'branch'))
  if (!found) return null
  const { upstream, own, ownExists, preferred, retracks } = found
  return { upstream, own, ownExists, preferred, retracks }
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
  return [...setUpstream, remote, `${HEADS}${branch}:${HEADS}${branch}`]
}

/** Destination arguments when pushing a branch that is not the checked-out one. */
const pushOtherBranch = async (repo: string, branch: string): Promise<string[]> => {
  const tracked = await trackedUpstream(repo, branch)
  if (tracked) return [tracked.remote, `${HEADS}${branch}:${tracked.merge}`]
  return ['-u', await defaultRemote(repo), branch]
}

/** Destination arguments of a branch that tracks another name; refuses to guess between the two. */
const pushMismatch = (branch: string, found: Mismatch, target: PushTarget | null): string[] => {
  if (target === 'upstream') {
    return [found.tracked.remote, `${HEADS}${branch}:${found.tracked.merge}`]
  }
  if (target === 'own') {
    const setUpstream = found.retracks ? ['-u'] : []
    return [...setUpstream, found.ownRemote, `${HEADS}${branch}:${HEADS}${branch}`]
  }
  throw new GitError(
    `${branch} tracks ${found.upstream}, a branch with another name. ` +
      `Use Push in the Git panel to choose between ${found.own} and ${found.upstream}.`,
  )
}

/**
 * Pushes `branch` (default: the checked-out branch), creating its upstream when it has none. With
 * `remote`, pushes there instead of to the upstream; `to` answers the question of `pushTargets`.
 */
export const push = async (repo: string, req: PushRequest = {}): Promise<string> => {
  const current = await status(repo)
  const branch = req.branch ? assertRefName(req.branch, 'branch') : current.branch
  const args: string[] = []
  let force = FORCE_SAME_NAME

  const mismatch = branch && req.remote === undefined ? await mismatchOf(repo, branch) : null
  if (req.remote !== undefined) {
    args.push(...(await pushToRemote(repo, req.remote, branch)))
  } else if (branch && mismatch) {
    const target = req.to ?? mismatch.decided
    args.push(...pushMismatch(branch, mismatch, target))
    if (req.force && target === 'upstream') {
      const upstream = { name: mismatch.upstream, ref: mismatch.tracked.merge }
      force = await forceToUpstream(repo, branch, upstream)
    }
  } else if (branch && branch !== current.branch) {
    args.push(...(await pushOtherBranch(repo, branch)))
  } else if (!current.upstream) {
    if (!branch) throw new GitError(DETACHED_PUSH)
    args.push('-u', await defaultRemote(repo), 'HEAD')
  }
  try {
    return await runGit(repo, ['push', ...(req.force ? force : []), ...args], NETWORK)
  } catch (err) {
    throw explainOldGit(err)
  }
}

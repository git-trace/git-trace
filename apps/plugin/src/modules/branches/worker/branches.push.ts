// Pushing one branch. The remote and the refspec are always named: a bare `git push` may, depending on
// the config, push every other branch as well, or not the one that was asked for. A branch that tracks
// a remote branch of another name never lands there by accident: the person, or their config, decides.
import type { PushPlan, PushTarget } from '#src/modules/branches/branches.types.ts'
import { assertRefName } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'
import { explainOldGit, forceFlags } from './branches.force.ts'
import {
  type Destination,
  HEADS,
  type PushRoute,
  describe,
  isKnownThere,
  routeOf,
  stampOf,
} from './push-route.ts'

const DETACHED_PUSH = 'HEAD is detached; check out a branch to push'

const movedAway = (branch: string): string =>
  `Nothing was pushed: ${branch} no longer goes where the dialog said, because the checked-out ` +
  'branch, the URL of the remote or another Git setting changed. Choose Push again to see where it ' +
  'goes now.'

const switched = (was: string, now: string): string =>
  `Nothing was pushed: ${now || 'no branch'} is checked out now, ` +
  `${was ? `not ${was}` : 'and none was when you committed'}. ` +
  'The commit is made: see in the log which branch has it, then push that one.'

export type PushRequest = {
  branch?: string
  force?: boolean
  remote?: string
  to?: PushTarget
  stamp?: string
  committedOn?: string
}

/** The branches on their way to a remote, each with its repository. */
const onTheWay = new Set<string>()
const wayOf = (repo: string, branch: string): string => `${branch} ${repo}`

/**
 * A push notes the new upstream at its end, for the branch as it was called at the start. Renamed or
 * deleted by then, the branch would be without it and leave its settings behind.
 */
export const assertNotPushing = (repo: string, branch: string): void => {
  if (!onTheWay.has(wayOf(repo, branch))) return
  throw new GitError(`${branch} is being pushed. Try again when the push has ended.`, {
    code: 'conflict',
  })
}

/** The checked-out branch; '' when HEAD is detached. */
const checkedOut = async (repo: string): Promise<string> => {
  // Not --short: with a tag of the same name it says "heads/main", which is no branch.
  const ref = await runGit(repo, ['symbolic-ref', '--quiet', 'HEAD'], { okExitCodes: [0, 1] })
  return ref.trim().replace(HEADS, '')
}

/** Whoever set up pushes apart from the upstream tracks that branch on purpose. */
const retracks = (route: Extract<PushRoute, { kind: 'choice' }>): boolean => route.decided !== 'own'

/** What the dialog says before `push` is called with the same branch and remote. */
export const pushPlan = async (
  repo: string,
  req: { branch: string; remote?: string },
): Promise<PushPlan> => {
  const branch = assertRefName(req.branch, 'branch')
  const route = await routeOf(repo, branch, (await checkedOut(repo)) === branch, req.remote)
  const stamp = await stampOf(repo, route)
  if (route.kind === 'fixed') {
    const { to, setsUpstream } = route
    const isNew = to.seenAt !== '' && !(await isKnownThere(repo, to))
    return { stamp, question: null, target: describe(to), isNew, setsUpstream }
  }
  const question = {
    upstream: describe(route.upstream),
    own: describe(route.own),
    ownExists: await isKnownThere(repo, route.own),
    preferred: route.decided ?? 'own',
    retracks: retracks(route),
  }
  return { stamp, question }
}

/** The one place the push goes to; refuses to guess between the two of a choice. */
const settle = (
  branch: string,
  route: PushRoute,
  answer?: PushTarget,
): { to: Destination; setsUpstream: boolean } => {
  if (route.kind === 'fixed') return route
  const target = answer ?? route.decided
  if (target === 'upstream') return { to: route.upstream, setsUpstream: false }
  if (target === 'own') return { to: route.own, setsUpstream: retracks(route) }
  const [own, upstream] = [describe(route.own), describe(route.upstream)]
  throw new GitError(
    `${branch} tracks ${upstream}, a branch with another name. ` +
      `Use Push in the Git panel to choose between ${own} and ${upstream}.`,
  )
}

/**
 * Pushes `branch` (default: the checked-out branch), creating its upstream when it has none. With
 * `remote`, pushes there instead; `to` answers the question of `pushPlan`. With the `stamp` of that
 * plan it goes where the plan said or nowhere: a checkout or a config change since then may have moved
 * the destination, and the person agreed to the one they saw. After a commit, `committedOn` keeps a
 * checkout made since then from sending another branch instead.
 */
export const push = async (repo: string, req: PushRequest = {}): Promise<string> => {
  const head = await checkedOut(repo)
  const { committedOn } = req
  if (committedOn !== undefined && committedOn !== head)
    throw new GitError(switched(committedOn, head))
  const branch = req.branch ? assertRefName(req.branch, 'branch') : head
  if (!branch) throw new GitError(DETACHED_PUSH)
  const route = await routeOf(repo, branch, branch === head, req.remote)
  if (req.stamp !== undefined && req.stamp !== (await stampOf(repo, route)))
    throw new GitError(movedAway(branch))
  const { to, setsUpstream } = settle(branch, route, req.to)
  const options = [
    ...(req.force ? await forceFlags(repo, branch, { ...to, name: describe(to) }) : []),
    ...(setsUpstream ? ['-u'] : []),
  ]
  // The full names keep a tag called like the branch out of it, and "--" a remote that looks like an
  // option.
  const args = ['push', ...options, '--', to.remote, `${HEADS}${branch}:${to.ref}`]
  const way = wayOf(repo, branch)
  onTheWay.add(way)
  try {
    return await writeGit(repo, args, { lane: 'push' })
  } catch (err) {
    throw explainOldGit(err)
  } finally {
    onTheWay.delete(way)
  }
}

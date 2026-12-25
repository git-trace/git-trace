// Where a push of a branch lands: one answer for the dialog that announces it and the push that follows.
// It follows git's own rules (push remote, push refspecs, upstream, push.default) for that one branch.
import { createHash } from 'node:crypto'
import type { PushTarget } from '#src/modules/branches/branches.types.ts'
import { gitConfig, runGit } from '../../../core/worker/git-runner.ts'
import { assertRemote, defaultRemote, trackedUpstream } from './branches.sync.ts'
import { destinationOf } from './push-refspec.ts'

export const HEADS = 'refs/heads/'

/** A ref of a remote, and the local revision that says where it was last seen ('' without one). */
export type Destination = { remote: string; ref: string; seenAt: string }

export type PushRoute =
  | { kind: 'fixed'; to: Destination; setsUpstream: boolean }
  /** The branch tracks a remote branch of another name: its own name, or the upstream? */
  | {
      kind: 'choice'
      own: Destination
      upstream: Destination
      /** Where the config sends the push; null when it leaves the question open. */
      decided: PushTarget | null
    }

const isUrl = (remote: string): boolean => /[:\\]|^\.{0,2}\//.test(remote)

/** "origin/foo"; a ref that is no branch, or a remote given by its URL, is spelled out. */
export const describe = ({ remote, ref }: Destination): string => {
  const isBranch = ref.startsWith(HEADS)
  const name = isBranch ? ref.slice(HEADS.length) : ref
  // A URL may carry a password, which has no place in a dialog.
  if (isUrl(remote)) return `${name} on ${remote.replace(/\/\/[^/@]*@/, '//')}`
  return isBranch ? `${remote}/${name}` : `${name} on ${remote}`
}

/**
 * Tells routes apart by where they lead and what they do to the upstream, not by what has been fetched.
 * A hash, because a remote given by its URL may carry a password.
 */
export const stampOf = (route: PushRoute): string => {
  const place = ({ remote, ref }: Destination): string[] => [remote, ref]
  const parts =
    route.kind === 'fixed'
      ? [place(route.to), route.setsUpstream]
      : [place(route.own), place(route.upstream), route.decided]
  return createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex')
}

export const isKnownThere = async (repo: string, { seenAt }: Destination): Promise<boolean> => {
  if (!seenAt) return false
  const found = await runGit(repo, ['rev-parse', '--quiet', '--verify', seenAt], {
    okExitCodes: [0, 1, 128],
  })
  return found.trim() !== ''
}

const configList = async (repo: string, key: string): Promise<string[]> => {
  const values = await runGit(repo, ['config', '--get-all', key], { okExitCodes: [0, 1] })
  return values.split('\n').filter(Boolean)
}

const at = (remote: string, ref: string): Destination => ({
  remote,
  ref,
  seenAt:
    ref.startsWith(HEADS) && !isUrl(remote)
      ? `refs/remotes/${remote}/${ref.slice(HEADS.length)}`
      : '',
})

/**
 * The config's own answer for a branch that tracks another name. Pushing to another remote than the
 * upstream's, or push.default=current, means its own name; push.default=upstream means the upstream.
 */
const decide = (policy: string, pushRemote: string, triangular: boolean): PushTarget | null => {
  if (triangular || policy === 'current') return 'own'
  if (policy === 'upstream' || policy === 'tracking') return 'upstream'
  return pushRemote ? 'own' : null
}

/** The route of a push of `branch`, to the remote the person `picked` when there is one. */
export const routeOf = async (
  repo: string,
  branch: string,
  isCheckedOut: boolean,
  picked?: string,
): Promise<PushRoute> => {
  const ownRef = HEADS + branch
  const [tracked, branchRemote, policy, ownPushRemote, anyPushRemote] = await Promise.all([
    trackedUpstream(repo, branch),
    gitConfig(repo, `branch.${branch}.remote`),
    gitConfig(repo, 'push.default'),
    gitConfig(repo, `branch.${branch}.pushRemote`),
    gitConfig(repo, 'remote.pushDefault'),
  ])
  // A branch that tracks a local one (remote ".") keeps that; only one without any gets an upstream.
  const needsUpstream = !tracked && branchRemote !== '.'
  if (picked !== undefined) {
    const to = at(await assertRemote(repo, picked), ownRef)
    return { kind: 'fixed', to, setsUpstream: needsUpstream }
  }

  const pushRemote = ownPushRemote || anyPushRemote
  const remote = pushRemote || tracked?.remote || (await defaultRemote(repo))
  const refspecs = await configList(repo, `remote.${remote}.push`)
  const configured = destinationOf(refspecs, branch, isCheckedOut)
  if (configured) {
    const setsUpstream = needsUpstream && configured === ownRef
    return { kind: 'fixed', to: at(remote, configured), setsUpstream }
  }

  const own = at(remote, ownRef)
  if (!tracked) return { kind: 'fixed', to: own, setsUpstream: needsUpstream }
  const upstream = at(tracked.remote, tracked.merge)
  // git knows the upstream's own remote-tracking branch, wherever the fetch config puts it.
  if (upstream.seenAt) upstream.seenAt = `${branch}@{upstream}`
  const triangular = remote !== tracked.remote
  if (tracked.merge === ownRef)
    return { kind: 'fixed', to: triangular ? own : upstream, setsUpstream: false }
  return { kind: 'choice', own, upstream, decided: decide(policy, pushRemote, triangular) }
}

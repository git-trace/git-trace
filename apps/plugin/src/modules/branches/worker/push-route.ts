// Where a push of a branch lands: one answer for the dialog that announces it and the push that follows.
// It follows git's own rules (push remote, push refspecs, upstream, push.default) for that one branch.
import { createHash } from 'node:crypto'
import type { PushTarget } from '#src/modules/branches/branches.types.ts'
import { GitError, gitConfig, runGit } from '../../../core/worker/git-runner.ts'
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
 * Where git really sends what is pushed to `remote`: its push URLs with the url.*.insteadOf rules applied,
 * or only those rules when the remote is a URL itself, which git does not list. These lines may carry a
 * password, so they are for the stamp alone. An error may quote what git printed, hence one of our own.
 */
const addressOf = async (repo: string, remote: string): Promise<string[]> => {
  try {
    if (isUrl(remote))
      return [await runGit(repo, ['config', '--get-regexp', '^url\\.'], { okExitCodes: [0, 1] })]
    const listed = await runGit(repo, ['remote', '-v'])
    return listed
      .split('\n')
      .filter((line) => line.startsWith(`${remote}\t`) && line.endsWith(' (push)'))
  } catch {
    throw new GitError('Could not read where the push would go. Nothing was pushed.')
  }
}

/**
 * Tells routes apart by where they lead and what they do to the upstream, not by what has been fetched.
 * The address counts, not only the name of the remote. A hash, because the address may carry a password.
 */
export const stampOf = async (repo: string, route: PushRoute): Promise<string> => {
  const place = async ({ remote, ref }: Destination): Promise<string[]> => [
    remote,
    ref,
    ...(await addressOf(repo, remote)),
  ]
  const parts =
    route.kind === 'fixed'
      ? [await place(route.to), route.setsUpstream]
      : [await place(route.own), await place(route.upstream), route.decided]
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

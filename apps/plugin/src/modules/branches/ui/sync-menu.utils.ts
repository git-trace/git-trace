// What the sync menu offers for the branches the panel shows: which entries can run (and why not), the
// remote branches Pull from… lists and the remotes Push to… lists. Pure, so it is tested directly.
import type { Branches } from '#src/modules/branches/branches.types.ts'
import type { QuickPickItem } from '#src/core/ui/quick-pick.utils.ts'
import { type BranchPick, refItems } from './branch-picker.utils.ts'

export type Availability = { disabled: boolean; why?: string }
export type SyncAvailability = Record<'pull' | 'pullFrom' | 'pushTo' | 'fetch', Availability>
export type RemoteBranchPick = Extract<BranchPick, { kind: 'remote' }>

const READY: Availability = { disabled: false }
const NO_REMOTES = 'This repository has no remotes'
const DETACHED = 'HEAD is detached: check out a branch first'
const NO_UPSTREAM = 'No upstream branch: Push sets one'
const ONE_REMOTE = 'Only one remote: use Push'

const off = (why: string): Availability => ({ disabled: true, why })

const upstreamOf = (data: Branches): string | null =>
  data.locals.find((l) => l.current)?.upstream ?? null

/** The remote the upstream belongs to; the longest name wins, since a remote may contain a slash. */
const upstreamRemote = (data: Branches): string | null => {
  const upstream = upstreamOf(data)
  if (!upstream) return null
  const owners = data.remotesList.filter((r) => upstream.startsWith(`${r}/`))
  return owners.sort((a, b) => b.length - a.length)[0] ?? null
}

export const syncAvailability = (data: Branches | null): SyncAvailability => {
  const remotes = data?.remotesList.length ?? 0
  const onBranch = Boolean(data?.head.branch)
  const pull = () => {
    if (!onBranch) return off(DETACHED)
    return data && upstreamOf(data) ? READY : off(NO_UPSTREAM)
  }
  const pushTo = () => {
    if (remotes < 2) return off(remotes === 0 ? NO_REMOTES : ONE_REMOTE)
    return onBranch ? READY : off(DETACHED)
  }
  return {
    pull: pull(),
    pullFrom: remotes === 0 ? off(NO_REMOTES) : onBranch ? READY : off(DETACHED),
    pushTo: pushTo(),
    fetch: remotes === 0 ? off(NO_REMOTES) : READY,
  }
}

/** Remote branches under their remote, newest first; the one the current branch tracks is marked. */
export const pullFromItems = (
  data: Branches,
  now = Date.now(),
): QuickPickItem<RemoteBranchPick>[] => {
  const upstream = upstreamOf(data)
  return refItems(data, 'ref', now).flatMap((item) =>
    item.value.kind === 'remote'
      ? [{ ...item, value: item.value, group: item.value.remote, current: item.label === upstream }]
      : [],
  )
}

/** Every remote; the one the current branch's upstream is on is marked. */
export const pushToItems = (data: Branches): QuickPickItem<string>[] => {
  const tracked = upstreamRemote(data)
  return data.remotesList.map((remote) => ({
    label: remote,
    value: remote,
    icon: 'cloud',
    current: remote === tracked,
    ...(remote === tracked ? { description: 'upstream' } : {}),
  }))
}

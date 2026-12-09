// Decisions the status refresh makes, kept free of DOM and state so they can be tested.
import type { Branches } from '#src/modules/branches/branches.types.ts'
import type { Operation } from '#src/core/shared/git.types.ts'
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'

/**
 * True when git reports a commit, branch or ahead/behind count that the branch list and log were
 * not drawn with, e.g. after a commit or checkout made outside the panel.
 */
export const panelBehindRepo = (branches: Branches | null, status: RepoStatus): boolean => {
  if (!branches || !status.oid) return false
  if (branches.head.sha !== status.oid) return true
  if ((branches.head.branch ?? null) !== status.branch) return true
  const current = branches.locals.find((l) => l.current)
  if (!current || !status.upstream) return false
  return current.ahead !== status.ahead || current.behind !== status.behind
}

export type StashFlags = { stashConflict: boolean; stashKept: boolean }

// Operations after which git keeps the stash when putting it back conflicts.
const STASH_RESTORING_OPS = new Set(['pull', 'stashPop', 'stashApply'])

/**
 * Follows a stash that was restored into a conflicted tree: flag it when the conflicts appear, and
 * once they are gone say whether the panel should offer to drop the kept stash.
 */
export const nextStashFlags = (
  flags: StashFlags,
  now: { conflicts: number; inProgress: Operation | null; lastOp: string },
): StashFlags => {
  const { conflicts, inProgress, lastOp } = now
  if (conflicts > 0 && !inProgress && STASH_RESTORING_OPS.has(lastOp)) {
    return { ...flags, stashConflict: true }
  }
  if (conflicts === 0 && flags.stashConflict) {
    return { stashConflict: false, stashKept: !inProgress && lastOp !== 'stashApply' }
  }
  return flags
}

// Pure parts of the worktree board: the git version gate and the "same files changed" matching.
import type { BoardRow } from '#src/modules/worktrees/worktrees.types.ts'

/** A row together with the paths its worktree changed (committed since the merge base, or dirty). */
export type MeasuredRow = { row: BoardRow; changed: Set<string> }

/** At most this many shared files are listed per overlapping pair. */
const OVERLAP_FILES_LISTED = 5

/** `git merge-tree --write-tree` (a real merge touching no worktree) arrived in git 2.38. */
export const supportsMergeTreeWrite = (versionOutput: string): boolean => {
  const found = /(\d+)\.(\d+)/.exec(versionOutput)
  if (!found) return false
  const [major, minor] = [Number(found[1]), Number(found[2])]
  return major > 2 || (major === 2 && minor >= 38)
}

/** Records, on both worktrees of every pair that changed the same files, who else touched them. */
export const attachOverlaps = (measured: MeasuredRow[]): void => {
  const active = measured.filter((m) => !m.row.isBase && m.changed.size > 0)
  active.forEach((left, at) => {
    for (const right of active.slice(at + 1)) {
      const shared = [...left.changed].filter((file) => right.changed.has(file))
      if (shared.length === 0) continue
      const listed = shared.slice(0, OVERLAP_FILES_LISTED)
      left.row.overlaps.push({ name: right.row.name, files: listed, count: shared.length })
      right.row.overlaps.push({ name: left.row.name, files: listed, count: shared.length })
    }
  })
}

/** The base worktree first, then the most recently active. */
export const orderRows = (rows: BoardRow[]): BoardRow[] =>
  [...rows].sort((a, b) => Number(b.isBase) - Number(a.isBase) || b.lastTime - a.lastTime)

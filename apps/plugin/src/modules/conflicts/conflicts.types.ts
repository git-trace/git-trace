// Data shapes of conflicted files and the merge editor stub, and the writes that settle a conflict.
import type { Operation, Side } from '#src/core/shared/git.types.ts'

export type ConflictEntry = { path: string; code: string; type: string }

export type ConflictInfo = {
  op: Operation | null
  oursLabel: string
  theirsLabel: string
  files: ConflictEntry[]
}

export type WholeReason = false | 'binary' | 'large' | 'structural'

export type ConflictData = {
  path: string
  base: string | null
  ours: string | null
  theirs: string | null
  current: string | null
  whole: WholeReason
  deleted: 'both' | 'ours' | 'theirs' | null
  mode: string
}

/** Contents of a merge-editor stub file: which conflict the tab resolves. */
export type MergeStub = { v: 1; repo: string; path: string }

/** Writes the conflict area handles, by `op`. */
export type ConflictsAction =
  | { op: 'resolveSide'; paths: string[]; side: Side }
  | { op: 'writeResolved'; path: string; content: string }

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
  /** Which conflict this is: its three versions and the file on disk. A write must name it. */
  stamp: string
}

/** One version as it crosses to the panel: its blob, how many parts its text has, and the first one. */
export type VersionHead = { sha: string; text: string; parts: number }

type Versions = 'base' | 'ours' | 'theirs' | 'current'

/** A conflict whose versions may be too long for one answer; `git.conflictText` reads the rest. */
export type ConflictHead = Omit<ConflictData, Versions> & Record<Versions, VersionHead | null>

/** One part of a Result too long for one message, and the save (`id`) it belongs to. */
export type ResultPart = { path: string; id: string; index: number; text: string }

/** Names a Result sent in parts and says how many there were. */
export type ResultUpload = { id: string; parts: number }

/** Contents of a merge-editor stub file: which conflict the tab resolves. */
export type MergeStub = { v: 1; repo: string; path: string }

/** Writes the conflict area handles, by `op`. */
export type ConflictsAction =
  /** `stamp` (with one path): only while the file still has the conflict that was read. */
  | { op: 'resolveSide'; paths: string[]; side: Side; stamp?: string }
  /** The Result as `content`, or as the `upload` that sent it in parts, for the conflict `stamp`. */
  | {
      op: 'writeResolved'
      path: string
      stamp: string
      content?: string
      upload?: ResultUpload
    }

// Data shapes of the commit log and commit details, and the log writes.
import type { Ref, Commit, ChangedFile } from '#src/core/shared/git.types.ts'

export type LogQuery = {
  ref?: string
  text?: string
  author?: string
  since?: string
  /** A path, a folder or part of a file name: commits that changed it. */
  path?: string
  /** Text a commit added or removed (`git log -S`), matched exactly. */
  content?: string
  skip?: number
  limit?: number
}

export type LogPage = { commits: Commit[]; hasMore: boolean }

export type CommitDetails = {
  hash: string
  parents: string[]
  author: string
  email: string
  time: number
  committer: string
  committerEmail: string
  commitTime: number
  refs: Ref[]
  message: string
  files: ChangedFile[]
}

export type ResetMode = 'soft' | 'mixed' | 'hard' | 'keep'

/** Writes the log area handles, by `op`. */
export type LogAction =
  { op: 'cherryPick' | 'revert'; hash: string } | { op: 'reset'; hash: string; mode: ResetMode }

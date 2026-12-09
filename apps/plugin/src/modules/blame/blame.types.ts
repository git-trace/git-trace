// Data shapes of blame, file history and the contents of a blame tab stub.
import type { Commit } from '#src/core/shared/git.types.ts'

/** One commit that last touched some lines of a file (git blame). */
export type BlameCommit = {
  hash: string
  author: string
  email: string
  /** Author time in ms. */
  time: number
  summary: string
  /** The file's name in this commit (blame follows renames). */
  path: string
  /** The commit and path before this one: where "blame before this change" goes. */
  previous: { hash: string; path: string } | null
}

/** c: index into Blame.commits; line: the line number in that commit. */
export type BlameLine = { c: number; line: number; text: string }

export type Blame = { path: string; rev: string | null; commits: BlameCommit[]; lines: BlameLine[] }

/** A commit that changed a file, with the file's name in that commit (renames are followed). */
export type FileCommit = Commit & { status: string; path: string; oldPath?: string }

export type FileHistory = { commits: FileCommit[]; hasMore: boolean }

/** A blame / history tab; rev null is the working tree. */
export type BlameStub = {
  v: 1
  repo: string
  path: string
  rev: string | null
  mode: 'blame' | 'history'
}

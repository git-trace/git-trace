// Data shapes shared by several modules, the worker and the panel. Every value crosses
// orca.plugin.request as JSON, so only plain objects, arrays, strings, numbers and booleans.

export type RefType = 'head' | 'local' | 'remote' | 'tag' | 'other'

export type Ref = { type: RefType; name: string; current?: boolean }

export type Commit = {
  hash: string
  parents: string[]
  author: string
  email: string
  /** Author time in ms. */
  time: number
  refs: Ref[]
  subject: string
}

export type FileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | '?' | string

export type ChangedFile = {
  status: FileStatus
  path: string
  oldPath?: string
  /** Lines added and deleted; null for a binary file, absent when not read. */
  add?: number | null
  del?: number | null
}

export type Operation = 'merge' | 'rebase' | 'am' | 'cherry-pick' | 'revert'

export type Side = 'ours' | 'theirs'

/** The repository a request is about. */
export type RepoInput = { repo: string }

// Data shapes of diffs and images, and the contents of a diff tab stub.

export type BinarySizes = { oldSize: number; newSize: number }

export type DiffQuery = {
  hash?: string
  parent?: string | null
  path?: string
  oldPath?: string
  staged?: boolean
  untracked?: boolean
  stash?: string
}

/** Where an image version is read from: the file on disk, the index, or a commit. */
export type ImageSource = { at: 'disk' } | { at: 'index' } | { at: 'rev'; rev: string }

export type DiffResult = { diff: string; truncated: boolean; binary: BinarySizes | null }

/** A diff tab: what git.diff reads, and the header it shows. */
export type DiffStub = {
  v: 1
  repo: string
  query: DiffQuery
  /** Status letter of the file (M, A, D, R…). */
  status: string
  /** Which version: "Working tree", "Staged", or the commit's hash and subject. */
  where: string
  /** Only in the shared tab, which shows the diff opened last: the tag a tab of its own would get. */
  sharedTag?: string
}

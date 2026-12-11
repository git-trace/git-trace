// Data shapes of branches, remotes and tags, and the branch writes.

export type LocalBranch = {
  name: string
  sha: string
  upstream: string | null
  ahead: number
  behind: number
  gone: boolean
  current: boolean
  date: number
  subject: string
}

export type RemoteBranch = {
  name: string
  remote: string
  branch: string
  sha: string
  date: number
  subject: string
}

export type Tag = { name: string; sha: string; date: number }

export type Branches = {
  head: { branch: string | null; sha: string | null }
  locals: LocalBranch[]
  remotes: RemoteBranch[]
  tags: Tag[]
  remotesList: string[]
}

/** Writes the branch area handles, by `op`. */
export type BranchAction =
  | { op: 'fetch' }
  /** Pulls the upstream, or `branch` of `remote` (both or neither); `rebase` overrides pullMode once. */
  | { op: 'pull'; rebase?: boolean; remote?: string; branch?: string }
  /** Pushes `branch` (default: the checked-out one), to `remote` when given. */
  | { op: 'push'; branch?: string; force?: boolean; remote?: string }
  | { op: 'updateBranch'; branch: string }
  | { op: 'checkout'; ref: string; remote?: boolean; detach?: boolean }
  | { op: 'createBranch'; name: string; start?: string; checkout?: boolean }
  | { op: 'renameBranch'; from: string; to: string }
  | { op: 'deleteBranch'; name: string; remote?: boolean; force?: boolean }
  | { op: 'merge' | 'rebase'; ref: string }
  | { op: 'createTag'; name: string; hash: string; message?: string }
  | { op: 'deleteTag'; name: string }

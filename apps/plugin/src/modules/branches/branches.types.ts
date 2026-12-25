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

/** Where a push lands: the remote branch of the same name, or the upstream. */
export type PushTarget = 'own' | 'upstream'

/** The choice before pushing a branch that tracks a remote branch of another name. */
export type PushTargets = {
  /** The branch it tracks ("origin/main"). */
  upstream: string
  /** The remote branch of its own name ("origin/foo"), and whether it is known to exist. */
  own: string
  ownExists: boolean
  /** What the git config asks for; the branch of its own name when it says nothing. */
  preferred: PushTarget
  /** Pushing to its own name also makes that the upstream. */
  retracks: boolean
}

/**
 * What a push of a branch will do, worked out the same way as the push itself does. `stamp` stands for
 * the place it names: sent back with the push, it keeps the push from going anywhere else.
 */
export type PushPlan = { stamp: string } & (
  | {
      question: null
      /** Where it lands: "origin/foo", or "refs/for/main on origin". */
      target: string
      /** The remote is not known to have that branch yet. */
      isNew: boolean
      setsUpstream: boolean
    }
  /** The branch tracks one of another name, and the person has to choose. */
  | { question: PushTargets }
)

/** Writes the branch area handles, by `op`. */
export type BranchAction =
  | { op: 'fetch' }
  /** Pulls the upstream, or `branch` of `remote` (both or neither); `rebase` overrides pullMode once. */
  | { op: 'pull'; rebase?: boolean; remote?: string; branch?: string }
  /**
   * Pushes `branch` (default: the checked-out one), to `remote` when given. `to` is the answer for a
   * branch that tracks one of another name; without it such a push is refused. `stamp` is the one of
   * the plan the person agreed to; a push that would go elsewhere by now is refused. `committedOn` is
   * for the push that follows a commit: the branch it was made on ('' without one). Only that branch is
   * pushed, and only while it is still checked out.
   */
  | {
      op: 'push'
      branch?: string
      force?: boolean
      remote?: string
      to?: PushTarget
      stamp?: string
      committedOn?: string
    }
  | { op: 'updateBranch'; branch: string }
  | { op: 'checkout'; ref: string; remote?: boolean; detach?: boolean }
  | { op: 'createBranch'; name: string; start?: string; checkout?: boolean }
  | { op: 'renameBranch'; from: string; to: string }
  | { op: 'deleteBranch'; name: string; remote?: boolean; force?: boolean }
  | { op: 'merge' | 'rebase'; ref: string }
  | { op: 'createTag'; name: string; hash: string; message?: string }
  | { op: 'deleteTag'; name: string }

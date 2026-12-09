// Data shapes of stashes, and the stash writes.

export type Stash = { ref: string; sha: string; date: number; message: string }

/** Writes the stash area handles, by `op`. */
export type StashAction =
  | { op: 'stash'; message?: string }
  | { op: 'stashPop' | 'stashDrop'; ref?: string }
  | { op: 'stashApply'; ref: string }
  | { op: 'stashBranch'; ref: string; name: string }

// Every write the panel can ask for: the union of each module's actions.
import type { LogAction } from '#src/modules/log/log.types.ts'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import type { ChangesAction } from '#src/modules/changes/changes.types.ts'
import type { StashAction } from '#src/modules/stash/stash.types.ts'
import type { ConflictsAction } from '#src/modules/conflicts/conflicts.types.ts'
import type { RebaseAction } from '#src/modules/rebase/rebase.types.ts'

/** Every write the panel can ask for, by `op`. The worker validates each field before git sees it. */
export type GitAction =
  BranchAction | LogAction | ChangesAction | StashAction | ConflictsAction | RebaseAction

export type GitActionOp = GitAction['op']

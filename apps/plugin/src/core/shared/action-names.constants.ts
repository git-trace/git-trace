// What the panel and the worker know about each git write by its `op`: the name people see, and
// whether it can stop half way because of conflicts.
import type { GitActionOp } from '#src/core/shared/action.types.ts'

const OP_LABELS: Record<GitActionOp, string> = {
  fetch: 'Fetch',
  pull: 'Update',
  push: 'Push',
  updateBranch: 'Update branch',
  checkout: 'Checkout',
  createBranch: 'New branch',
  renameBranch: 'Rename branch',
  deleteBranch: 'Delete branch',
  merge: 'Merge',
  rebase: 'Rebase',
  rebaseSteps: 'Interactive rebase',
  createTag: 'New tag',
  deleteTag: 'Delete tag',
  cherryPick: 'Cherry-pick',
  revert: 'Revert',
  reset: 'Reset',
  stage: 'Stage',
  stageAll: 'Stage',
  unstage: 'Unstage',
  unstageAll: 'Unstage',
  discard: 'Rollback',
  commit: 'Commit',
  commitMerge: 'Merge commit',
  abort: 'Abort',
  continue: 'Continue',
  skip: 'Skip',
  stash: 'Stash',
  stashPop: 'Stash pop',
  stashApply: 'Stash apply',
  stashDrop: 'Stash drop',
  stashBranch: 'Branch from stash',
  resolveSide: 'Resolve',
  writeResolved: 'Resolve',
}

export const opLabel = (op: GitActionOp): string => OP_LABELS[op] ?? op

/** Operations that can stop half way because of conflicts. */
export const CONFLICT_PRONE: ReadonlySet<GitActionOp> = new Set<GitActionOp>([
  'pull',
  'merge',
  'rebase',
  'rebaseSteps',
  'cherryPick',
  'revert',
  'continue',
  'skip',
  'stashApply',
  'stashPop',
])

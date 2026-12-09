// Actions that settle a conflict: take one side of whole files, or store a merged result.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ConflictsAction } from '#src/modules/conflicts/conflicts.types.ts'
import { resolveSide, writeResolved } from './conflicts.ts'

export const conflictsActions: ActionHandlers<ConflictsAction> = {
  resolveSide: (repo, action) => resolveSide(repo, action.paths, action.side),
  writeResolved: (repo, action) => writeResolved(repo, String(action.path ?? ''), action.content),
}

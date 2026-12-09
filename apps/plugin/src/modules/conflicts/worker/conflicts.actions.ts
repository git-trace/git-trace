// Writes that settle a conflict: take one side of a file, or write a merged result.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ConflictsAction } from '#src/modules/conflicts/conflicts.types.ts'
import { resolveSide, writeResolved } from './conflicts.ts'

export const conflictsActions: ActionHandlers<ConflictsAction> = {
  resolveSide: (repo, a) => resolveSide(repo, a.paths, a.side),
  writeResolved: (repo, a) => writeResolved(repo, String(a.path ?? ''), a.content),
}

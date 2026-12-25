// Actions that settle a conflict: take one side of whole files, or store a merged result.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { ConflictsAction } from '#src/modules/conflicts/conflicts.types.ts'
import { resolveSide, writeResolved } from './conflicts.ts'
import { takeResult } from './result-upload.ts'

export const conflictsActions: ActionHandlers<ConflictsAction> = {
  resolveSide: (repo, action) => resolveSide(repo, action.paths, action.side, action.stamp),
  writeResolved: async (repo, action) => {
    const path = String(action.path ?? '')
    const text = action.upload ? takeResult(repo, path, action.upload) : action.content
    return writeResolved(repo, path, text, action.stamp)
  },
}

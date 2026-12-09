// Wires the conflict requests, the request that opens a merge tab and the "resolve conflicts" command.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { openMergeTab } from '../../../core/worker/editor-stub.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { conflictInfo, readConflict } from './conflicts.ts'

export const registerConflicts = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  const { panels, commands } = orca
  panels.handle(
    'git.conflicts',
    safe((req) => conflictInfo(repoOf(req))),
  )
  panels.handle(
    'git.conflict',
    safe((req) => readConflict(repoOf(req), req.path)),
  )
  panels.handle(
    'merge.open',
    safe(async (req) => ({ opened: await openMergeTab(orca, repoOf(req), req.path) })),
  )
  commands.register('gittrace.conflicts', () =>
    ctx.showFromCommand({ tab: 'changes', conflicts: true }),
  )
}

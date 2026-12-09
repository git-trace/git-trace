// Registers the conflict requests, the one that opens the merge tab, and the resolve command.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { openMergeTab } from '../../../core/worker/editor-stub.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { conflictInfo, readConflict } from './conflicts.ts'

export const registerConflicts = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.conflicts',
    safe((i) => conflictInfo(repoOf(i))),
  )
  orca.panels.handle(
    'git.conflict',
    safe((i) => readConflict(repoOf(i), i.path)),
  )
  orca.panels.handle(
    'merge.open',
    safe(async (i) => ({ opened: await openMergeTab(orca, repoOf(i), i.path) })),
  )
  orca.commands.register('gittrace.conflicts', () =>
    ctx.showFromCommand({ tab: 'changes', conflicts: true }),
  )
}

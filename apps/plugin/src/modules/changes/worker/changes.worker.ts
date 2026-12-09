// Registers the status request and the command that opens the Changes tab.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { status } from './status.read.ts'

export const registerChanges = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  const readStatus = safe((req) => status(repoOf(req)))
  orca.panels.handle('git.status', readStatus)
  orca.commands.register('gittrace.showChanges', () => ctx.showFromCommand({ tab: 'changes' }))
}

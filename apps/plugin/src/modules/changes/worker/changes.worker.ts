// Registers the status request and the command that shows the Changes tab.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { status } from './status.read.ts'

export const registerChanges = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.status',
    safe((i) => status(repoOf(i))),
  )
  orca.commands.register('gittrace.showChanges', () => ctx.showFromCommand({ tab: 'changes' }))
}

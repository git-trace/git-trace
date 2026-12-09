// Registers the log requests (log, authors, commit details, containing branches) and its command.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { authors, commitDetails, containedIn, log } from './log.read.ts'

export const registerLog = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.log',
    safe((i) => log(repoOf(i), i)),
  )
  orca.panels.handle(
    'git.authors',
    safe((i) => authors(repoOf(i))),
  )
  orca.panels.handle(
    'git.details',
    safe((i) => commitDetails(repoOf(i), i.hash)),
  )
  orca.panels.handle(
    'git.containedIn',
    safe((i) => containedIn(repoOf(i), i.hash)),
  )
  orca.commands.register('gittrace.showLog', () => ctx.showFromCommand({ tab: 'log' }))
}

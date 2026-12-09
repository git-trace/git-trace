// Wires the log requests and the "show log" command into the worker.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { authors, commitDetails, containedIn, log } from './log.read.ts'

export const registerLog = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  const { panels, commands } = orca

  panels.handle(
    'git.log',
    safe((req) => log(repoOf(req), req)),
  )
  panels.handle(
    'git.authors',
    safe((req) => authors(repoOf(req))),
  )
  panels.handle(
    'git.details',
    safe((req) => commitDetails(repoOf(req), req.hash)),
  )
  panels.handle(
    'git.containedIn',
    safe((req) => containedIn(repoOf(req), req.hash)),
  )

  commands.register('gittrace.showLog', () => ctx.showFromCommand({ tab: 'log' }))
}

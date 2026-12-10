// Wires the interactive rebase's read request into the worker; its write runs through git.action.
import type { OrcaWorkerApi } from 'orca/worker'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { replayRange } from './rebase.read.ts'

export const registerRebase = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.rebasePlan',
    safe(async (req) => ({ commits: (await replayRange(repoOf(req), req.from)).commits })),
  )
}

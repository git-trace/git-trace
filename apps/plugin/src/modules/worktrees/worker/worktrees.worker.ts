// Registers the Worktrees board request and the command that shows the tab.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { readBoard } from './worktree-board.ts'

export const registerWorktrees = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'worktrees.board',
    safe((i) => readBoard(orca, repoOf(i), i.base || undefined)),
  )
  orca.commands.register('gittrace.showWorktrees', () => ctx.showFromCommand({ tab: 'board' }))
}

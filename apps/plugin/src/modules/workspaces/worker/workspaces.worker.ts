// Registers the workspace requests and the command that opens the project switcher.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { GitError } from '../../../core/worker/git-runner.ts'
import { safe } from '../../../core/worker/handler.utils.ts'
import { listWorkspaces } from './workspaces.ts'

export const registerWorkspaces = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'repo.context',
    safe(() => listWorkspaces(orca)),
  )
  orca.panels.handle(
    'workspace.focus',
    safe(async (i: { workspaceId?: string }) => {
      if (typeof i.workspaceId !== 'string' || !i.workspaceId)
        throw new GitError('Missing workspace')
      await orca.host.call('workspace.open', { workspaceId: i.workspaceId })
      return { opened: true }
    }),
  )
  orca.commands.register('gittrace.switch', () => ctx.showFromCommand({ switcher: true }))
}

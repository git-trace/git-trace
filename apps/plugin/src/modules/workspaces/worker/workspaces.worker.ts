// Registers the workspace requests and the command that opens the project switcher.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { GitError } from '../../../core/worker/git-runner.ts'
import { safe } from '../../../core/worker/handler.utils.ts'
import { listWorkspaces } from './workspaces.ts'

const requireWorkspaceId = (input: { workspaceId?: unknown }): string => {
  const id = input.workspaceId
  if (typeof id !== 'string' || id === '') throw new GitError('Missing workspace')
  return id
}

export const registerWorkspaces = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  const readContext = safe(() => listWorkspaces(orca))
  const openWorkspace = safe(async (input: { workspaceId?: string }) => {
    const workspaceId = requireWorkspaceId(input)
    await orca.host.call('workspace.open', { workspaceId })
    return { opened: true as const }
  })
  orca.panels.handle('repo.context', readContext)
  orca.panels.handle('workspace.focus', openWorkspace)
  orca.commands.register('gittrace.switch', () => ctx.showFromCommand({ switcher: true }))
}

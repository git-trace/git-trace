// Registers the status request, the commit message writer and the command that opens the Changes tab.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { toAiChoice } from '../../../core/worker/agent-cli.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { suggestCommitMessage } from './commit-message.ts'
import { status } from './status.read.ts'

export const registerChanges = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  const readStatus = safe((req) => status(repoOf(req)))
  orca.panels.handle('git.status', readStatus)
  const suggest = safe(async (req) => {
    const choice = toAiChoice(await orca.settings.get('commitMessageAi').catch(() => 'auto'))
    return suggestCommitMessage(repoOf(req), choice)
  })
  orca.panels.handle('git.suggestMessage', suggest)
  orca.commands.register('gittrace.showChanges', () => ctx.showFromCommand({ tab: 'changes' }))
}

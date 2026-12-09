// Registers the blame and file history requests and the one that opens their tab.
import type { OrcaWorkerApi } from 'orca/worker'
import { openBlameTab } from '../../../core/worker/editor-stub.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { readBlame, readFileHistory } from './file-history.ts'

export const registerBlame = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.blame',
    safe((i) => readBlame(repoOf(i), i.path, i.rev || null)),
  )
  orca.panels.handle(
    'git.fileHistory',
    safe((i) => readFileHistory(repoOf(i), i.path, i.rev || null, i.skip, i.limit)),
  )
  orca.panels.handle(
    'blame.open',
    safe(async (i) => {
      const mode = i.mode === 'history' ? ('history' as const) : ('blame' as const)
      const stub = { v: 1 as const, repo: repoOf(i), path: i.path, rev: i.rev || null, mode }
      return { opened: await openBlameTab(orca, stub) }
    }),
  )
}

// Registers the stash list request.
import type { OrcaWorkerApi } from 'orca/worker'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { stashes } from './stash.read.ts'

export const registerStash = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.stashes',
    safe((i) => stashes(repoOf(i))),
  )
}

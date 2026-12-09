// Registers the request that lists the stashes.
import type { OrcaWorkerApi } from 'orca/worker'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { stashes } from './stash.read.ts'

export const registerStash = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.stashes',
    safe(async (input) => stashes(repoOf(input))),
  )
}

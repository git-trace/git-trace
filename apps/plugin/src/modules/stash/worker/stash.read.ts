// Read-only query for the stash list.
import type { Stash } from '#src/modules/stash/stash.types.ts'
import { STASH_FORMAT, parseStashes } from './stash.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

export const stashes = async (repo: string): Promise<Stash[]> =>
  parseStashes(
    await runGit(repo, ['stash', 'list', `--format=${STASH_FORMAT}`], { okExitCodes: [0, 128] }),
  )

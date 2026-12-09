// The read-only status query: the parsed working tree plus any operation that is in progress.
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { operationInProgress } from '../../conflicts/worker/conflicts.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { parseStatus } from './status.parse.ts'

// Untracked files are listed one by one so the panel can show them inside new folders.
const STATUS_ARGV = ['status', '--branch', '--porcelain=v2', '--untracked-files=all', '-z']

export const status = async (repo: string): Promise<RepoStatus> => {
  // The two reads are independent, so they run together.
  const listing = runGit(repo, STATUS_ARGV)
  const [raw, inProgress] = await Promise.all([listing, operationInProgress(repo)])
  return Object.assign(parseStatus(raw), { inProgress })
}

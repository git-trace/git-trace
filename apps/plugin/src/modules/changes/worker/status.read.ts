// Read-only query for the working tree status and the operation in progress.
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { operationInProgress } from '../../conflicts/worker/conflicts.ts'
import { parseStatus } from './status.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

export const status = async (repo: string): Promise<RepoStatus> => {
  const [out, inProgress] = await Promise.all([
    runGit(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    operationInProgress(repo),
  ])
  return { ...parseStatus(out), inProgress }
}

// One file through time: who last changed each line (blame), and every commit that changed it,
// following renames (history).
import type { Blame, FileHistory } from '#src/modules/blame/blame.types.ts'
import { assertPaths, assertRev } from '../../../core/worker/git-guards.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { parseBlame } from './blame.parse.ts'
import { FILE_LOG_FORMAT, parseFileLog } from './file-log.parse.ts'

const SLOW_GIT_MS = 90_000
const MAX_PAGE = 1000

/**
 * `rev` null blames the working tree, so uncommitted lines are included. `contents` stands in for
 * the file on disk (an editor's unsaved text), so its line numbers are the ones blamed.
 */
export const readBlame = async (
  repo: string,
  file: string,
  rev: string | null,
  contents?: string,
): Promise<Blame> => {
  assertPaths([file])
  const args = ['blame', '--porcelain']
  if (rev) args.push(assertRev(rev))
  if (contents !== undefined) args.push('--contents', '-')
  args.push('--', file)
  const output = await runGit(repo, args, { timeoutMs: SLOW_GIT_MS, input: contents })
  return { path: file, rev, ...parseBlame(output) }
}

/** One page of commits (newest first); one extra commit is read to learn whether more follow. */
export const readFileHistory = async (
  repo: string,
  file: string,
  rev: string | null,
  skip = 0,
  limit = 100,
): Promise<FileHistory> => {
  assertPaths([file])
  const pageSize = Math.max(1, Math.min(limit, MAX_PAGE))
  const args = ['log', '--name-status', '--follow', '-M', `--format=${FILE_LOG_FORMAT}`]
  args.push(`--max-count=${pageSize + 1}`)
  if (skip > 0) args.push(`--skip=${Math.floor(skip)}`)
  args.push(rev ? assertRev(rev) : 'HEAD', '--', file)
  const found = parseFileLog(await runGit(repo, args, { timeoutMs: SLOW_GIT_MS }), file)
  return { commits: found.slice(0, pageSize), hasMore: found.length > pageSize }
}

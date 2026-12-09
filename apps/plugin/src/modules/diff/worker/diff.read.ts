// Read-only diff queries: one file, a commit, a range or a stash entry.
import type { DiffQuery, DiffResult } from '#src/modules/diff/diff.types.ts'
import { assertPaths, assertRev, assertStash } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'

const MAX_DIFF_BYTES = 768 * 1024

/** The byte limit: a cut multi-byte character decodes to U+FFFD, hence the small allowance. */
const isTruncated = (out: string): boolean => Buffer.byteLength(out, 'utf8') >= MAX_DIFF_BYTES - 3

const diffArgs = (q: DiffQuery): { args: string[]; ok: number[] } => {
  const path = q.path ?? ''
  // No path: the whole range (a branch against its base); only between two commits.
  if (!path && !q.hash) throw new GitError('No file to show')
  const paths = !path
    ? []
    : assertPaths(q.oldPath && q.oldPath !== path ? [q.oldPath, path] : [path])
  if (q.hash) {
    const hash = assertRev(q.hash)
    return q.parent
      ? {
          args: ['diff', '-M', '--no-ext-diff', assertRev(q.parent), hash, '--', ...paths],
          ok: [0],
        }
      : { args: ['show', '--format=', '--no-ext-diff', hash, '--', ...paths], ok: [0] }
  }
  if (q.untracked)
    return { args: ['diff', '--no-index', '--no-ext-diff', '--', '/dev/null', path], ok: [0, 1] }
  return {
    args: ['diff', '-M', '--no-ext-diff', ...(q.staged ? ['--cached'] : []), '--', ...paths],
    ok: [0],
  }
}

export const diff = async (repo: string, q: DiffQuery): Promise<DiffResult> => {
  if (q.stash) {
    // A whole stash entry, untracked files included (git 2.32+; older git shows the tracked part).
    const ref = assertStash(q.stash)
    const base = ['stash', 'show', '-p', '-M', '--no-ext-diff', '--no-color']
    const out = await runGit(repo, [...base, '--include-untracked', ref], {
      maxBytes: MAX_DIFF_BYTES,
    }).catch(() => runGit(repo, [...base, ref], { maxBytes: MAX_DIFF_BYTES }))
    return { diff: out, truncated: isTruncated(out), binary: null }
  }
  const { args, ok } = diffArgs(q)
  const out = await runGit(repo, args, { okExitCodes: ok, maxBytes: MAX_DIFF_BYTES })
  let binary: DiffResult['binary'] = null
  if (/^Binary files .* differ$/m.test(out)) {
    // git only says "differ"; --stat gives the sizes ("Bin 2048 -> 2100 bytes").
    const stat = await runGit(repo, [args[0], '--stat=1000', ...args.slice(1)], {
      okExitCodes: ok,
    }).catch(() => '')
    const m = /\bBin (\d+) -> (\d+) bytes/.exec(stat)
    if (m) binary = { oldSize: Number(m[1]), newSize: Number(m[2]) }
  }
  return { diff: out, truncated: isTruncated(out), binary }
}

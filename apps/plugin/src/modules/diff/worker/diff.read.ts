// Read-only diff queries: one file, a commit, a range between two commits, or a stash entry.
import type { DiffQuery, DiffResult } from '#src/modules/diff/diff.types.ts'
import { assertPaths, assertRev, assertStash } from '../../../core/worker/git-guards.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'

const OUTPUT_CAP = 768 * 1024
const SKIP_EXTERNAL_DIFF = '--no-ext-diff'

/** A command line together with the exit codes that still mean "here is the diff". */
type DiffPlan = { cmd: string[]; okCodes: number[] }

/**
 * git stops at the byte cap, and a multi-byte character cut in half decodes to U+FFFD (three bytes),
 * so output within three bytes of the cap counts as cut.
 */
const reachedCap = (text: string): boolean => Buffer.byteLength(text, 'utf8') >= OUTPUT_CAP - 3

const hasBinaryNotice = (text: string): boolean => /^Binary files .* differ$/m.test(text)

/** Pathspecs of the query, validated: the new path, plus the old one when the file was renamed. */
const pathspecs = (q: DiffQuery): string[] => {
  const { path, oldPath } = q
  if (!path) return []
  return assertPaths(oldPath && oldPath !== path ? [oldPath, path] : [path])
}

const planFor = (q: DiffQuery): DiffPlan => {
  // Without a path the whole range is wanted, which only makes sense between two commits.
  if (!q.path && !q.hash) throw new GitError('No file to show')
  const specs = pathspecs(q)
  const tail = ['--', ...specs]

  if (q.hash) {
    const tip = assertRev(q.hash)
    const cmd = q.parent
      ? ['diff', '--find-renames', SKIP_EXTERNAL_DIFF, assertRev(q.parent), tip, ...tail]
      : ['show', '--format=', SKIP_EXTERNAL_DIFF, tip, ...tail]
    return { cmd, okCodes: [0] }
  }
  if (q.untracked) {
    // A new file has nothing to compare with: diff it against the empty device (exit 1 = differs).
    return {
      cmd: ['diff', '--no-index', SKIP_EXTERNAL_DIFF, '--', '/dev/null', String(q.path)],
      okCodes: [0, 1],
    }
  }
  const index = q.staged ? ['--cached'] : []
  return { cmd: ['diff', '--find-renames', SKIP_EXTERNAL_DIFF, ...index, ...tail], okCodes: [0] }
}

/** A whole stash entry. Untracked files need git 2.32+; older git falls back to the tracked part. */
const readStashEntry = async (repo: string, entry: string): Promise<string> => {
  const show = (withUntracked: boolean): Promise<string> =>
    runGit(
      repo,
      [
        'stash',
        'show',
        '--patch',
        '--find-renames',
        SKIP_EXTERNAL_DIFF,
        '--no-color',
        ...(withUntracked ? ['--include-untracked'] : []),
        entry,
      ],
      { maxBytes: OUTPUT_CAP },
    )
  try {
    return await show(true)
  } catch {
    return show(false)
  }
}

/** git prints only "differ" for binary files; the --stat form adds sizes ("Bin 2048 -> 2100 bytes"). */
const readBinarySizes = async (repo: string, plan: DiffPlan): Promise<DiffResult['binary']> => {
  const [verb, ...rest] = plan.cmd
  const summary = await runGit(repo, [verb, '--stat=1000', ...rest], {
    okExitCodes: plan.okCodes,
  }).catch(() => '')
  const sizes = /\bBin\s+(\d+)\s+->\s+(\d+)\s+bytes/.exec(summary)
  return sizes ? { oldSize: Number(sizes[1]), newSize: Number(sizes[2]) } : null
}

export const diff = async (repo: string, q: DiffQuery): Promise<DiffResult> => {
  if (q.stash) {
    const text = await readStashEntry(repo, assertStash(q.stash))
    return { diff: text, truncated: reachedCap(text), binary: null }
  }
  const plan = planFor(q)
  const text = await runGit(repo, plan.cmd, { okExitCodes: plan.okCodes, maxBytes: OUTPUT_CAP })
  const binary = hasBinaryNotice(text) ? await readBinarySizes(repo, plan) : null
  return { diff: text, truncated: reachedCap(text), binary }
}

// Conflicts for the merge editor: what is in conflict, the three versions of a file, and writing a
// resolution. Files go through git, so it also works for repositories git reaches inside WSL.
import { stat } from 'node:fs/promises'
import type {
  ConflictData,
  ConflictInfo,
  WholeReason,
} from '#src/modules/conflicts/conflicts.types.ts'
import type { Operation, Side } from '#src/core/shared/git.types.ts'
import { assertPaths } from '../../../core/worker/git-guards.ts'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { GitError, hostPath, runGit, runGitBuffer } from '../../../core/worker/git-runner.ts'

/** Larger stages are offered as whole-file Yours/Theirs only. */
export const MAX_MERGE_BYTES = 1024 * 1024

const TYPES: Record<string, string> = {
  UU: 'both modified',
  AA: 'both added',
  AU: 'added by you',
  UA: 'added by them',
  DU: 'deleted by you',
  UD: 'deleted by them',
  DD: 'both deleted',
}

export const conflictType = (code: string): string => TYPES[code] ?? 'conflict'

type Markers = {
  merge: boolean
  rebaseMerge: boolean
  rebaseApply: boolean
  applying: boolean
  cherryPick: boolean
  revert: boolean
}

export const pickOperation = ({
  merge,
  rebaseMerge,
  rebaseApply,
  applying,
  cherryPick,
  revert,
}: Markers): Operation | null => {
  const rebase = rebaseMerge || (rebaseApply && !applying)
  const am = rebaseApply && applying
  return merge
    ? 'merge'
    : am
      ? 'am'
      : rebase
        ? 'rebase'
        : cherryPick
          ? 'cherry-pick'
          : revert
            ? 'revert'
            : null
}

/** Git's marker files while an operation is stopped, in the order operationInProgress reads them. */
const MARKERS = [
  'HEAD',
  'MERGE_HEAD',
  'rebase-merge',
  'rebase-apply',
  'rebase-apply/applying',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
]

/** The same answer through git alone, for hosts that cannot see the repository's files. */
const operationViaGit = async (repo: string): Promise<Operation | null> => {
  const verify = (ref: string) =>
    runGit(repo, ['rev-parse', '-q', '--verify', ref], { okExitCodes: [0, 1, 128] }).then(
      (o) => o.trim().length > 0,
      () => false,
    )
  // git keeps REBASE_HEAD after a finished rebase, so only the folder proves one is running.
  const exists = async (name: string): Promise<boolean> => {
    try {
      const p = (await runGit(repo, ['rev-parse', '--git-path', name])).trim()
      await runGit(repo, ['-C', p, 'version'])
      return true
    } catch {
      return false
    }
  }
  const applying = runGit(repo, ['rev-parse', '--git-path', 'rebase-apply/applying']).then(
    (p) =>
      runGit(repo, ['hash-object', '--', p.trim()]).then(
        () => true,
        () => false,
      ),
    () => false,
  )
  const [merge, rebaseMerge, rebaseApply, isApplying, cherryPick, revert] = await Promise.all([
    verify('MERGE_HEAD'),
    exists('rebase-merge'),
    exists('rebase-apply'),
    applying,
    verify('CHERRY_PICK_HEAD'),
    verify('REVERT_HEAD'),
  ])
  return pickOperation({
    merge,
    rebaseMerge,
    rebaseApply,
    applying: isApplying,
    cherryPick,
    revert,
  })
}

/** Which operation is stopped: one git call for where the marker files are, then a look at them. */
export const operationInProgress = async (repo: string): Promise<Operation | null> => {
  try {
    const paths = (await runGit(repo, ['rev-parse', ...MARKERS.flatMap((m) => ['--git-path', m])]))
      .split('\n')
      .filter(Boolean)
    if (paths.length === MARKERS.length) {
      const has = await Promise.all(
        paths.map((p) =>
          stat(hostPath(repo, p)).then(
            () => true,
            () => false,
          ),
        ),
      )
      // HEAD always exists: when the host cannot see it, ask git instead.
      if (has[0]) {
        const [, merge, rebaseMerge, rebaseApply, applying, cherryPick, revert] = has
        return pickOperation({ merge, rebaseMerge, rebaseApply, applying, cherryPick, revert })
      }
    }
  } catch {
    // fall through to git
  }
  return operationViaGit(repo)
}

const refName = async (repo: string, rev: string): Promise<string> => {
  const name = (
    await runGit(repo, ['name-rev', '--name-only', '--exclude=refs/tags/*', rev], {
      okExitCodes: [0, 128],
    }).catch(() => '')
  ).trim()
  if (name && name !== 'undefined' && !/[~^]/.test(name)) return name.replace(/^remotes\//, '')
  return (await runGit(repo, ['rev-parse', '--short', rev]).catch(() => rev)).trim()
}

const oneLine = async (repo: string, rev: string): Promise<string> =>
  (await runGit(repo, ['log', '-1', '--format=%h %s', rev, '--'])).trim()

const currentBranch = async (repo: string): Promise<string> => {
  const b = (
    await runGit(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], { okExitCodes: [0, 1] })
  ).trim()
  return b || (await runGit(repo, ['rev-parse', '--short', 'HEAD'])).trim()
}

/** Labels for the two sides. In a rebase git's "ours" is the upstream and "theirs" is your commit. */
const sideLabels = async (repo: string, op: Operation | null): Promise<[string, string]> => {
  if (op === 'merge') return [await currentBranch(repo), await refName(repo, 'MERGE_HEAD')]
  if (op === 'rebase')
    return [
      `Upstream: ${await refName(repo, 'HEAD')}`,
      `Your commit: ${await oneLine(repo, 'REBASE_HEAD')}`,
    ]
  if (op === 'am') return [await currentBranch(repo), 'Patch being applied']
  if (op === 'cherry-pick')
    return [await currentBranch(repo), `Cherry-pick: ${await oneLine(repo, 'CHERRY_PICK_HEAD')}`]
  if (op === 'revert')
    return [await currentBranch(repo), `Revert of ${await oneLine(repo, 'REVERT_HEAD')}`]
  // A stash pop, a squash merge or an applied patch: git does not say which.
  return ['Your files', 'Incoming changes']
}

export const conflictInfo = async (repo: string): Promise<ConflictInfo> => {
  const [op, out] = await Promise.all([
    operationInProgress(repo),
    runGit(repo, ['status', '--porcelain=v2', '-z', '--untracked-files=no']),
  ])
  const files = parseStatus(out)
    .files.filter((f) => f.kind === 'conflict')
    .map((f) => ({
      path: f.path,
      code: f.index + f.worktree,
      type: conflictType(f.index + f.worktree),
    }))
  const [oursLabel, theirsLabel] =
    files.length || op ? await sideLabels(repo, op) : ['Your files', 'Incoming changes']
  return { op, oursLabel, theirsLabel, files }
}

type Stage = { mode: string; sha: string }

/** Index stages of an unmerged path: 1 base, 2 ours, 3 theirs. */
const stages = async (repo: string, path: string): Promise<Record<number, Stage>> => {
  const st: Record<number, Stage> = {}
  for (const rec of (await runGit(repo, ['ls-files', '-u', '-z', '--', path])).split('\0')) {
    const m = /^(\d+) ([0-9a-f]+) ([123])\t/.exec(rec)
    if (m) st[Number(m[3])] = { mode: m[1], sha: m[2] }
  }
  return st
}

const isText = (buf: Buffer): boolean =>
  !buf.subarray(0, 8000).includes(0) && Buffer.from(buf.toString('utf8'), 'utf8').equals(buf)

const readBlob = (repo: string, s: Stage | undefined): Promise<Buffer | null> =>
  s
    ? runGitBuffer(repo, ['cat-file', 'blob', s.sha], { maxBytes: MAX_MERGE_BYTES + 1 })
    : Promise.resolve(null)

/** The three versions of a conflicted file as git stores them; `whole` says why only a whole side fits. */
export const readConflict = async (repo: string, path: string): Promise<ConflictData> => {
  assertPaths([path])
  const st = await stages(repo, path)
  if (!st[1] && !st[2] && !st[3]) throw new GitError(`${path} is not in conflict`)
  const [base, ours, theirs] = await Promise.all([
    readBlob(repo, st[1]),
    readBlob(repo, st[2]),
    readBlob(repo, st[3]),
  ])
  const present = [base, ours, theirs].filter((b): b is Buffer => !!b)
  let whole: WholeReason = false
  if (!ours || !theirs) whole = 'structural'
  else if (present.some((b) => b.length > MAX_MERGE_BYTES)) whole = 'large'
  else if (!present.every(isText)) whole = 'binary'

  let current: string | null = null
  if (!whole) {
    // The working file in index form (clean filters applied): spots edits made after the conflict.
    try {
      const sha = (await runGit(repo, ['hash-object', '-w', '--', path])).trim()
      const buf = await runGitBuffer(repo, ['cat-file', 'blob', sha], {
        maxBytes: MAX_MERGE_BYTES + 1,
      })
      current = isText(buf) ? buf.toString('utf8') : null
    } catch {
      current = null
    }
  }
  const text = (b: Buffer | null): string | null => (whole ? null : (b?.toString('utf8') ?? ''))
  return {
    path,
    base: text(base),
    ours: text(ours),
    theirs: text(theirs),
    current,
    whole,
    deleted: !st[2] && !st[3] ? 'both' : !st[2] ? 'ours' : !st[3] ? 'theirs' : null,
    mode: (st[2] ?? st[3] ?? st[1]).mode,
  }
}

/**
 * Stores the resolved text: a blob written with no filters (it is in index form), staged at stage 0,
 * then checked out so git's own line-ending conversion writes the working file.
 */
export const writeResolved = async (
  repo: string,
  path: string,
  content: unknown,
): Promise<string> => {
  assertPaths([path])
  if (typeof content !== 'string') throw new GitError('Missing content')
  const st = await stages(repo, path)
  // A stale editor (resolved elsewhere, another repository) must not overwrite a file not in conflict.
  if (!st[1] && !st[2] && !st[3]) throw new GitError(`${path} is no longer in conflict`)
  const mode = (st[2] ?? st[3])?.mode ?? '100644'
  const sha = (
    await runGit(repo, ['hash-object', '-w', '--stdin', '--no-filters'], { input: content })
  ).trim()
  await runGit(repo, ['update-index', '--add', '--cacheinfo', `${mode},${sha},${path}`])
  await runGit(repo, ['checkout-index', '-f', '--', path])
  return ''
}

/** Resolves whole files with one side; when that side deleted the file, the file is removed. */
export const resolveSide = async (repo: string, paths: unknown, side: Side): Promise<string> => {
  if (side !== 'ours' && side !== 'theirs') throw new GitError('Invalid side')
  for (const path of assertPaths(paths)) {
    const st = await stages(repo, path)
    if (!st[side === 'ours' ? 2 : 3]) {
      await runGit(repo, ['rm', '-q', '-f', '--ignore-unmatch', '--', path])
    } else {
      await runGit(repo, ['checkout', `--${side}`, '--', path])
      await runGit(repo, ['add', '--', path])
    }
  }
  return ''
}

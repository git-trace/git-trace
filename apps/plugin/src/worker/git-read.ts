// Read-only git queries the panel asks for. Each returns plain JSON for orca.plugin.request.
import type {
  Branches,
  CommitDetails,
  DiffQuery,
  DiffResult,
  LogPage,
  LogQuery,
  RepoStatus,
  Stash,
} from '#src/shared/git.types.ts'
import { operationInProgress } from './conflicts.ts'
import { assertPaths, assertRev, assertStash } from './git-guards.ts'
import {
  DETAILS_FORMAT,
  LOG_FORMAT,
  REF_FORMAT,
  STASH_FORMAT,
  parseDetails,
  parseLog,
  parseNameStatus,
  parseNumstat,
  parseRefs,
  parseStashes,
  parseStatus,
} from './git-parse.ts'
import { GitError, runGit } from './git-runner.ts'

const MAX_DIFF_BYTES = 768 * 1024

export const remoteNames = async (repo: string): Promise<string[]> =>
  (await runGit(repo, ['remote'])).split('\n').filter(Boolean)

export const branches = async (repo: string): Promise<Branches> => {
  const [refsOut, headOut, remotesOut] = await Promise.all([
    runGit(repo, [
      'for-each-ref',
      `--format=${REF_FORMAT}`,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]),
    runGit(repo, ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD'], { okExitCodes: [0, 128] }),
    remoteNames(repo).catch(() => null),
  ])
  const known = remotesOut ?? []
  const refs = parseRefs(refsOut, known)
  const [sha, abbrev] = headOut.trim().split('\n')
  return {
    head: {
      branch: abbrev && abbrev !== 'HEAD' ? abbrev : null,
      sha: sha && /^[0-9a-f]{7,}$/.test(sha) ? sha : null,
    },
    ...refs,
    remotesList: remotesOut ?? [...new Set(refs.remotes.map((r) => r.remote))],
  }
}

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : fallback
}

export const log = async (repo: string, q: LogQuery): Promise<LogPage> => {
  const limit = clampInt(q.limit, 1, 5000, 300)
  const skip = clampInt(q.skip, 0, Number.MAX_SAFE_INTEGER, 0)
  const text = (q.text ?? '').trim()
  // A hash: show that commit if it exists, else search messages for the text.
  if (text && /^[0-9a-f]{4,40}$/i.test(text) && skip === 0) {
    const one = await runGit(repo, [
      'log',
      '--decorate=full',
      `--format=${LOG_FORMAT}`,
      '-n',
      '1',
      `${text}^{commit}`,
      '--',
    ]).then(parseLog, () => [])
    if (one.length) return { commits: one, hasMore: false }
  }
  const args = [
    'log',
    '--date-order',
    '--decorate=full',
    `--format=${LOG_FORMAT}`,
    '-n',
    String(limit + 1),
  ]
  if (skip) args.push(`--skip=${skip}`)
  // Literal text: an author such as "dependabot[bot]" is not a regex.
  if (q.author) args.push('--fixed-strings', `--author=${q.author}`)
  if (q.since) args.push(`--since=${q.since}`)
  if (text) args.push('-i', '--fixed-strings', `--grep=${text}`)
  if (!q.ref || q.ref === 'all') args.push('--branches', '--remotes', '--tags', 'HEAD')
  else args.push(assertRev(q.ref))
  args.push('--')
  if (q.path) args.push(...assertPaths([q.path]))
  const commits = parseLog(await runGit(repo, args, { okExitCodes: [0, 128] }))
  return { commits: commits.slice(0, limit), hasMore: commits.length > limit }
}

/** Authors of recent commits, most active first. */
export const authors = async (repo: string): Promise<string[]> => {
  const out = await runGit(repo, ['log', '--branches', '--remotes', '--format=%an', '-n', '3000'], {
    okExitCodes: [0, 128],
  })
  const counts = new Map<string, number>()
  for (const name of out.split('\n')) if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
}

export const commitDetails = async (repo: string, hash: string): Promise<CommitDetails> => {
  const details = parseDetails(
    await runGit(repo, [
      'show',
      '-s',
      '--decorate=full',
      `--format=${DETAILS_FORMAT}`,
      assertRev(hash),
      '--',
    ]),
  )
  const first = details.parents[0]
  const changes = (mode: string): Promise<string> =>
    first
      ? runGit(repo, ['diff', mode, '-z', '-M', first, details.hash, '--'])
      : runGit(repo, [
          'diff-tree',
          '--root',
          '--no-commit-id',
          '-r',
          '-M',
          mode,
          '-z',
          details.hash,
        ])
  const [names, nums] = await Promise.all([changes('--name-status'), changes('--numstat')])
  const counts = parseNumstat(nums)
  return {
    ...details,
    files: parseNameStatus(names).map((f) => ({ ...f, ...counts.get(f.path) })),
  }
}

/** Branches that contain a commit. Slow on big repositories, so the panel asks only when shown. */
export const containedIn = async (repo: string, hash: string): Promise<string[]> => {
  const out = await runGit(
    repo,
    ['branch', '-a', '--contains', assertRev(hash), '--format=%(refname:short)'],
    { timeoutMs: 15_000 },
  )
  return out.split('\n').filter((b) => b && !b.endsWith('/HEAD'))
}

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

export const stashes = async (repo: string): Promise<Stash[]> =>
  parseStashes(
    await runGit(repo, ['stash', 'list', `--format=${STASH_FORMAT}`], { okExitCodes: [0, 128] }),
  )

export const status = async (repo: string): Promise<RepoStatus> => {
  const [out, inProgress] = await Promise.all([
    runGit(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    operationInProgress(repo),
  ])
  return { ...parseStatus(out), inProgress }
}

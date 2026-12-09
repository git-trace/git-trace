// Read-only queries for the commit log, authors, commit details and containing branches.
import type { CommitDetails, LogPage, LogQuery } from '#src/modules/log/log.types.ts'
import { assertPaths, assertRev } from '../../../core/worker/git-guards.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import {
  DETAILS_FORMAT,
  LOG_FORMAT,
  parseDetails,
  parseLog,
  parseNameStatus,
  parseNumstat,
} from './log.parse.ts'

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

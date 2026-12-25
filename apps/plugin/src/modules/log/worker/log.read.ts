// Read-only git queries behind the log tab: pages of commits, the author list, one commit's details
// and the branches that contain a commit.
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
import { fitInAnswer } from './page-fit.ts'

const DEFAULT_PAGE = 300
const MAX_PAGE = 5000
const AUTHOR_SAMPLE = 3000
// An empty repository (no HEAD yet) and an unknown revision both end in 128: that is "no commits".
const EXIT_OK_OR_EMPTY = [0, 128]
// A search by changed text diffs every commit it walks, so it may take longer than other reads; the
// panel waits up to two minutes for an answer.
const CONTENT_SEARCH_TIMEOUT_MS = 110_000
// Each tracked file a bare name matches becomes one argument of git log, so they are capped.
const MAX_NAMED_FILES = 100

/** A whole number from untrusted input, held within [low, high]; `otherwise` when it is not numeric. */
const wholeWithin = (raw: unknown, low: number, high: number, otherwise: number): number => {
  const n = Number(raw)
  if (!Number.isFinite(n)) return otherwise
  return Math.min(high, Math.max(low, Math.round(n)))
}

const LOOKS_LIKE_HASH = /^[0-9a-f]{4,40}$/i

/** The commit a hash-like search text names, or an empty list when there is no such commit. */
const findByHash = async (repo: string, text: string) => {
  try {
    const out = await runGit(repo, [
      'log',
      '--max-count=1',
      '--decorate=full',
      `--format=${LOG_FORMAT}`,
      `${text}^{commit}`,
      '--',
    ])
    return parseLog(out)
  } catch {
    return []
  }
}

const baseName = (file: string): string => file.slice(file.lastIndexOf('/') + 1)

/**
 * The pathspecs of a typed path. One with a slash is taken as written: a file or a folder from the
 * top of the repository. A bare name is also matched against the names of the tracked files, so
 * "log.read" finds src/log/log.read.ts; deleted files are found by their full path only.
 */
const pathspecsFor = async (repo: string, typed: string): Promise<string[]> => {
  const path = typed.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (path === '') return []
  if (path.includes('/')) return [path]
  const needle = path.toLowerCase()
  const tracked = (await runGit(repo, ['ls-files', '-z'])).split('\0')
  const named = tracked.filter((file) => baseName(file).toLowerCase().includes(needle))
  return [...new Set([path, ...named.slice(0, MAX_NAMED_FILES)])]
}

/** The revision arguments of a page: every branch, remote and tag plus HEAD, or the one chosen ref. */
const scopeArgs = (ref: string | undefined): string[] =>
  !ref || ref === 'all' ? ['--branches', '--remotes', '--tags', 'HEAD'] : [assertRev(ref)]

/**
 * A page of commits. It may hold fewer than asked for, when more would not fit in one answer; `hasMore`
 * then says to go on after the last one.
 */
export const log = async (repo: string, q: LogQuery): Promise<LogPage> => {
  const pageSize = wholeWithin(q.limit, 1, MAX_PAGE, DEFAULT_PAGE)
  const offset = wholeWithin(q.skip, 0, Number.MAX_SAFE_INTEGER, 0)
  const needle = (q.text ?? '').trim()
  const content = q.content ?? ''

  // A text that is a hash shows that commit when it exists; otherwise it is searched as a message.
  if (offset === 0 && LOOKS_LIKE_HASH.test(needle)) {
    const exact = await findByHash(repo, needle)
    if (exact.length > 0) return { commits: exact, hasMore: false }
  }

  // One more than the page asks for tells whether another page exists.
  const argv = [
    'log',
    '--decorate=full',
    '--date-order',
    `--format=${LOG_FORMAT}`,
    `--max-count=${pageSize + 1}`,
  ]
  if (offset > 0) argv.push(`--skip=${offset}`)
  // Searches are literal: an author like "dependabot[bot]" must not be read as a pattern.
  if (q.author) argv.push(`--author=${q.author}`, '--fixed-strings')
  if (q.since) argv.push(`--since=${q.since}`)
  if (needle) argv.push('--regexp-ignore-case', '--fixed-strings', `--grep=${needle}`)
  // Joined to its flag, the text is never read as an option of its own.
  if (content) argv.push(`-S${content}`)
  argv.push(...scopeArgs(q.ref), '--')
  if (q.path) argv.push(...assertPaths(await pathspecsFor(repo, q.path)))

  const found = parseLog(
    await runGit(repo, argv, {
      okExitCodes: EXIT_OK_OR_EMPTY,
      timeoutMs: content ? CONTENT_SEARCH_TIMEOUT_MS : undefined,
    }),
  )
  const commits = fitInAnswer(found.slice(0, pageSize))
  return { commits, hasMore: found.length > commits.length }
}

/** Names of the authors of recent commits, the one with the most commits first. */
export const authors = async (repo: string): Promise<string[]> => {
  const stdout = await runGit(
    repo,
    ['log', `--max-count=${AUTHOR_SAMPLE}`, '--format=%an', '--branches', '--remotes'],
    { okExitCodes: EXIT_OK_OR_EMPTY },
  )
  const commitsBy = new Map<string, number>()
  for (const name of stdout.split('\n').filter(Boolean)) {
    commitsBy.set(name, (commitsBy.get(name) ?? 0) + 1)
  }
  return Array.from(commitsBy)
    .sort(([, a], [, b]) => b - a)
    .map(([name]) => name)
}

/** The diff of a commit against its first parent; a root commit is compared with the empty tree. */
const diffOfCommit = (
  repo: string,
  hash: string,
  firstParent: string | undefined,
  report: '--name-status' | '--numstat',
): Promise<string> =>
  firstParent
    ? runGit(repo, ['diff', '-M', '-z', report, firstParent, hash, '--'])
    : runGit(repo, ['diff-tree', '-r', '--root', '--no-commit-id', '-M', '-z', report, hash])

export const commitDetails = async (repo: string, hash: string): Promise<CommitDetails> => {
  const shown = await runGit(repo, [
    'show',
    '--no-patch',
    `--format=${DETAILS_FORMAT}`,
    '--decorate=full',
    assertRev(hash),
    '--',
  ])
  const head = parseDetails(shown)
  const parent = head.parents[0]
  const [nameStatus, numstat] = await Promise.all([
    diffOfCommit(repo, head.hash, parent, '--name-status'),
    diffOfCommit(repo, head.hash, parent, '--numstat'),
  ])
  const lineCounts = parseNumstat(numstat)
  const files = parseNameStatus(nameStatus).map((file) => ({
    ...file,
    ...lineCounts.get(file.path),
  }))
  return { ...head, files }
}

/** Branches that contain a commit. Slow on big repositories, so the panel asks only when it shows them. */
export const containedIn = async (repo: string, hash: string): Promise<string[]> => {
  const listing = await runGit(
    repo,
    ['branch', '--all', '--format=%(refname:short)', '--contains', assertRev(hash)],
    { timeoutMs: 15_000 },
  )
  return listing.split('\n').filter((name) => name !== '' && !name.endsWith('/HEAD'))
}

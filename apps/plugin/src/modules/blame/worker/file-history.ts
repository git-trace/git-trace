// One file through time: who last changed each line (blame), and every commit that changed it,
// following renames (history).
import type {
  Blame,
  BlameCommit,
  BlameLine,
  FileCommit,
  FileHistory,
} from '#src/modules/blame/blame.types.ts'
import { assertPaths, assertRev } from '../../../core/worker/git-guards.ts'
import { FS, RS } from '../../../core/worker/git-format.ts'
import { parseDecoration } from '../../log/worker/log.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

const HEADER = /^([0-9a-f]{40,64}) (\d+) \d+/

/** `git blame --porcelain`: a header per line, commit details the first time a commit shows up. */
export const parseBlame = (out: string): { commits: BlameCommit[]; lines: BlameLine[] } => {
  const commits: BlameCommit[] = []
  const lines: BlameLine[] = []
  const index = new Map<string, number>()
  let cur = -1
  let orig = 0
  for (const line of out.split('\n')) {
    if (line.startsWith('\t')) {
      lines.push({ c: cur, line: orig, text: line.slice(1) })
      continue
    }
    const m = HEADER.exec(line)
    if (m) {
      orig = Number(m[2])
      let i = index.get(m[1])
      if (i === undefined) {
        const empty = { author: '', email: '', time: 0, summary: '', path: '', previous: null }
        i = commits.push({ hash: m[1], ...empty }) - 1
        index.set(m[1], i)
      }
      cur = i
      continue
    }
    const c = commits[cur]
    if (!c) continue
    const sp = line.indexOf(' ')
    const key = sp < 0 ? line : line.slice(0, sp)
    const value = sp < 0 ? '' : line.slice(sp + 1)
    if (key === 'author') c.author = value
    else if (key === 'author-mail') c.email = value.replace(/^<|>$/g, '')
    else if (key === 'author-time') c.time = Number(value) * 1000
    else if (key === 'summary') c.summary = value
    else if (key === 'filename') c.path = value
    else if (key === 'previous') {
      const s = value.indexOf(' ')
      if (s > 0) c.previous = { hash: value.slice(0, s), path: value.slice(s + 1) }
    }
  }
  return { commits, lines }
}

export const FILE_LOG_FORMAT =
  '%x1e' + ['%H', '%P', '%an', '%ae', '%at', '%D', '%s'].join('%x1f') + '%x1f'

/** `git log --follow --name-status` with FILE_LOG_FORMAT; current: the path asked for. */
export const parseFileLog = (out: string, current: string): FileCommit[] => {
  const commits: FileCommit[] = []
  let known = current
  for (const rec of out.split(RS)) {
    const [hash, parents, author, email, time, deco, subject, rest = ''] = rec.split(FS)
    if (!hash || hash.length < 7) continue
    const change = rest.split('\n').find((l) => l.includes('\t'))
    const parts = change ? change.split('\t') : []
    const status = parts[0]?.[0] ?? 'M'
    const renamed = (status === 'R' || status === 'C') && parts.length > 2
    const path = (renamed ? parts[2] : parts[1]) || known
    const oldPath = renamed ? parts[1] : undefined
    // Older commits name the file by its old name.
    known = oldPath && status === 'R' ? oldPath : path
    commits.push({
      hash,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      author,
      email,
      time: Number(time) * 1000,
      refs: parseDecoration(deco ?? ''),
      subject: subject ?? '',
      status,
      path,
      ...(oldPath ? { oldPath } : {}),
    })
  }
  return commits
}

/** rev null blames the working tree, uncommitted lines included. */
export const readBlame = async (repo: string, file: string, rev: string | null): Promise<Blame> => {
  assertPaths([file])
  const args = ['blame', '--porcelain']
  if (rev) args.push(assertRev(rev))
  const out = await runGit(repo, [...args, '--', file], { timeoutMs: 90_000 })
  return { path: file, rev, ...parseBlame(out) }
}

export const readFileHistory = async (
  repo: string,
  file: string,
  rev: string | null,
  skip = 0,
  limit = 100,
): Promise<FileHistory> => {
  assertPaths([file])
  const n = Math.max(1, Math.min(limit, 1000))
  const args = [
    'log',
    '--follow',
    '-M',
    `--format=${FILE_LOG_FORMAT}`,
    '--name-status',
    '-n',
    String(n + 1),
  ]
  if (skip > 0) args.push(`--skip=${Math.floor(skip)}`)
  args.push(rev ? assertRev(rev) : 'HEAD', '--', file)
  const commits = parseFileLog(await runGit(repo, args, { timeoutMs: 90_000 }), file)
  return { commits: commits.slice(0, n), hasMore: commits.length > n }
}

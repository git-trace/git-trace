// Parsers for the log: commit decorations, log records, commit details, name-status and numstat.
import { FS, RS } from '../../../core/worker/git-format.ts'
import type { ChangedFile, Commit, Ref } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'

/** "HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1" (from --decorate=full). */
export const parseDecoration = (decoration: string): Ref[] => {
  const refs: Ref[] = []
  for (const raw of decoration ? decoration.split(', ') : []) {
    let part = raw.trim()
    if (!part) continue
    let current = false
    if (part.startsWith('HEAD -> ')) {
      current = true
      part = part.slice('HEAD -> '.length)
    } else if (part === 'HEAD') {
      refs.push({ type: 'head', name: 'HEAD' })
      continue
    }
    if (part.startsWith('tag: ')) part = part.slice(5)
    if (part.startsWith('refs/heads/')) refs.push({ type: 'local', name: part.slice(11), current })
    else if (part.startsWith('refs/remotes/')) {
      const name = part.slice(13)
      if (!name.endsWith('/HEAD')) refs.push({ type: 'remote', name })
    } else if (part.startsWith('refs/tags/')) refs.push({ type: 'tag', name: part.slice(10) })
    else refs.push({ type: 'other', name: part })
  }
  return refs
}

export const LOG_FORMAT = ['%H', '%P', '%an', '%ae', '%at', '%D', '%s'].join('%x1f') + '%x1e'

export const parseLog = (out: string): Commit[] => {
  const commits: Commit[] = []
  for (const raw of out.split(RS)) {
    const rec = raw.replace(/^\n+/, '')
    if (!rec) continue
    const [hash, parents, author, email, time, deco, subject] = rec.split(FS)
    if (!hash || hash.length < 7) continue
    commits.push({
      hash,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      author,
      email,
      time: Number(time) * 1000,
      refs: parseDecoration(deco ?? ''),
      subject: subject ?? '',
    })
  }
  return commits
}

export const DETAILS_FORMAT = [
  '%H',
  '%P',
  '%an',
  '%ae',
  '%at',
  '%cn',
  '%ce',
  '%ct',
  '%D',
  '%B',
].join('%x1f')

export const parseDetails = (out: string): Omit<CommitDetails, 'files'> => {
  const [hash, parents, author, email, time, committer, committerEmail, ctime, deco, ...body] =
    out.split(FS)
  return {
    hash: hash.trim(),
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    author,
    email,
    time: Number(time) * 1000,
    committer,
    committerEmail,
    commitTime: Number(ctime) * 1000,
    refs: parseDecoration(deco ?? ''),
    message: body.join(FS).replace(/\s+$/, ''),
  }
}

/** `--name-status -z`: "M\0path\0R100\0old\0new\0". */
export const parseNameStatus = (out: string): ChangedFile[] => {
  const parts = out.split('\0')
  const files: ChangedFile[] = []
  for (let i = 0; i < parts.length;) {
    const status = parts[i++]
    if (!status) continue
    const letter = status[0]
    if (letter === 'R' || letter === 'C') {
      const oldPath = parts[i++]
      files.push({ status: letter, path: parts[i++], oldPath })
    } else files.push({ status: letter, path: parts[i++] })
  }
  return files
}

/**
 * `git diff --numstat -z`: "add\tdel\tpath\0", or for a rename "add\tdel\t\0old\0new\0". Keyed by the
 * new path; "-" counts (a binary file) become null.
 */
export const parseNumstat = (
  out: string,
): Map<string, { add: number | null; del: number | null }> => {
  const parts = out.split('\0')
  const counts = new Map<string, { add: number | null; del: number | null }>()
  for (let i = 0; i < parts.length;) {
    const rec = parts[i++]
    if (!rec) continue
    const [a, d, inline] = rec.split('\t')
    const path = inline || (i++, parts[i++])
    const num = (s: string): number | null => (s === '-' ? null : Number(s))
    if (path) counts.set(path, { add: num(a), del: num(d) })
  }
  return counts
}

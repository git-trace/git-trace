// Parsers for git's machine-readable output. Pure: the tests feed them recorded output.
import type {
  Branches,
  ChangedFile,
  Commit,
  CommitDetails,
  LocalBranch,
  Ref,
  RemoteBranch,
  RepoStatus,
  Stash,
  StatusFile,
  Tag,
} from '#src/shared/git.types.ts'

/** Field and record separators used in every --format string. */
export const FS = '\x1f'
export const RS = '\x1e'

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

export const REF_FORMAT = [
  '%(refname)',
  '%(objectname)',
  '%(upstream:short)',
  '%(upstream:track,nobracket)',
  '%(HEAD)',
  '%(committerdate:unix)',
  '%(contents:subject)',
].join('%1f')

/** "ahead 2, behind 3" | "gone" | "" */
export const parseTrack = (track: string): { ahead: number; behind: number; gone: boolean } => ({
  ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
  behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
  gone: track.trim() === 'gone',
})

/** Splits "remote/branch" on the longest known remote name, so a remote called "team/a" works. */
export const splitRemoteName = (
  name: string,
  remotes: string[] = [],
): { remote: string; branch: string } => {
  const remote = remotes
    .filter((r) => name.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0]
  if (remote) return { remote, branch: name.slice(remote.length + 1) }
  const slash = name.indexOf('/')
  return slash > 0
    ? { remote: name.slice(0, slash), branch: name.slice(slash + 1) }
    : { remote: name, branch: name }
}

/** Output of `git for-each-ref --format=REF_FORMAT`. */
export const parseRefs = (
  out: string,
  remoteNames: string[] = [],
): Omit<Branches, 'head' | 'remotesList'> => {
  const locals: LocalBranch[] = []
  const remotes: RemoteBranch[] = []
  const tags: Tag[] = []
  for (const line of out.split('\n')) {
    if (!line) continue
    const [ref, sha, upstream, track, head, date, subject] = line.split(FS)
    if (ref.startsWith('refs/heads/')) {
      locals.push({
        name: ref.slice(11),
        sha,
        upstream: upstream || null,
        ...parseTrack(track || ''),
        current: head === '*',
        date: Number(date) || 0,
        subject: subject ?? '',
      })
    } else if (ref.startsWith('refs/remotes/')) {
      const name = ref.slice(13)
      if (name.endsWith('/HEAD')) continue
      remotes.push({
        name,
        ...splitRemoteName(name, remoteNames),
        sha,
        date: Number(date) || 0,
        subject: subject ?? '',
      })
    } else if (ref.startsWith('refs/tags/')) {
      tags.push({ name: ref.slice(10), sha, date: Number(date) || 0 })
    }
  }
  return { locals, remotes, tags }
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

export type WorktreeEntry = {
  path: string
  head: string
  branch: string | null
  bare: boolean
  prunable: boolean
}

/** `git worktree list --porcelain`: one block of "key value" lines per worktree. */
export const parseWorktreeList = (out: string): WorktreeEntry[] =>
  out
    .split(/\n\s*\n/)
    .map((block) => {
      const e: WorktreeEntry = { path: '', head: '', branch: null, bare: false, prunable: false }
      for (const line of block.split('\n')) {
        const sp = line.indexOf(' ')
        const key = sp < 0 ? line : line.slice(0, sp)
        const value = sp < 0 ? '' : line.slice(sp + 1)
        if (key === 'worktree') e.path = value
        else if (key === 'HEAD') e.head = value
        else if (key === 'branch') e.branch = value.replace(/^refs\/heads\//, '')
        else if (key === 'bare') e.bare = true
        else if (key === 'prunable') e.prunable = true
      }
      return e
    })
    .filter((e) => e.path)

/** `git merge-tree --write-tree --name-only --no-messages`: the tree id, then conflicted paths. */
export const parseMergeTreeNames = (out: string): string[] => {
  const names: string[] = []
  for (const line of out.split('\n').slice(1)) {
    if (!line) break
    if (!names.includes(line)) names.push(line)
  }
  return names
}

/** `git status --porcelain=v2 --branch -z`, without the operation in progress. */
export const parseStatus = (out: string): Omit<RepoStatus, 'inProgress'> => {
  const parts = out.split('\0')
  const status: Omit<RepoStatus, 'inProgress'> = {
    branch: null,
    oid: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    files: [],
  }
  const files: StatusFile[] = status.files
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]
    if (!line) continue
    if (line.startsWith('# ')) {
      const [key, ...rest] = line.slice(2).split(' ')
      const value = rest.join(' ')
      if (key === 'branch.head') status.branch = value === '(detached)' ? null : value
      else if (key === 'branch.oid') status.oid = value === '(initial)' ? null : value
      else if (key === 'branch.upstream') status.upstream = value
      else if (key === 'branch.ab') {
        const m = /\+(\d+) -(\d+)/.exec(value)
        if (m) {
          status.ahead = Number(m[1])
          status.behind = Number(m[2])
        }
      }
      continue
    }
    const fields = line.split(' ')
    const xy = fields[1] ?? '..'
    // 1 XY sub mH mI mW hH hI path
    if (line.startsWith('1 '))
      files.push({
        path: fields.slice(8).join(' '),
        index: xy[0],
        worktree: xy[1],
        kind: 'changed',
      })
    // 2 XY sub mH mI mW hH hI Xscore path \0 origPath
    else if (line.startsWith('2 '))
      files.push({
        path: fields.slice(9).join(' '),
        oldPath: parts[++i],
        index: xy[0],
        worktree: xy[1],
        kind: 'changed',
      })
    // u XY sub m1 m2 m3 mW h1 h2 h3 path
    else if (line.startsWith('u '))
      files.push({
        path: fields.slice(10).join(' '),
        index: xy[0],
        worktree: xy[1],
        kind: 'conflict',
      })
    else if (line.startsWith('? '))
      files.push({ path: line.slice(2), index: '?', worktree: '?', kind: 'untracked' })
  }
  return status
}

export const STASH_FORMAT = '%gd%x1f%H%x1f%ct%x1f%gs%x1e'

export const parseStashes = (out: string): Stash[] =>
  out
    .split(RS)
    .map((rec) => rec.replace(/^\n/, ''))
    .filter(Boolean)
    .map((rec) => {
      const [ref, sha, date, message] = rec.split(FS)
      return { ref, sha, date: Number(date) || 0, message: message ?? '' }
    })

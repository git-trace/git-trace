// Parser for git status --porcelain=v2.
import type { RepoStatus, StatusFile } from '#src/modules/changes/changes.types.ts'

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

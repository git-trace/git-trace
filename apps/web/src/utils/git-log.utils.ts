// The repository's latest commits, read with git at build time for the history on the home page. The
// deploy workflow checks out enough history for them; with no git or no history the list is empty and
// the page shows only the visitor's own entry.
import { execFileSync } from 'node:child_process'

export interface RecentCommit {
  hash: string
  scope: string
  subject: string
}

const FIELD = '\x1f'

/** "feat(vscode): run …" gives the scope "vscode", "chore: …" the type "chore"; others stay whole. */
const splitSubject = (line: string): Omit<RecentCommit, 'hash'> => {
  const match = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.+)$/.exec(line)
  return match ? { scope: match[2] ?? match[1], subject: match[3] } : { scope: '', subject: line }
}

export const readRecentCommits = (count: number): RecentCommit[] => {
  try {
    const out = execFileSync('git', ['log', `-${count}`, '--no-merges', `--format=%h${FIELD}%s`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, subject] = line.split(FIELD)
        return { hash, ...splitSubject(subject) }
      })
  } catch {
    return []
  }
}

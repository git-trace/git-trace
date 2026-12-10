// What inline blame shows for one line: the commit that last changed it, the faint text after the
// line, the hover, and the tabs the hover's links open. Pure, so it is tested without VS Code.
import type { Blame, BlameCommit, BlameStub } from '#src/modules/blame/blame.types.ts'
import type { DiffStub } from '#src/modules/diff/diff.types.ts'

/** A file's blame and where it was read: the worktree root and the file's path inside it. */
export type FileBlame = { repo: string; path: string; blame: Blame }

/** What a hover link asks the extension to open. */
export type OpenRequest =
  { kind: 'diff'; stub: DiffStub; tag: string } | { kind: 'blame'; stub: BlameStub }

export type HoverLink = { label: string; uri: string }

const MAX_SUMMARY = 60

/** git blame gives lines nobody has committed yet an all-zero hash. */
export const isUncommitted = (hash: string): boolean => /^0+$/.test(hash)

/** The commit behind a 0-based editor line, or null past the blamed lines. */
export const commitAtLine = (blame: Blame, line: number): BlameCommit | null => {
  const entry = blame.lines[line]
  return entry ? (blame.commits[entry.c] ?? null) : null
}

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

/** "Dev, 3 days ago • shout beta"; age is the commit's relative time. */
export const inlineText = (commit: BlameCommit, age: string): string =>
  isUncommitted(commit.hash)
    ? 'You, Uncommitted changes'
    : `${commit.author}, ${age} • ${clip(commit.summary, MAX_SUMMARY)}`

/** Backslash-escapes markdown syntax, so names and subjects show as written. */
const plain = (text: string): string => text.replace(/[\\`*_{}[\]()#+\-.!<>|~]/g, '\\$&')

/** The file as the commit changed it; a rename is compared with the old name. */
const diffRequest = (file: FileBlame, commit: BlameCommit): OpenRequest => {
  const short = commit.hash.slice(0, 8)
  const before = commit.previous
  const oldPath = before && before.path !== commit.path ? before.path : null
  const status = !before ? 'A' : oldPath ? 'R' : 'M'
  const query = oldPath
    ? { hash: commit.hash, path: commit.path, oldPath }
    : { hash: commit.hash, path: commit.path }
  const stub: DiffStub = {
    v: 1,
    repo: file.repo,
    query,
    status,
    where: `${short} · ${commit.summary}`,
  }
  return { kind: 'diff', stub, tag: short }
}

const blameRequest = (file: FileBlame, mode: BlameStub['mode']): OpenRequest => ({
  kind: 'blame',
  stub: { v: 1, repo: file.repo, path: file.path, rev: null, mode },
})

/** The commit's diff (once there is a commit), then the file's blame and its history. */
export const hoverLinks = (
  file: FileBlame,
  commit: BlameCommit,
): { label: string; request: OpenRequest }[] => [
  ...(isUncommitted(commit.hash)
    ? []
    : [{ label: 'Open Diff', request: diffRequest(file, commit) }]),
  { label: 'Blame File', request: blameRequest(file, 'blame') },
  { label: 'File History', request: blameRequest(file, 'history') },
]

/**
 * A link that runs `command` with the request as its argument. Parentheses are encoded too: one
 * left unbalanced (a subject like "fix: odd )") would end the markdown link early.
 */
export const commandUri = (command: string, request: OpenRequest): string => {
  const args = encodeURIComponent(JSON.stringify([request])).replace(/[()]/g, (ch) =>
    ch === '(' ? '%28' : '%29',
  )
  return `command:${command}?${args}`
}

/** Author, when, subject and short hash, then the links; date and age describe commit.time. */
export const hoverMarkdown = (
  commit: BlameCommit,
  date: string,
  age: string,
  links: HoverLink[],
): string => {
  const row = links.map((link) => `[${link.label}](${link.uri})`).join(' · ')
  if (isUncommitted(commit.hash)) return `**You** · Uncommitted changes\n\n${row}`
  const email = commit.email ? ` ${plain(`<${commit.email}>`)}` : ''
  return [
    `**${plain(commit.author)}**${email} · ${plain(age)} (${plain(date)})`,
    plain(commit.summary),
    `\`${commit.hash.slice(0, 8)}\` · ${row}`,
  ].join('\n\n')
}

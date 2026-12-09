// Reads `git blame --porcelain`: one header per line, and the commit's details the first time it shows up.
import type { BlameCommit, BlameLine } from '#src/modules/blame/blame.types.ts'

/** "<40 or 64 hex> <line in the original file> <line in the final file> [group size]" */
const LINE_HEADER = /^([0-9a-f]{40,64}) (\d+) \d+/

const newCommit = (hash: string): BlameCommit => ({
  hash,
  author: '',
  email: '',
  time: 0,
  summary: '',
  path: '',
  previous: null,
})

/** Stores one "key value" detail line on its commit. Keys it does not know are ignored. */
const recordDetail = (commit: BlameCommit, entry: string): void => {
  const gap = entry.indexOf(' ')
  const key = gap < 0 ? entry : entry.slice(0, gap)
  const value = gap < 0 ? '' : entry.slice(gap + 1)
  switch (key) {
    case 'author':
      commit.author = value
      break
    case 'author-mail':
      commit.email = value.replace(/^<|>$/g, '')
      break
    case 'author-time':
      commit.time = Number(value) * 1000
      break
    case 'summary':
      commit.summary = value
      break
    case 'filename':
      commit.path = value
      break
    case 'previous': {
      const split = value.indexOf(' ')
      if (split > 0) commit.previous = { hash: value.slice(0, split), path: value.slice(split + 1) }
      break
    }
  }
}

export const parseBlame = (output: string): { commits: BlameCommit[]; lines: BlameLine[] } => {
  const commits: BlameCommit[] = []
  const lines: BlameLine[] = []
  const indexOf = new Map<string, number>()
  let owner = -1
  let originalLine = 0
  for (const entry of output.split('\n')) {
    if (entry.charAt(0) === '\t') {
      lines.push({ c: owner, line: originalLine, text: entry.slice(1) })
      continue
    }
    const header = LINE_HEADER.exec(entry)
    if (header) {
      const [, hash, original] = header
      originalLine = Number(original)
      if (!indexOf.has(hash)) indexOf.set(hash, commits.push(newCommit(hash)) - 1)
      owner = indexOf.get(hash) as number
    } else if (commits[owner]) {
      recordDetail(commits[owner], entry)
    }
  }
  return { commits, lines }
}

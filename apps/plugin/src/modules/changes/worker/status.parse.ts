// Turns the output of `git status --porcelain=v2 --branch -z` into a RepoStatus.
//
// The output is a list of NUL-terminated records. A record starting with "# " carries one branch
// header. Any other record describes a path and begins with a one-letter tag followed by
// space-separated fields; the path is always the last field and may itself contain spaces, so
// we count the fields in front of it instead of splitting the whole record.
import type { RepoStatus, StatusFile, StatusFileKind } from '#src/modules/changes/changes.types.ts'

type BranchInfo = Omit<RepoStatus, 'inProgress'>

/** How many fields precede the path for each tagged record, and what the record means. */
const ENTRY_SHAPES: Record<string, { lead: number; kind: StatusFileKind; hasOrigin?: boolean }> = {
  '1': { lead: 8, kind: 'changed' },
  // A rename or copy is followed by one more record holding the original path.
  '2': { lead: 9, kind: 'changed', hasOrigin: true },
  u: { lead: 10, kind: 'conflict' },
}

/** Splits off the first `count` space-separated fields; the remainder keeps its spaces. */
const takeFields = (record: string, count: number): { fields: string[]; rest: string } => {
  const fields: string[] = []
  let cursor = 0
  while (fields.length < count) {
    const gap = record.indexOf(' ', cursor)
    if (gap === -1) {
      fields.push(record.slice(cursor))
      cursor = record.length
      break
    }
    fields.push(record.slice(cursor, gap))
    cursor = gap + 1
  }
  return { fields, rest: record.slice(cursor) }
}

// Untracked files have no state letters; "?" on both sides is what the panel keys on.
const untrackedFile = (path: string): StatusFile => ({
  path,
  index: '?',
  worktree: '?',
  kind: 'untracked',
})

const applyHeader = (info: BranchInfo, record: string): void => {
  const body = record.slice(2)
  const gap = body.indexOf(' ')
  const name = gap === -1 ? body : body.slice(0, gap)
  const value = gap === -1 ? '' : body.slice(gap + 1)
  switch (name) {
    case 'branch.head':
      info.branch = value === '(detached)' ? null : value
      break
    case 'branch.oid':
      info.oid = value === '(initial)' ? null : value
      break
    case 'branch.upstream':
      info.upstream = value
      break
    case 'branch.ab': {
      const counts = value.match(/\+(\d+) -(\d+)/)
      if (counts) {
        info.ahead = Number(counts[1])
        info.behind = Number(counts[2])
      }
      break
    }
  }
}

/** Parses the status output; the operation in progress is added by the caller. */
export const parseStatus = (output: string): BranchInfo => {
  const info: BranchInfo = {
    branch: null,
    oid: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    files: [],
  }
  const records = output.split('\0')
  let at = 0
  while (at < records.length) {
    const record = records[at++]
    if (!record) continue
    if (record.startsWith('# ')) {
      applyHeader(info, record)
      continue
    }
    if (record.startsWith('? ')) {
      info.files.push(untrackedFile(record.slice(2)))
      continue
    }
    const shape = record[1] === ' ' ? ENTRY_SHAPES[record[0]] : undefined
    if (!shape) continue
    const { fields, rest } = takeFields(record, shape.lead)
    const xy = fields[1] ?? '..'
    const file: StatusFile = { path: rest, index: xy[0], worktree: xy[1], kind: shape.kind }
    if (shape.hasOrigin) file.oldPath = records[at++]
    info.files.push(file)
  }
  return info
}

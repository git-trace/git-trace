// Reads `git log --follow --name-status` printed with FILE_LOG_FORMAT.
import type { FileCommit } from '#src/modules/blame/blame.types.ts'
import { FS, RS } from '../../../core/worker/git-format.ts'
import { parseDecoration } from '../../log/worker/log.parse.ts'

/** Record start, then hash, parents, author, email, time, decorations, subject, each ended by a field mark. */
export const FILE_LOG_FORMAT = '%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f'

type NameStatus = { status: string; path: string; oldPath?: string }

/** The first tab-separated line after the header: "M\tpath" or "R100\told\tnew". */
const readNameStatus = (tail: string, fallbackPath: string): NameStatus => {
  const changeLine = tail.split('\n').find((line) => line.includes('\t'))
  const cols = changeLine ? changeLine.split('\t') : []
  const status = cols[0]?.[0] ?? 'M'
  const moved = (status === 'R' || status === 'C') && cols.length > 2
  return {
    status,
    path: (moved ? cols[2] : cols[1]) || fallbackPath,
    ...(moved ? { oldPath: cols[1] } : {}),
  }
}

/** `requested` is the path asked for; older commits may know the file under an earlier name. */
export const parseFileLog = (output: string, requested: string): FileCommit[] => {
  const history: FileCommit[] = []
  let nameHere = requested
  for (const record of output.split(RS)) {
    const [hash, parentList, author, email, seconds, decoration, subject, tail = ''] =
      record.split(FS)
    if ((hash ?? '').length < 7) continue
    const change = readNameStatus(tail, nameHere)
    // Only a rename carries the old name back through history (a copy keeps its source alive).
    nameHere = change.oldPath && change.status === 'R' ? change.oldPath : change.path
    history.push({
      hash,
      parents: (parentList ?? '').split(' ').filter(Boolean),
      author,
      email,
      time: Number(seconds) * 1000,
      refs: parseDecoration(decoration ?? ''),
      subject: subject ?? '',
      ...change,
    })
  }
  return history
}

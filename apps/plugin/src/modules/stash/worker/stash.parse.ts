// Parser for the stash list printed with STASH_FORMAT.
import { FS, RS } from '../../../core/worker/git-format.ts'
import type { Stash } from '#src/modules/stash/stash.types.ts'

/** ref, full hash, commit time and reflog subject, separated by the field separator; records end with RS. */
export const STASH_FORMAT = `${['%gd', '%H', '%ct', '%gs'].join('%x1f')}%x1e`

export const parseStashes = (out: string): Stash[] => {
  const list: Stash[] = []
  for (const chunk of out.split(RS)) {
    // git puts a newline between records, so every record after the first starts with one.
    const record = chunk.startsWith('\n') ? chunk.slice(1) : chunk
    if (!record) continue
    const [ref, sha, stamp, subject = ''] = record.split(FS)
    list.push({ ref, sha, date: Number.parseInt(stamp, 10) || 0, message: subject })
  }
  return list
}

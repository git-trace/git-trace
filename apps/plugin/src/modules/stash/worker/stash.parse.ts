// Parser for the stash list.
import { FS, RS } from '../../../core/worker/git-format.ts'
import type { Stash } from '#src/modules/stash/stash.types.ts'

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

// The merged text of a large file on its way from the merge editor. A panel may send only a small
// message at a time, so the text comes in parts; it is kept in memory until the last one is here, and
// nothing touches the repository before that.
import type { ResultPart, ResultUpload } from '#src/modules/conflicts/conflicts.types.ts'
import { assertPaths } from '../../../core/worker/git-guards.ts'
import { GitError } from '../../../core/worker/git-runner.ts'

/** How long the parts of a save that never finished stay in memory. */
const KEEP_MS = 5 * 60_000

type Pending = { parts: string[]; at: number }
const pending = new Map<string, Pending>()

const keyOf = (repo: string, path: string, id: string): string => [repo, path, id].join('\0')

const incomplete = (): GitError =>
  new GitError('The Result did not arrive complete, so nothing was written. Save it again.')

const forgetAbandoned = (now: number): void => {
  for (const [key, one] of pending) if (now - one.at > KEEP_MS) pending.delete(key)
}

/** Takes the next part. Parts come in order; the first one starts the text over. */
export const addResultPart = (repo: string, part: ResultPart): { received: number } => {
  const { path, id, index, text } = part
  assertPaths([path])
  if (typeof id !== 'string' || id === '' || typeof text !== 'string') throw incomplete()
  const now = Date.now()
  forgetAbandoned(now)
  const key = keyOf(repo, path, id)
  const parts = index === 0 ? [] : pending.get(key)?.parts
  if (!parts || parts.length !== index) throw incomplete()
  parts.push(text)
  pending.set(key, { parts, at: now })
  return { received: parts.length }
}

/** The whole text of a save, or an error when a part is missing. Either way its parts are dropped. */
export const takeResult = (repo: string, path: string, upload: ResultUpload): string => {
  const key = keyOf(repo, path, String(upload.id))
  const parts = pending.get(key)?.parts
  pending.delete(key)
  if (!parts || parts.length !== upload.parts) throw incomplete()
  return parts.join('')
}

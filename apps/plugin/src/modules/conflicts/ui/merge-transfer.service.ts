// Moves a conflicted file between the merge tab and the worker. A message between the two is limited
// in size, so a large version comes, and a large Result goes, in parts. Small files take one message.
import type { ConflictData, VersionHead } from '#src/modules/conflicts/conflicts.types.ts'
import { sendWrite } from '../../../core/ui/jobs.service.ts'
import { request } from '../../../core/ui/request.service.ts'
import { splitText } from '../../../core/shared/text-parts.ts'

/** Orca takes 64 KiB a message; the rest of it carries the paths. */
const SEND_BYTES = 48 * 1024

const wholeVersion = async (repo: string, version: VersionHead | null): Promise<string | null> => {
  if (!version) return null
  let { text } = version
  for (let part = 1; part < version.parts; part++)
    text += (await request('git.conflictText', { repo, sha: version.sha, part })).text
  return text
}

/** The conflict with the complete text of every version; fails when any part of it cannot be read. */
export const loadConflict = async (repo: string, path: string): Promise<ConflictData> => {
  const head = await request('git.conflict', { repo, path })
  const [base, ours, theirs, current] = await Promise.all(
    [head.base, head.ours, head.theirs, head.current].map((v) => wholeVersion(repo, v)),
  )
  return { ...head, base, ours, theirs, current }
}

/**
 * Writes the Result of `conflict` and marks the file resolved. The worker writes only once it has all
 * of it, and only while the file still has that conflict. `onLate`: see sendWrite.
 */
export const saveResult = async (
  repo: string,
  { path, stamp }: Pick<ConflictData, 'path' | 'stamp'>,
  content: string,
  onLate: (stopHint: string) => void = () => {},
): Promise<void> => {
  const parts = splitText(content, SEND_BYTES)
  if (parts.length === 1) {
    await sendWrite({ repo, op: 'writeResolved', path, stamp, content }, onLate)
    return
  }
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  for (const [index, text] of parts.entries())
    await request('merge.resultPart', { repo, path, id, index, text })
  const upload = { id, parts: parts.length }
  await sendWrite({ repo, op: 'writeResolved', path, stamp, upload }, onLate)
}

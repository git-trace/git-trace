// How many commits fit in one answer. A panel is not given an answer of more than 10,000 objects (an
// array counts as one) or 1 MiB, so a page stops a little before that and the panel asks for the rest.
import type { Commit } from '#src/core/shared/git.types.ts'

const MAX_OBJECTS = 9_000
const MAX_BYTES = 900 * 1024

/** The first commits of the list that fit in an answer; at least one, or the log could not go on. */
export const fitInAnswer = (commits: Commit[]): Commit[] => {
  let objects = 0
  let bytes = 0
  const tooMany = commits.findIndex((commit) => {
    // The commit, its two arrays, and one object for each ref.
    objects += 3 + commit.refs.length
    bytes += Buffer.byteLength(JSON.stringify(commit))
    return objects > MAX_OBJECTS || bytes > MAX_BYTES
  })
  return tooMany < 0 ? commits : commits.slice(0, Math.max(tooMany, 1))
}

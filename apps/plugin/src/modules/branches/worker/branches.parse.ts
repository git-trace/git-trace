// Turns the output of `git for-each-ref` into branch, remote and tag records.
import type {
  Branches,
  LocalBranch,
  RemoteBranch,
  Tag,
} from '#src/modules/branches/branches.types.ts'
import { FS } from '../../../core/worker/git-format.ts'

const FIELD = {
  marker: '%(HEAD)',
  ref: '%(refname)',
  sha: '%(objectname)',
  stamp: '%(committerdate:unix)',
  upstream: '%(upstream:short)',
  track: '%(upstream:track,nobracket)',
  subject: '%(contents:subject)',
} as const

/** One line per ref; the field order here is the order `parseRefs` unpacks them in. */
export const REF_FORMAT = Object.values(FIELD).join('%1f')

const HEADS_PREFIX = 'refs/heads/'
const REMOTES_PREFIX = 'refs/remotes/'
const TAGS_PREFIX = 'refs/tags/'

/** Reads the counters of a tracking summary such as "ahead 2, behind 3", "gone" or "". */
export const parseTrack = (track: string): { ahead: number; behind: number; gone: boolean } => {
  const counter = (label: 'ahead' | 'behind'): number => {
    const hit = track.match(new RegExp(`${label} (\\d+)`))
    return hit ? Number(hit[1]) : 0
  }
  return { ahead: counter('ahead'), behind: counter('behind'), gone: track.trim() === 'gone' }
}

/**
 * Cuts "remote/branch" into its two halves. A configured remote wins even when its own name
 * holds a slash ("team/a"); the longest matching one is taken. Unknown remotes split at the first "/".
 */
export const splitRemoteName = (
  name: string,
  knownRemotes: string[] = [],
): { remote: string; branch: string } => {
  let match = ''
  for (const candidate of knownRemotes) {
    if (candidate.length > match.length && name.startsWith(`${candidate}/`)) match = candidate
  }
  if (match) return { remote: match, branch: name.slice(match.length + 1) }

  const firstSlash = name.indexOf('/')
  if (firstSlash <= 0) return { remote: name, branch: name }
  return { remote: name.slice(0, firstSlash), branch: name.slice(firstSlash + 1) }
}

/** Parses the output of `git for-each-ref --format=REF_FORMAT`. */
export const parseRefs = (
  output: string,
  knownRemotes: string[] = [],
): Omit<Branches, 'head' | 'remotesList'> => {
  const found = { locals: [] as LocalBranch[], remotes: [] as RemoteBranch[], tags: [] as Tag[] }

  for (const line of output.split('\n')) {
    if (line === '') continue
    const [marker, ref, sha, stamp, upstream, track, subject = ''] = line.split(FS)
    const date = Number(stamp) || 0

    if (ref.startsWith(HEADS_PREFIX)) {
      found.locals.push({
        name: ref.slice(HEADS_PREFIX.length),
        sha,
        upstream: upstream === '' ? null : upstream,
        ...parseTrack(track ?? ''),
        current: marker === '*',
        date,
        subject,
      })
    } else if (ref.startsWith(REMOTES_PREFIX)) {
      const name = ref.slice(REMOTES_PREFIX.length)
      // "<remote>/HEAD" is a pointer to the default branch, not a branch of its own.
      const isPointer = name.endsWith('/HEAD')
      if (!isPointer) {
        found.remotes.push({ name, ...splitRemoteName(name, knownRemotes), sha, date, subject })
      }
    } else if (ref.startsWith(TAGS_PREFIX)) {
      found.tags.push({ name: ref.slice(TAGS_PREFIX.length), sha, date })
    }
  }
  return found
}

// Parsers for branches, remotes and tags read with git for-each-ref.
import { FS } from '../../../core/worker/git-format.ts'
import type {
  Branches,
  LocalBranch,
  RemoteBranch,
  Tag,
} from '#src/modules/branches/branches.types.ts'

export const REF_FORMAT = [
  '%(refname)',
  '%(objectname)',
  '%(upstream:short)',
  '%(upstream:track,nobracket)',
  '%(HEAD)',
  '%(committerdate:unix)',
  '%(contents:subject)',
].join('%1f')

/** "ahead 2, behind 3" | "gone" | "" */
export const parseTrack = (track: string): { ahead: number; behind: number; gone: boolean } => ({
  ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
  behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
  gone: track.trim() === 'gone',
})

/** Splits "remote/branch" on the longest known remote name, so a remote called "team/a" works. */
export const splitRemoteName = (
  name: string,
  remotes: string[] = [],
): { remote: string; branch: string } => {
  const remote = remotes
    .filter((r) => name.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0]
  if (remote) return { remote, branch: name.slice(remote.length + 1) }
  const slash = name.indexOf('/')
  return slash > 0
    ? { remote: name.slice(0, slash), branch: name.slice(slash + 1) }
    : { remote: name, branch: name }
}

/** Output of `git for-each-ref --format=REF_FORMAT`. */
export const parseRefs = (
  out: string,
  remoteNames: string[] = [],
): Omit<Branches, 'head' | 'remotesList'> => {
  const locals: LocalBranch[] = []
  const remotes: RemoteBranch[] = []
  const tags: Tag[] = []
  for (const line of out.split('\n')) {
    if (!line) continue
    const [ref, sha, upstream, track, head, date, subject] = line.split(FS)
    if (ref.startsWith('refs/heads/')) {
      locals.push({
        name: ref.slice(11),
        sha,
        upstream: upstream || null,
        ...parseTrack(track || ''),
        current: head === '*',
        date: Number(date) || 0,
        subject: subject ?? '',
      })
    } else if (ref.startsWith('refs/remotes/')) {
      const name = ref.slice(13)
      if (name.endsWith('/HEAD')) continue
      remotes.push({
        name,
        ...splitRemoteName(name, remoteNames),
        sha,
        date: Number(date) || 0,
        subject: subject ?? '',
      })
    } else if (ref.startsWith('refs/tags/')) {
      tags.push({ name: ref.slice(10), sha, date: Number(date) || 0 })
    }
  }
  return { locals, remotes, tags }
}

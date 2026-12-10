// Resolves author addresses to pictures: the repository's remote decides whether GitHub, GitLab or
// Gravatar is asked, and a host that says the author has no picture has the last word;
// downloads go through a small concurrency limit, and every answer (also "none") is cached in
// memory so that scrolling a log never repeats a request.
import { GitError, mapLimit, runGit } from '../../../core/worker/git-runner.ts'
import type { AvatarMap } from '../avatars.types.ts'
import { AVATAR_PX, MAX_EMAILS_PER_REQUEST } from '../avatars.constants.ts'
import { askGithub, askGitlab, downloadImage, type Fetch } from './avatar-download.ts'
import {
  isPlausibleEmail,
  normalizeEmail,
  parseRemote,
  planSources,
  type AvatarStep,
  type Remote,
} from './avatar-source.ts'
import { createTtlCache } from './ttl-cache.ts'

const CONCURRENCY = 6
const MAX_CACHED_PICTURES = 1000
const MAX_CACHED_REPOS = 50
// A miss may be a network that was down: look again after this long.
const MISS_TTL_MS = 10 * 60_000
const STOP = 'stop'

export type AvatarReaderDeps = {
  fetch: Fetch
  /** The remote of a repository, null when it has none or git failed. */
  remoteOf: (repo: string) => Promise<Remote | null>
  /** The authorAvatars setting. */
  isEnabled: () => Promise<boolean>
  now?: () => number
}

export type AvatarReader = {
  read: (repo: string, emails: string[]) => Promise<AvatarMap>
}

export const createAvatarReader = (deps: AvatarReaderDeps): AvatarReader => {
  const now = deps.now ?? Date.now
  const pictures = createTtlCache<string>({ max: MAX_CACHED_PICTURES, missTtlMs: MISS_TTL_MS, now })
  const remotes = createTtlCache<Remote>({ max: MAX_CACHED_REPOS, missTtlMs: MISS_TTL_MS, now })
  // Servers that did not answer like GitLab, and until when they are left alone.
  const notGitlab = new Map<string, number>()

  // A picture's address; STOP when the host knows the author has none; null to try the next step.
  const gitlabPicture = async (step: Extract<AvatarStep, { kind: 'gitlab' }>) => {
    if ((notGitlab.get(step.origin) ?? 0) > now()) return null
    const answer = await askGitlab(deps.fetch, step)
    if (answer.kind === 'not-gitlab') notGitlab.set(step.origin, now() + MISS_TTL_MS)
    return answer.kind === 'avatar' ? answer.url : answer.kind === 'none' ? STOP : null
  }

  const githubPicture = async (step: Extract<AvatarStep, { kind: 'github' }>) => {
    const answer = await askGithub(deps.fetch, step)
    return answer.kind === 'avatar' ? answer.url : answer.kind === 'none' ? STOP : null
  }

  const addressOf = (step: AvatarStep): Promise<string | null> | string => {
    if (step.kind === 'image') return step.url
    return step.kind === 'github' ? githubPicture(step) : gitlabPicture(step)
  }

  const pictureFor = async (email: string, remote: Remote | null): Promise<string | null> => {
    for (const step of planSources(email, remote, AVATAR_PX)) {
      const url = await addressOf(step)
      if (url === STOP) return null
      if (!url) continue
      const data = await downloadImage(deps.fetch, url)
      if (data) return data
    }
    return null
  }

  const read = async (repo: string, emails: string[]): Promise<AvatarMap> => {
    const wanted = [...new Set(emails.map(normalizeEmail))]
    if (!(await deps.isEnabled())) return Object.fromEntries(wanted.map((e) => [e, null]))

    const remote = await remotes.get(repo, () => deps.remoteOf(repo))
    // The same address can resolve differently on another server, so the server is part of the key.
    const scope = remote?.origin ?? ''
    const found = await mapLimit(wanted, CONCURRENCY, (email) =>
      isPlausibleEmail(email)
        ? pictures.get(`${scope}\n${email}`, () => pictureFor(email, remote))
        : Promise.resolve(null),
    )
    return Object.fromEntries(wanted.map((email, i) => [email, found[i]]))
  }

  return { read }
}

/** The addresses of a request, checked: a list of strings, not more than the limit. */
export const emailsOf = (input: unknown): string[] => {
  const { emails } = (input ?? {}) as { emails?: unknown }
  if (!Array.isArray(emails) || !emails.every((e) => typeof e === 'string')) {
    throw new GitError('Author addresses must be a list of strings', { code: 'bad_request' })
  }
  if (emails.length > MAX_EMAILS_PER_REQUEST) {
    throw new GitError(`At most ${MAX_EMAILS_PER_REQUEST} addresses per request`, {
      code: 'bad_request',
    })
  }
  return emails
}

/** The remote that Git would use by default: origin, else the first one listed. */
export const readRemote = async (repo: string): Promise<Remote | null> => {
  try {
    const names = (await runGit(repo, ['remote'])).split('\n').map((n) => n.trim())
    const name = names.includes('origin') ? 'origin' : names.find(Boolean)
    if (!name) return null
    const url = await runGit(repo, ['remote', 'get-url', '--', name])
    return parseRemote(url)
  } catch {
    return null
  }
}

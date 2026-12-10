// Where an author's picture may come from, as pure rules. Each host shows its own pictures: a
// GitHub repository gets the picture of the GitHub account that owns the address, a GitLab server's
// repository gets that server's picture, and only other repositories fall back to Gravatar. No I/O
// here; avatar-download.ts and avatars.read.ts fetch what these rules point at.
import { createHash } from 'node:crypto'
import { MAX_EMAIL_LENGTH } from '../avatars.constants.ts'

/** The server a repository's remote lives on; origin carries the scheme and any port, path is
 * the repository on it ("team/app", no ".git"). */
export type Remote = { host: string; origin: string; path: string }

/** One place to try: a picture to download, or a GitLab server to ask for the picture's address. */
export type AvatarStep =
  | { kind: 'image'; url: string }
  | { kind: 'gitlab'; origin: string; apiUrl: string }
  | { kind: 'github'; apiUrl: string; size: number }

/** What a server's avatar endpoint said. Only "not-gitlab" makes callers stop asking that server. */
export type GitlabAnswer =
  { kind: 'avatar'; url: string } | { kind: 'none' } | { kind: 'not-gitlab' }

/** What GitHub said: "unknown" (no commit found, private repository, rate limit) lets the next step try. */
export type GithubAnswer = { kind: 'avatar'; url: string } | { kind: 'none' } | { kind: 'unknown' }

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

const EMAIL_SHAPE = /^[^\s@<>"]+@[^\s@<>"]+$/

/** A normalised address that is worth a network call. */
export const isPlausibleEmail = (email: string): boolean =>
  email.length <= MAX_EMAIL_LENGTH && EMAIL_SHAPE.test(email)

// "<id>+<login>@users.noreply.github.com" (current form) or "<login>@users.noreply.github.com".
// The login may hold more than letters: "[bot]" for apps, "_" for managed accounts.
const NOREPLY = /^(?:(\d+)\+)?([^@\s+]+)@users\.noreply\.github\.com$/

/** The picture of the GitHub account a noreply address names; null for any other address. */
export const githubNoreplyUrl = (email: string, size: number): string | null => {
  const found = NOREPLY.exec(email)
  if (!found) return null
  const [, id, login] = found
  if (id) return `https://avatars.githubusercontent.com/u/${id}?s=${size}&v=4`
  return `https://github.com/${encodeURIComponent(login)}.png?size=${size}`
}

/** Gravatar keys pictures by the SHA-256 of the address; d=404 answers "none" instead of a drawing. */
export const gravatarUrl = (email: string, size: number): string => {
  const hash = createHash('sha256').update(email, 'utf8').digest('hex')
  return `https://www.gravatar.com/avatar/${hash}?s=${size}&d=404`
}

export const gitlabApiUrl = (origin: string, email: string, size: number): string =>
  `${origin}/api/v4/avatar?email=${encodeURIComponent(email)}&size=${size}`

const hostOnly = (host: string): boolean => host.length > 0 && !/[\s/@]/.test(host)

// "git@host:group/repo" and "host:group/repo": a colon before any slash, and no "//" after it.
const SCP_FORM = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(\S*)$/
const SCHEME_FORM = /^[a-z][a-z0-9+.-]*:\/\//i

/** "/team/app.git/" -> "team/app". */
const repoPath = (path: string): string => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')

/**
 * The server named by a remote URL (https, http, ssh, git or scp form). The scheme and port of an
 * http(s) URL are kept, because that is where the web interface answers; ssh forms map to https on
 * the same host. Credentials in the URL are dropped. Local paths and file URLs give null.
 */
export const parseRemote = (url: string): Remote | null => {
  const text = url.trim()
  if (SCHEME_FORM.test(text)) {
    let parsed: URL
    try {
      parsed = new URL(text)
    } catch {
      return null
    }
    const host = parsed.hostname
    if (!hostOnly(host)) return null
    const path = repoPath(parsed.pathname)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:')
      return { host, origin: parsed.origin, path }
    if (['ssh:', 'git:', 'git+ssh:', 'ssh+git:'].includes(parsed.protocol)) {
      return { host, origin: `https://${host}`, path }
    }
    return null
  }
  const scp = SCP_FORM.exec(text)
  // A one-letter "host" is a Windows drive (the "C" of C:\repo), not a server.
  if (!scp || scp[1].length < 2) return null
  const host = scp[1].toLowerCase()
  return { host, origin: `https://${host}`, path: repoPath(scp[2]) }
}

/** github.com and its subdomains (ssh.github.com): pictures come from GitHub's API, never GitLab's. */
const isGithubHost = (host: string): boolean =>
  host === 'github.com' || host.endsWith('.github.com')

const isGravatarHost = (host: string): boolean =>
  host === 'gravatar.com' || host.endsWith('.gravatar.com')

const GITHUB_API = 'https://api.github.com'
const OWNER_REPO = /^[\w.-]+\/[\w.-]+$/

/**
 * GitHub's two ways to the account behind an address, without a token: the commits of this
 * repository by that address (public repositories only), then a search of all public commits.
 */
export const githubSteps = (remote: Remote, email: string, size: number): AvatarStep[] => {
  const steps: AvatarStep[] = []
  if (OWNER_REPO.test(remote.path)) {
    const repo = remote.path.split('/').map(encodeURIComponent).join('/')
    const apiUrl = `${GITHUB_API}/repos/${repo}/commits?author=${encodeURIComponent(email)}&per_page=1`
    steps.push({ kind: 'github', apiUrl, size })
  }
  const query = encodeURIComponent(`author-email:${email}`)
  steps.push({ kind: 'github', apiUrl: `${GITHUB_API}/search/commits?q=${query}&per_page=1`, size })
  return steps
}

/** The places to look for one address (lower-cased, trimmed), best first. */
export const planSources = (email: string, remote: Remote | null, size: number): AvatarStep[] => {
  const noreply = githubNoreplyUrl(email, size)
  if (noreply) return [{ kind: 'image', url: noreply }]
  if (remote && isGithubHost(remote.host)) return githubSteps(remote, email, size)
  const steps: AvatarStep[] = []
  if (remote) {
    steps.push({
      kind: 'gitlab',
      origin: remote.origin,
      apiUrl: gitlabApiUrl(remote.origin, email, size),
    })
  }
  steps.push({ kind: 'image', url: gravatarUrl(email, size) })
  return steps
}

/**
 * Reads GitLab's answer: 200 with an avatar_url is a picture; a 404 that still carries a JSON
 * "message" is GitLab saying it has none; anything else is a server that is not GitLab.
 * GitLab fills in a Gravatar drawing for unknown addresses: that is dropped here, since the
 * Gravatar step asks for "no picture" instead of a drawing.
 */
export const readGitlabAnswer = (status: number, body: unknown, origin: string): GitlabAnswer => {
  if (typeof body !== 'object' || body === null) return { kind: 'not-gitlab' }
  const fields = body as { avatar_url?: unknown; message?: unknown }
  if ('avatar_url' in fields) {
    if (typeof fields.avatar_url !== 'string') return { kind: 'none' }
    try {
      const url = new URL(fields.avatar_url, origin)
      const usable = url.protocol === 'https:' || url.protocol === 'http:'
      return usable && !isGravatarHost(url.hostname)
        ? { kind: 'avatar', url: url.href }
        : { kind: 'none' }
    } catch {
      return { kind: 'none' }
    }
  }
  return status === 404 && typeof fields.message === 'string'
    ? { kind: 'none' }
    : { kind: 'not-gitlab' }
}

/**
 * Reads GitHub's answer, a list of commits or a search result: the first commit's account picture
 * (resized to `size`). A commit without an account means GitHub knows no one with that address.
 */
export const readGithubAnswer = (body: unknown, size: number): GithubAnswer => {
  const list = Array.isArray(body) ? body : (body as { items?: unknown } | null)?.items
  if (!Array.isArray(list) || list.length === 0) return { kind: 'unknown' }
  const account = (list[0] as { author?: { avatar_url?: unknown } | null } | null)?.author
  if (typeof account?.avatar_url !== 'string') return { kind: 'none' }
  try {
    const url = new URL(account.avatar_url)
    if (url.protocol !== 'https:') return { kind: 'none' }
    url.searchParams.set('s', String(size))
    return { kind: 'avatar', url: url.href }
  } catch {
    return { kind: 'none' }
  }
}

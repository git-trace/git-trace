// The repository's star count: read from GitHub's API once per build, and written short the way
// GitHub writes it (1234 is 1.2k) both on the page the build writes and in the browser.
import { REPO_API_URL } from '@/constants/links.constants'

const READ_TIMEOUT_MS = 5000

export const formatStars = (count: number): string =>
  count < 1000 ? String(count) : `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`

/** The star count in an answer of GitHub's repository API, or null for anything else. */
export const starsOf = (body: unknown): number | null => {
  const count = (body as { stargazers_count?: unknown } | null)?.stargazers_count
  return typeof count === 'number' && count >= 0 ? count : null
}

let built: Promise<number | null> | undefined

/** Every page shares one request. No network or a rate limit leaves the count out of the page. */
export const readStarCount = (): Promise<number | null> =>
  (built ??= fetch(REPO_API_URL, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
    .then((res) => (res.ok ? res.json() : null))
    .then(starsOf)
    .catch(() => null))

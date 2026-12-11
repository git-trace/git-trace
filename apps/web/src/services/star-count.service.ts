// Keeps the header's star count current between deploys: the build writes the count it read, and the
// page asks GitHub's API again at most once an hour per visitor (GitHub allows 60 calls an hour to a
// visitor without a token). Offline or over that limit, the count from the build stays.
import { REPO_API_URL } from '@/constants/links.constants'
import { STARS_KEY } from '@/constants/site.constants'
import { formatStars, starsOf } from '@/utils/stars.utils'

const MAX_AGE_MS = 60 * 60 * 1000

const readCache = (): number | null => {
  try {
    const cached = JSON.parse(localStorage.getItem(STARS_KEY) ?? 'null') as {
      count?: unknown
      at?: unknown
    } | null
    const fresh = typeof cached?.at === 'number' && Date.now() - cached.at < MAX_AGE_MS
    return fresh && typeof cached?.count === 'number' ? cached.count : null
  } catch {
    return null
  }
}

const writeCache = (count: number): void => {
  try {
    localStorage.setItem(STARS_KEY, JSON.stringify({ count, at: Date.now() }))
  } catch {
    // Storage blocked: the next page asks again.
  }
}

const show = (link: HTMLAnchorElement, count: number): void => {
  const slot = link.querySelector<HTMLElement>('[data-stars]')
  if (!slot) return
  slot.textContent = formatStars(count)
  slot.parentElement?.removeAttribute('hidden')
  link.setAttribute('aria-label', (link.dataset.starsLabel ?? '').replace('{count}', String(count)))
}

const fetchStars = async (): Promise<number | null> => {
  try {
    const res = await fetch(REPO_API_URL)
    return res.ok ? starsOf(await res.json()) : null
  } catch {
    return null
  }
}

export const initStarCount = async (): Promise<void> => {
  const link = document.querySelector<HTMLAnchorElement>('a[data-stars-label]')
  if (!link) return
  const cached = readCache()
  if (cached !== null) return show(link, cached)
  const count = await fetchStars()
  if (count === null) return
  writeCache(count)
  show(link, count)
}

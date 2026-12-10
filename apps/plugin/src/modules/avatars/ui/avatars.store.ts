// The avatar state of the panel: one picture cache per repository on show, wired to the worker, and
// the list of views to redraw when pictures arrive or the setting changes.
import { request } from '../../../core/ui/request.service.ts'
import { state } from '../../../shell/panel.store.ts'
import { MAX_EMAILS_PER_REQUEST } from '../avatars.constants.ts'
import { createAvatarCache, type AvatarCache } from './avatar-cache.ts'

// Short, so that a screenful of rows goes out as one request; long enough to skip a fast scroll.
const BATCH_DELAY_MS = 80
// Several downloads queue behind each other on the worker, each with its own deadline.
const REQUEST_TIMEOUT_MS = 90_000

const repaintViews: Array<() => void> = []

/** Registers a view to redraw when pictures arrive or the setting is switched. */
export const onAvatarsChange = (redraw: () => void): void => {
  repaintViews.push(redraw)
}

export const announceAvatarChange = (): void => {
  for (const redraw of repaintViews) redraw()
}

let current: { repo: string; cache: AvatarCache } | null = null

const cacheFor = (repo: string): AvatarCache => {
  if (current?.repo === repo) return current.cache
  const cache = createAvatarCache({
    maxBatch: MAX_EMAILS_PER_REQUEST,
    delayMs: BATCH_DELAY_MS,
    // Quiet: a background download must not turn the busy spinner on.
    send: async (emails) =>
      (await request('avatars.get', { repo, emails }, REQUEST_TIMEOUT_MS, true)).avatars,
    onChange: () => {
      if (state.repo === repo && state.authorAvatars) announceAvatarChange()
    },
  })
  current = { repo, cache }
  return cache
}

/**
 * The picture of an author address for the repository on show: a data: URL, or null when there is
 * none, it is not known yet or the setting is off. Asking about an unknown address starts a fetch,
 * so call this only for what is being drawn.
 */
export const avatarOf = (email: string): string | null => {
  if (!state.authorAvatars || !state.repo) return null
  return cacheFor(state.repo).lookup(email) ?? null
}

// Which branches the user pinned to the top of the tree, kept per repository in plugin storage.
import { state } from '../../../shell/panel.store.ts'

const DEFAULT_PINNED = ['main', 'master']

const repoKey = (): string => state.repo ?? ''

/** A repository without a saved list pins main and master by default. */
export const isFavorite = (name: string): boolean => {
  const saved = state.favorites[repoKey()]
  return saved ? saved.includes(name) : DEFAULT_PINNED.includes(name)
}

/**
 * Flips the pin of `name` and saves the list; storage failures only cost persistence. Every window has
 * a panel of its own on the same storage, so only this repository's list replaces what is there now.
 */
export const toggleFavorite = async (name: string): Promise<void> => {
  const key = repoKey()
  // First edit of a repository: start from the defaults that actually exist as local branches.
  const current =
    state.favorites[key] ??
    DEFAULT_PINNED.filter((pinned) => state.branches?.locals.some((l) => l.name === pinned))
  state.favorites[key] = current.includes(name)
    ? current.filter((entry) => entry !== name)
    : [...current, name]
  const stored = (await orca.storage.get('favorites').catch(() => null)) as typeof state.favorites
  state.favorites = { ...state.favorites, ...stored, [key]: state.favorites[key] }
  await orca.storage.set('favorites', state.favorites).catch(() => undefined)
}

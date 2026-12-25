// Which branches the user pinned to the top of the tree, kept per repository in plugin storage.
import { state } from '../../../shell/panel.store.ts'

const DEFAULT_PINNED = ['main', 'master']

const repoKey = (): string => state.repo ?? ''

/** A repository without a saved list pins main and master by default. */
export const isFavorite = (name: string): boolean => {
  const saved = state.favorites[repoKey()]
  return saved ? saved.includes(name) : DEFAULT_PINNED.includes(name)
}

let turn: Promise<void> = Promise.resolve()

const save = async (key: string, name: string, pin: boolean, shown: string[]): Promise<void> => {
  const stored = (await orca.storage.get('favorites').catch(() => null)) as typeof state.favorites
  const list = (stored?.[key] ?? shown).filter((entry) => entry !== name)
  state.favorites = { ...state.favorites, ...stored, [key]: pin ? [...list, name] : list }
  await orca.storage.set('favorites', state.favorites).catch(() => undefined)
}

/**
 * Flips the pin of `name` and saves the list; storage failures only cost persistence. Every window has
 * a panel of its own on the same storage, so this one pin changes in the lists that are there now, one
 * change at a time.
 */
export const toggleFavorite = (name: string): Promise<void> => {
  const key = repoKey()
  const pin = !isFavorite(name)
  // First edit of a repository: start from the defaults that actually exist as local branches.
  const shown =
    state.favorites[key] ??
    DEFAULT_PINNED.filter((pinned) => state.branches?.locals.some((l) => l.name === pinned))
  turn = turn.then(() => save(key, name, pin, shown))
  return turn
}

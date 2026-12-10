// A small in-memory cache of promises: concurrent callers for one key share one load, a found value
// stays, and a miss (null) is remembered only for a while, so that a network that was down is tried
// again later. The oldest entries go first once the cache holds more than `max`.

export type TtlCacheOptions = {
  max: number
  /** How long a null result, or a failed load, counts as the answer. */
  missTtlMs: number
  now?: () => number
}

export type TtlCache<V> = {
  /** The cached value for `key`, or the result of `load`, which runs at most once per live entry. */
  get: (key: string, load: () => Promise<V | null>) => Promise<V | null>
}

type Entry<V> = { value: Promise<V | null>; retryAt: number }

export const createTtlCache = <V>({
  max,
  missTtlMs,
  now = Date.now,
}: TtlCacheOptions): TtlCache<V> => {
  const entries = new Map<string, Entry<V>>()

  const get = (key: string, load: () => Promise<V | null>): Promise<V | null> => {
    const held = entries.get(key)
    if (held && now() < held.retryAt) return held.value

    const entry: Entry<V> = { value: Promise.resolve(null), retryAt: Number.POSITIVE_INFINITY }
    const miss = (): null => {
      entry.retryAt = now() + missTtlMs
      return null
    }
    // A load that throws (or fails before returning a promise) is a miss, never an error for callers.
    entry.value = Promise.resolve()
      .then(load)
      .then((value) => value ?? miss(), miss)

    entries.delete(key)
    entries.set(key, entry)
    if (entries.size > max) {
      const oldest = entries.keys().next().value
      if (oldest !== undefined) entries.delete(oldest)
    }
    return entry.value
  }

  return { get }
}

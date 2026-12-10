// The panel's memory of author pictures. Addresses that a view asks about are collected for a
// moment and sent as one batch; the answers are kept (a missing picture is an answer too) and the
// view is told to draw again. DOM-free, so the timing can be tested.

export type AvatarCacheOptions = {
  /** Asks the worker; resolves with a data: URL or null per address. */
  send: (emails: string[]) => Promise<Record<string, string | null>>
  /** Called after a batch has been stored. */
  onChange: () => void
  /** Most addresses in one request. */
  maxBatch: number
  /** How long to collect addresses before sending. */
  delayMs: number
  setTimer?: (run: () => void, ms: number) => unknown
}

export type AvatarCache = {
  /**
   * The picture of an address: a data: URL, null when there is none, undefined while not known yet.
   * An unknown address is queued to be asked for.
   */
  lookup: (email: string) => string | null | undefined
}

const keyOf = (email: string): string => email.trim().toLowerCase()

/** Only an image data: URL ever reaches an <img src>, whatever the worker sent. */
const pictureOf = (value: unknown): string | null =>
  typeof value === 'string' && value.startsWith('data:image/') ? value : null

export const createAvatarCache = ({
  send,
  onChange,
  maxBatch,
  delayMs,
  setTimer = (run, ms) => setTimeout(run, ms),
}: AvatarCacheOptions): AvatarCache => {
  const known = new Map<string, string | null>()
  const waiting = new Set<string>()
  const inFlight = new Set<string>()
  let scheduled = false

  const schedule = (): void => {
    if (scheduled) return
    scheduled = true
    setTimer(flush, delayMs)
  }

  const flush = (): void => {
    scheduled = false
    const batch = [...waiting].slice(0, maxBatch)
    for (const email of batch) {
      waiting.delete(email)
      inFlight.add(email)
    }
    if (waiting.size > 0) schedule()
    if (batch.length === 0) return
    send(batch)
      .then(
        (found) => {
          for (const email of batch) known.set(email, pictureOf(found[email]))
          return true
        },
        // A failed request stores nothing: the next draw asks again, and no redraw means no loop.
        () => false,
      )
      .then((stored) => {
        for (const email of batch) inFlight.delete(email)
        if (stored) onChange()
      })
  }

  const lookup = (email: string): string | null | undefined => {
    const key = keyOf(email)
    if (!key.includes('@')) return null
    if (known.has(key)) return known.get(key)
    if (!waiting.has(key) && !inFlight.has(key)) {
      waiting.add(key)
      schedule()
    }
    return undefined
  }

  return { lookup }
}

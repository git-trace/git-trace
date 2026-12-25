// The limits Orca puts on what a panel and the worker send each other, as Orca 1.4.321 measures them:
// 64 KiB per request, 120 requests in ten seconds, and answers of at most 1 MiB and 10,000 objects.
// The test kit of Orca does not apply them, so a request that is too large would only fail for people.

export const REQUEST_BYTES = 64 * 1024
export const ANSWER_BYTES = 1024 * 1024
export const ANSWER_OBJECTS = 10_000
const REQUESTS = 120
const WINDOW_MS = 10_000

type Size = { bytes: number; objects: number }

/** The size Orca gives a JSON value: UTF-8 text, 8 bytes a number or container, 4 more per field. */
export const measure = (value: unknown): Size => {
  const size = { bytes: 0, objects: 0 }
  const visit = (v: unknown): void => {
    if (typeof v === 'string') size.bytes += Buffer.byteLength(v)
    else if (typeof v === 'number') size.bytes += 8
    else if (Array.isArray(v)) {
      size.objects += 1
      size.bytes += 8 + 4 * v.length
      v.forEach(visit)
    } else if (v && typeof v === 'object') {
      size.objects += 1
      for (const [key, field] of Object.entries(v)) {
        size.bytes += 4 + Buffer.byteLength(key)
        visit(field)
      }
    } else size.bytes += 1
  }
  visit(value)
  return size
}

export type Send = (
  name: string,
  input: unknown,
  options?: { timeoutMs?: number },
) => Promise<unknown>

const refuse = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code })
}

/** Wraps a worker's requests so that Orca's refusals happen here too, in Orca's words. */
export const withOrcaLimits = (send: Send): Send => {
  const sent: number[] = []
  return async (name, input, options) => {
    const now = Date.now()
    while (sent.length > 0 && sent[0] <= now - WINDOW_MS) sent.shift()
    if (sent.length >= REQUESTS) refuse('rate_limited', 'too many panel requests')
    sent.push(now)
    if (measure({ name, input, ...options }).bytes > REQUEST_BYTES)
      refuse('too_large', 'panel message exceeds the size limit')
    const answer = await send(name, input, options)
    const { bytes, objects } = measure(answer)
    if (objects > ANSWER_OBJECTS) refuse('too_large', `${name} answer has more than 10,000 objects`)
    if (bytes > ANSWER_BYTES) refuse('too_large', `${name} answered with more than 1 MiB`)
    return answer
  }
}

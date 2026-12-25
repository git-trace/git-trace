// Cuts long text into parts small enough for one message between a panel and the worker.

/**
 * The text in parts of at most `maxBytes` bytes of UTF-8, which joined give the text back. A character
 * is never cut in two; empty text is one empty part.
 */
export const splitText = (text: string, maxBytes: number): string[] => {
  const encoder = new TextEncoder()
  const room = new Uint8Array(maxBytes)
  const parts: string[] = []
  let at = 0
  do {
    const { read } = encoder.encodeInto(text.slice(at), room)
    parts.push(text.slice(at, at + read))
    at += read
  } while (at < text.length)
  return parts
}

// Copy with *marked* words, split into parts so a component can set the marked ones apart.
export type TextPart = { text: string; mark: boolean }

export const markedParts = (copy: string): TextPart[] =>
  copy
    .split(/(\*[^*]+\*)/)
    .filter(Boolean)
    .map((part) =>
      part.length > 2 && part.startsWith('*') && part.endsWith('*')
        ? { text: part.slice(1, -1), mark: true }
        : { text: part, mark: false },
    )

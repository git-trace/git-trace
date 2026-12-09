// Pure text helpers for stashes: the key of a stash in the selection, its title and its tooltip.
import type { Stash } from '#src/modules/stash/stash.types.ts'

export const stashKey = (s: Stash): string => `stash:${s.sha}`

// git's automatic messages carry the branch and, for "WIP", the base commit; neither helps in a list.
const MESSAGE_TRIMS: [RegExp, (...groups: string[]) => string][] = [
  [/^On [^:]+: /, () => ''],
  [/^WIP on ([^:]+): ([0-9a-f]+) /, () => 'WIP: '],
]

/** What to call a stash in a list; the ref when the message is empty. */
export const stashTitle = (s: Stash): string =>
  MESSAGE_TRIMS.reduce((text, [pattern, to]) => text.replace(pattern, to), s.message) || s.ref

export const stashTooltip = (s: Stash): string =>
  [`${s.ref}: ${s.message}`, new Date(s.date * 1000).toLocaleString()].join('\n')

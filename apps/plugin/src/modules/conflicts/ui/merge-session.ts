// State of one merge editor session: the live merge, an undo history of decisions, and the checks the
// editor needs (is it dirty, is everything settled). DOM free, so the tests drive it directly.
import type { ConflictData } from '#src/modules/conflicts/conflicts.types.ts'
import { splitLines } from './line-diff.utils.ts'
import {
  isSettled,
  mergedText,
  mergeTexts,
  startMerge,
  typeOver,
  type Merge,
} from './merge-model.ts'

/** How many decisions can be undone. */
const HISTORY_LIMIT = 200

export type MergeSession = {
  /** The merge as it stands; replaced (not mutated) by undo, restart and adoptWorkingCopy. */
  current: () => Merge
  /** Line ending used for text typed into the Result. */
  eol: string
  /** Runs one decision as a single undo step. */
  decide: (change: (m: Merge) => void) => void
  /** Records text typed into segment i; a run of typing in one segment is one undo step. */
  type: (i: number, lines: string[]) => void
  /** Ends the typing run, so the next keystroke opens a new undo step. */
  stopTyping: () => void
  undo: () => boolean
  /** Throws every decision away and merges the three versions again. */
  restart: () => void
  /** Replaces the merge with the working file as it is on disk, as one untouched segment. */
  adoptWorkingCopy: () => void
  isDirty: () => boolean
  allSettled: () => boolean
}

/** `resumed` is a merge of the same conflict to go on with; it counts as work from the start. */
export const createMergeSession = (data: ConflictData, resumed?: Merge): MergeSession => {
  const orEmpty = (text: string | null): string => text ?? ''
  const fresh = (): Merge =>
    mergeTexts(orEmpty(data.base), orEmpty(data.ours), orEmpty(data.theirs))
  let merge = resumed ?? fresh()
  const initialText = mergedText(merge)
  const history: Merge[] = []
  let typingAt = -1

  const remember = (): void => {
    history.push(structuredClone(merge))
    if (history.length > HISTORY_LIMIT) history.shift()
  }

  return {
    current: () => merge,
    eol: orEmpty(data.ours).includes('\r\n') ? '\r\n' : '\n',
    decide: (change) => {
      remember()
      change(merge)
    },
    type: (i, lines) => {
      if (typingAt !== i) remember()
      typingAt = i
      typeOver(merge, i, lines)
    },
    stopTyping: () => {
      typingAt = -1
    },
    undo: () => {
      const previous = history.pop()
      if (!previous) return false
      merge = previous
      return true
    },
    restart: () => {
      remember()
      merge = fresh()
    },
    adoptWorkingCopy: () => {
      remember()
      merge = startMerge([{ shape: 'stable', lines: splitLines(data.current ?? '') }])
    },
    isDirty: () => resumed !== undefined || history.length > 0 || mergedText(merge) !== initialText,
    allSettled: () => merge.segments.every((_, i) => isSettled(merge, i)),
  }
}

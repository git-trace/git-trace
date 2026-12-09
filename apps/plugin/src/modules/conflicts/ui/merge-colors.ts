// Syntax colours for the three merge columns. A column is one text made of its segments' lines in
// order, so it is scanned as a whole (a block comment opened in one segment still colours the next)
// and only the rows that get rendered are ever tokenised.
import { languageFor } from '../../../core/ui/syntax/syntax.languages.ts'
import { createLineHighlighter, plainHtml } from '../../../core/ui/syntax/syntax.render.ts'
import { resultLines, type Merge, type MergeSide } from './merge-model.ts'
import { linesOfSide, withoutBreak, type SegmentColors } from './merge-render.ts'

export type MergeColumn = MergeSide | 'result'

/** The language a conflicted file is coloured with, from its path. */
export const mergeLanguage = (path: string) => languageFor(path)

/**
 * Colours of one column for the merge as it is now. The Result changes with every decision, so build
 * it again after one; Yours and Theirs never change within a session.
 */
export const columnColors = (
  m: Merge,
  column: MergeColumn,
  lang: ReturnType<typeof mergeLanguage>,
): SegmentColors => {
  const rows: string[] = []
  const firstRow: number[] = []
  const counts: number[] = []
  m.segments.forEach((_, i) => {
    const lines = column === 'result' ? resultLines(m, i) : linesOfSide(m, i, column)
    firstRow.push(rows.length)
    counts.push(lines.length)
    for (const line of lines) rows.push(withoutBreak(line))
  })
  const painter = createLineHighlighter(rows.length, (at) => ({ text: rows[at], lang }))
  return (segment) =>
    Array.from(
      { length: counts[segment] },
      (_, k) => painter.html(firstRow[segment] + k) ?? plainHtml(rows[firstRow[segment] + k]),
    )
}

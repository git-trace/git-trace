// Syntax colours for the rows of a diff: the language of each row comes from the file header above
// it, and one cached highlighter serves the virtual list, so only rows that scroll into view are
// ever scanned.
import { languageFor } from '../../../core/ui/syntax/syntax.languages.ts'
import { createLineHighlighter, type RowInput } from '../../../core/ui/syntax/syntax.render.ts'
import type { Language } from '../../../core/ui/syntax/syntax.types.ts'
import type { DiffRow, ParsedDiff } from './diff-parse.ts'

/** HTML of the code of row i without its leading sign; null when the row holds no code. */
export type DiffHighlighter = (i: number, mark?: DiffRow['mark']) => string | null

/** git quotes odd names ("b/a b.ts"): the closing quote is no part of the extension. */
const cleanPath = (path: string): string => path.replace(/"$/, '')

/** The language of every row: that of the file whose header precedes it, else that of fallbackPath. */
const rowLanguages = (parsed: ParsedDiff, fallbackPath: string | undefined): Language[] => {
  let lang = languageFor(fallbackPath ?? '')
  let next = 0
  return parsed.rows.map((_row, i) => {
    while (next < parsed.files.length && parsed.files[next].at <= i) {
      lang = languageFor(cleanPath(parsed.files[next].path))
      next++
    }
    return lang
  })
}

const SIGN = 1

/**
 * Removed lines belong to the old text and added lines to the new one, so a comment or string
 * opened in one never colours the other; context lines belong to both. State restarts at every
 * hunk, because the lines between two hunks are not in the diff.
 */
export const createDiffHighlighter = (
  parsed: ParsedDiff,
  fallbackPath?: string,
): DiffHighlighter => {
  const langs = rowLanguages(parsed, fallbackPath)
  const { rows } = parsed
  const rowAt = (i: number): RowInput | null => {
    const row = rows[i]
    if (row.kind !== 'add' && row.kind !== 'del' && row.kind !== 'ctx') return null
    const side = row.kind === 'add' ? 'new' : row.kind === 'del' ? 'old' : undefined
    return { text: row.text.slice(SIGN), lang: langs[i], side }
  }
  const lines = createLineHighlighter(rows.length, rowAt)
  // A mark is in the coordinates of the whole text, sign included.
  return (i, mark) => lines.html(i, mark && [mark[0] - SIGN, mark[1] - SIGN])
}

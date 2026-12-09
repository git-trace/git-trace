// HTML of the blame and history tab: blame rows (one per line, built on demand for the virtual list)
// with the commit in a gutter coloured by commit and by age, and the history rows.
import type { Blame, FileCommit } from '#src/modules/blame/blame.types.ts'
import { esc, laneColor, relativeTime } from '../../../core/ui/format.utils.ts'
import { languageFor } from '../../../core/ui/syntax/syntax.languages.ts'
import { createLineHighlighter } from '../../../core/ui/syntax/syntax.render.ts'

/** Pixel height of a blame row; the virtual list needs every row to be exactly this tall. */
export const BLAME_ROW_H = 20
/** Room after the longest line, in pixels. */
const CODE_PAD = 24
const TAB_WIDTH = 4

export const isUncommitted = (hash: string): boolean => /^0+$/.test(hash)

/** How recent each commit is among the file's commits: 0 the oldest, 1 the newest. */
export const commitAges = (b: Blame): number[] => {
  let min = Infinity
  let max = -Infinity
  for (const c of b.commits) {
    if (isUncommitted(c.hash)) continue
    min = Math.min(min, c.time)
    max = Math.max(max, c.time)
  }
  return b.commits.map((c) =>
    isUncommitted(c.hash) || !(max > min) ? 1 : (c.time - min) / (max - min),
  )
}

/**
 * One colour per commit, from the graph palette and chosen by the commit's hash, so the same commit
 * has the same colour in every blame of every file. The first hex digits of a hash are uniform.
 */
export const commitColor = (hash: string): string =>
  laneColor(Number.parseInt(hash.slice(0, 8), 16) || 0)

/** Width of the longest line in characters, a tab counting as the tab size. */
const widestLine = (b: Blame): number => {
  let widest = 0
  for (const line of b.lines) {
    const tabs = line.text.includes('\t') ? line.text.split('\t').length - 1 : 0
    widest = Math.max(widest, line.text.length + tabs * (TAB_WIDTH - 1))
  }
  return widest
}

export type BlameRows = {
  /** CSS minimum width of the list, for sideways scrolling. */
  width: string
  /** HTML of row i; selected is the index (in Blame.commits) of the picked commit, or -1. */
  html: (i: number, selected: number) => string
}

/**
 * The rows of a blame as a function of the row index. Colours come from a lazy highlighter, so
 * only rows that scroll into view are scanned. The gutter names a commit on the first line of each
 * run of its lines; every row carries the commit's colour (--cc, the bar) and its age (--a, the heat).
 */
export const createBlameRows = (b: Blame, now = Date.now()): BlameRows => {
  const ages = commitAges(b)
  const colors = b.commits.map((c) => (isUncommitted(c.hash) ? '' : commitColor(c.hash)))
  const lang = languageFor(b.path)
  const code = createLineHighlighter(b.lines.length, (i) => ({ text: b.lines[i].text, lang }))

  const cell = (name: string, value: string): string =>
    `<span class="p-blame_${name}">${esc(value)}</span>`

  const gutter = (c: number): string => {
    const commit = b.commits[c]
    if (!commit || isUncommitted(commit.hash))
      return '<span class="p-blame_who">Not committed yet</span>'
    const hash = `<b>${commit.hash.slice(0, 7)}</b>`
    return hash + cell('who', commit.author) + cell('when', relativeTime(commit.time, now))
  }

  return {
    width: `calc(${widestLine(b)}ch + var(--gut-w) + var(--no-w) + ${CODE_PAD}px)`,
    html: (i, selected) => {
      const line = b.lines[i]
      const c = line.c
      const first = i === 0 || b.lines[i - 1].c !== c
      const commit = b.commits[c]
      const fresh = !commit || isUncommitted(commit.hash)
      const cls = `p-blame_row c-heat${first ? ' is-first' : ''}${fresh ? ' is-new' : ''}${c === selected ? ' is-sel' : ''}`
      const vars = `--a:${(ages[c] ?? 1).toFixed(2)}${colors[c] ? `;--cc:${colors[c]}` : ''}`
      const title = first && commit ? ` title="${esc(commit.summary)}"` : ''
      return `<div class="${cls}" data-c="${c}" style="${vars}"><span class="p-blame_gut"${title}>${first ? gutter(c) : ''}</span><span class="p-blame_no">${i + 1}</span><span class="p-blame_code">${code.html(i)}</span></div>`
    },
  }
}

/** Where a history row's file was, when its name differs from the one asked for. */
const nameNote = (c: FileCommit, asked: string): string => {
  if (c.oldPath) return `renamed from ${c.oldPath}`
  return c.path === asked ? '' : `as ${c.path}`
}

const histCell = (name: string, value: string, hint = ''): string =>
  `<span class="p-hist_${name}"${hint && ` title="${esc(hint)}"`}>${esc(value)}</span>`

/** History rows from index from; path is the file asked for, to call out older names. */
export const historyHtml = (
  commits: FileCommit[],
  from: number,
  path: string,
  now = Date.now(),
): string =>
  commits
    .map((c, k) => {
      const state = c.status === '?' ? 'N' : c.status
      const note = nameNote(c, path)
      const main = histCell('subject', c.subject) + (note ? histCell('path', note) : '')
      return [
        `<div class="p-hist_row" data-i="${from + k}">`,
        `<span class="c-st is-${esc(state)}">${esc(state)}</span>`,
        `<span class="p-hist_main">${main}</span>`,
        histCell('who', c.author),
        histCell('when', relativeTime(c.time, now), new Date(c.time).toLocaleString()),
        `<code class="p-hist_hash">${c.hash.slice(0, 7)}</code>`,
        '</div>',
      ].join('')
    })
    .join('')

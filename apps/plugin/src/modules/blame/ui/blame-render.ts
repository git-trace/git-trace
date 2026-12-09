// HTML of the blame and history tab: blame lines with their commit in a gutter, history rows.
import type { Blame, FileCommit } from '#src/modules/blame/blame.types.ts'
import { esc, relativeTime } from '../../../core/ui/format.utils.ts'

export const isUncommitted = (hash: string): boolean => /^0+$/.test(hash)

/** How recent each commit is among the file's commits: 0 the oldest, 1 the newest. */
export const commitAges = (b: Blame): number[] => {
  const times = b.commits.filter((c) => !isUncommitted(c.hash)).map((c) => c.time)
  const min = Math.min(...times)
  const max = Math.max(...times)
  return b.commits.map((c) =>
    isUncommitted(c.hash) || !(max > min) ? 1 : (c.time - min) / (max - min),
  )
}

/** One row per line; the gutter names the commit on the first line of each run of its lines. */
export const blameHtml = (b: Blame, now = Date.now()): string => {
  const ages = commitAges(b)
  let prev = -1
  return b.lines
    .map((l, i) => {
      const c = b.commits[l.c]
      const first = l.c !== prev
      prev = l.c
      const fresh = !c || isUncommitted(c.hash)
      let gut = ''
      if (first && fresh) gut = '<span class="p-blame_who">Not committed yet</span>'
      else if (first)
        gut = `<b>${c.hash.slice(0, 7)}</b><span class="p-blame_who">${esc(c.author)}</span><span class="p-blame_when">${esc(relativeTime(c.time, now))}</span>`
      const cls = `p-blame_row${first ? ' is-first' : ''}${fresh ? ' is-new' : ''}`
      const title = first && c ? ` title="${esc(c.summary)}"` : ''
      return `<div class="${cls}" data-c="${l.c}" style="--a:${(ages[l.c] ?? 1).toFixed(2)}"><span class="p-blame_gut"${title}>${gut}</span><span class="p-blame_no">${i + 1}</span><span class="p-blame_code">${esc(l.text)}</span></div>`
    })
    .join('')
}

/** History rows from index from; path is the file asked for, to call out older names. */
export const historyHtml = (
  commits: FileCommit[],
  from: number,
  path: string,
  now = Date.now(),
): string =>
  commits
    .map((c, k) => {
      const st = c.status === '?' ? 'N' : c.status
      let where = ''
      if (c.oldPath) where = `renamed from ${c.oldPath}`
      else if (c.path !== path) where = `as ${c.path}`
      return `<div class="p-hist_row" data-i="${from + k}">
        <span class="c-st is-${esc(st)}">${esc(st)}</span>
        <span class="p-hist_main"><span class="p-hist_subject">${esc(c.subject)}</span>${where ? `<span class="p-hist_path">${esc(where)}</span>` : ''}</span>
        <span class="p-hist_who">${esc(c.author)}</span>
        <span class="p-hist_when" title="${esc(new Date(c.time).toLocaleString())}">${esc(relativeTime(c.time, now))}</span>
        <code class="p-hist_hash">${c.hash.slice(0, 7)}</code>
      </div>`
    })
    .join('')

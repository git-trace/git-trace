// The diff pane: a virtual list of diff lines with old and new numbers, the changed span of each
// replaced line marked, and sideways scrolling instead of wrapping.
import type { DiffResult } from '#src/modules/diff/diff.types.ts'
import { type DiffRow, diffStats, parseDiff } from './diff-parse.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { DIFF_ROW_H } from '../../../core/ui/ui.constants.ts'
import { createVirtualList, type VirtualList } from '../../../core/ui/virtual-list.ts'

const lists = new WeakMap<HTMLElement, VirtualList>()

const codeHtml = (r: DiffRow): string => {
  if (!r.mark) return esc(r.text) || ' '
  const [a, b] = r.mark
  return `${esc(r.text.slice(0, a))}<mark>${esc(r.text.slice(a, b))}</mark>${esc(r.text.slice(b))}`
}

const rowHtml = (r: DiffRow, i: number): string =>
  `<div class="c-diff_row is-${r.kind}" data-i="${i}"><span class="c-diff_ln">${r.old ?? ''}</span><span class="c-diff_ln">${
    r.new ?? ''
  }</span><span class="c-diff_code">${codeHtml(r)}</span></div>`

/** A one-line state for the diff host: loading, an error, nothing selected. */
export const diffMessage = (host: HTMLElement, text: string): void => {
  lists.get(host)?.destroy()
  lists.delete(host)
  delete host.dataset.sig
  host.innerHTML = `<div class="c-diff_info">${esc(text)}</div>`
}

/**
 * Shows a diff in host (the scrolling element). When the same diff is shown again (a background
 * refresh), nothing is redrawn and the scroll position stays.
 */
export const showDiff = (
  host: HTMLElement,
  res: DiffResult,
  opts: { files?: boolean } = {},
): { add: number; del: number } => {
  const parsed = parseDiff(res.diff, {
    truncated: res.truncated,
    binary: res.binary,
    files: opts.files,
  })
  const stats = diffStats(parsed.rows)
  const sig = `${res.diff.length}:${res.truncated}:${res.diff}`
  if (host.dataset.sig === sig && lists.has(host)) return stats
  const keep = host.dataset.sig !== undefined && lists.has(host) ? host.scrollTop : 0
  lists.get(host)?.destroy()
  host.dataset.sig = sig
  const { rows } = parsed
  const list = createVirtualList({
    scroller: host,
    rowHeight: DIFF_ROW_H,
    render: (i) => rowHtml(rows[i], i),
  })
  lists.set(host, list)
  // Line numbers take 2 × 5ch; the code column is as wide as the longest line.
  list.setWidth(`calc(${parsed.maxChars + 2}ch + 10ch + 24px)`)
  list.setCount(rows.length)
  host.scrollTop = keep
  return stats
}

/** "+12 −3" for a diff header. */
export const statsHtml = (s: { add: number; del: number }): string =>
  s.add || s.del
    ? `<span class="c-stats"><span class="is-add">+${s.add}</span><span class="is-del">−${s.del}</span></span>`
    : ''

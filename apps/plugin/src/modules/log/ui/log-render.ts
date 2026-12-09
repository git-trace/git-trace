// HTML of one log row: the graph cell as inline SVG, ref badges, subject, author and date.
import type { Commit, Ref } from '#src/core/shared/git.types.ts'
import { icon } from '../../../core/ui/dom.utils.ts'
import { esc, laneColor, shortDate } from '../../../core/ui/format.utils.ts'
import type { GraphRow } from '#src/modules/log/ui/graph-layout.ts'
import { splitRemote } from '../../../shell/panel.store.ts'
import { LANE_W, LOG_ROW_H } from '../../../core/ui/ui.constants.ts'

/** A lane segment: straight when vertical, an S-curve when it changes lane. */
const seg = (x1: number, y1: number, x2: number, y2: number, color: string): string => {
  if (x1 === x2) return `<path d="M${x1} ${y1}V${y2}" stroke="${color}"/>`
  const ym = (y1 + y2) / 2
  return `<path d="M${x1} ${y1}C${x1} ${ym} ${x2} ${ym} ${x2} ${y2}" stroke="${color}"/>`
}

export const graphSvg = (row: GraphRow, commit: Commit, isHead: boolean): string => {
  const x = (c: number): number => c * LANE_W + LANE_W / 2 + 4
  const mid = LOG_ROW_H / 2
  const w = Math.max(row.width, 1) * LANE_W + 8
  // Lines run a pixel past the row so neighbouring rows join without a seam.
  const top = -1
  const bottom = LOG_ROW_H + 1
  let s = `<svg width="${w}" height="${LOG_ROW_H}" stroke-width="2" fill="none" stroke-linecap="round" aria-hidden="true">`
  for (const p of row.passes) s += seg(x(p.col), top, x(p.col), bottom, laneColor(p.color))
  for (const m of row.merges) s += seg(x(m.from), top, x(row.col), mid, laneColor(m.color))
  if (row.hasTop) s += seg(x(row.col), top, x(row.col), mid, laneColor(row.color))
  for (const p of row.parents) s += seg(x(row.col), mid, x(p.to), bottom, laneColor(p.color))
  const cx = x(row.col)
  const c = laneColor(row.color)
  const bg = 'var(--orca-background)'
  if (isHead)
    s += `<circle cx="${cx}" cy="${mid}" r="6.5" fill="${c}" fill-opacity=".22" stroke="none"/><circle cx="${cx}" cy="${mid}" r="4" fill="${c}" stroke="${bg}" stroke-width="1.5"/>`
  else if (commit.parents.length > 1)
    s += `<circle cx="${cx}" cy="${mid}" r="3.4" fill="${bg}" stroke="${c}" stroke-width="2"/>`
  else s += `<circle cx="${cx}" cy="${mid}" r="3.6" fill="${c}" stroke="${bg}" stroke-width="1.2"/>`
  return s + '</svg>'
}

/**
 * Ref labels in the colour of the commit's lane, joining a local branch with its remote twin
 * ("origin & main"). The icon tells the kind: branch, remote, tag.
 */
export const refBadges = (refs: Ref[], lane = 0): string => {
  if (!refs.length) return ''
  const style = `style="--lane:${laneColor(lane)}"`
  const locals = refs.filter((r) => r.type === 'local')
  const remotes = refs.filter((r) => r.type === 'remote')
  const used = new Set<string>()
  const out: string[] = []
  if (refs.some((r) => r.type === 'head'))
    out.push(
      `<span class="c-ref is-head" ${style} title="Detached HEAD">${icon('head')}HEAD</span>`,
    )
  for (const l of locals) {
    const twins = remotes.filter((r) => splitRemote(r.name).branch === l.name)
    twins.forEach((t) => used.add(t.name))
    const label = twins.length
      ? `${twins.map((t) => splitRemote(t.name).remote).join(' & ')} & ${l.name}`
      : l.name
    const tip = l.current ? `${label} (current branch)` : label
    out.push(
      `<span class="c-ref is-local${l.current ? ' is-current' : ''}" ${style} title="${esc(tip)}">${icon('branch')}<span>${esc(label)}</span></span>`,
    )
  }
  for (const r of remotes)
    if (!used.has(r.name))
      out.push(
        `<span class="c-ref is-remote" ${style} title="${esc(r.name)}">${icon('cloud')}<span>${esc(r.name)}</span></span>`,
      )
  for (const r of refs)
    if (r.type === 'tag')
      out.push(
        `<span class="c-ref is-tag" title="Tag ${esc(r.name)}">${icon('tag')}<span>${esc(r.name)}</span></span>`,
      )
  return `<span class="c-refs">${out.join('')}</span>`
}

export const logRowHtml = (
  i: number,
  c: Commit,
  row: GraphRow,
  o: { selected: boolean; headSha: string | null | undefined; narrow: boolean },
): string => {
  const cls = [
    'c-log_row',
    c.parents.length > 1 ? 'is-merge' : '',
    o.selected ? 'is-selected' : '',
  ].join(' ')
  return (
    `<div class="${cls}" data-i="${i}" role="row" aria-selected="${o.selected}" style="--lane:${laneColor(row.color)}">` +
    `<div class="c-log_graph">${graphSvg(row, c, c.hash === o.headSha)}</div>` +
    `<div class="c-log_subject">${refBadges(c.refs, row.color)}<span class="c-log_text" title="${esc(c.subject)}">${esc(c.subject)}</span></div>` +
    `<div class="c-log_author" title="${esc(c.author)} <${esc(c.email)}>">${esc(c.author)}</div>` +
    `<div class="c-log_date" title="${esc(new Date(c.time).toLocaleString())}">${esc(shortDate(c.time, o.narrow))}</div></div>`
  )
}

export const LOADING_ROW =
  '<div class="c-log_row is-more" role="row"><span class="c-spinner"></span>Loading older commits</div>'

// Markup of one log row: the graph cell (inline SVG), ref chips, subject, author and date.
import type { Commit, Ref } from '#src/core/shared/git.types.ts'
import type { IconName } from '#src/core/ui/icons.constants.ts'
import type { GraphRow } from '#src/modules/log/ui/graph-layout.ts'
import { icon } from '../../../core/ui/dom.utils.ts'
import { esc, laneColor, shortDate } from '../../../core/ui/format.utils.ts'
import { splitRemote } from '../../../shell/panel.store.ts'
import { LANE_W, LOG_ROW_H } from '../../../core/ui/ui.constants.ts'
import { avatarHtml } from '../../avatars/ui/avatar.view.ts'
import { classes, tag } from './markup.ts'

// ---- graph cell ----

type Point = [x: number, y: number]

const EDGE_PAD = 4
// Lines overshoot the row by a pixel at both ends so that neighbouring rows meet without a seam.
const ROW_TOP = -1
const ROW_BOTTOM = LOG_ROW_H + 1
const ROW_MIDDLE = LOG_ROW_H / 2
const PAGE_BACKGROUND = 'var(--orca-background)'

const laneX = (lane: number): number => lane * LANE_W + LANE_W / 2 + EDGE_PAD

/** A line between two points of the cell: straight within a lane, an S-curve from lane to lane. */
const line = ([x1, y1]: Point, [x2, y2]: Point, color: string): string => {
  const halfway = (y1 + y2) / 2
  const d =
    x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${halfway} ${x2} ${halfway} ${x2} ${y2}`
  return tag('path', { d, stroke: color })
}

type Dot = { x: number; color: string; isHead: boolean; isMerge: boolean }

/** The commit's dot: ringed for HEAD, hollow for a merge commit, solid for the rest. */
const dot = ({ x, color, isHead, isMerge }: Dot): string => {
  const circle = (r: number, attrs: Record<string, string | number>): string =>
    tag('circle', { cx: x, cy: ROW_MIDDLE, r, ...attrs })
  if (isHead) {
    return (
      circle(6.5, { fill: color, 'fill-opacity': '.22', stroke: 'none' }) +
      circle(4, { fill: color, stroke: PAGE_BACKGROUND, 'stroke-width': 1.5 })
    )
  }
  if (isMerge) return circle(3.4, { fill: PAGE_BACKGROUND, stroke: color, 'stroke-width': 2 })
  return circle(3.6, { fill: color, stroke: PAGE_BACKGROUND, 'stroke-width': 1.2 })
}

export const graphSvg = (row: GraphRow, commit: Commit, isHead: boolean): string => {
  const dotX = laneX(row.col)
  const color = (index: number): string => laneColor(index)
  const pieces = [
    ...row.passes.map((s) =>
      line([laneX(s.col), ROW_TOP], [laneX(s.col), ROW_BOTTOM], color(s.color)),
    ),
    ...row.merges.map((m) => line([laneX(m.from), ROW_TOP], [dotX, ROW_MIDDLE], color(m.color))),
    row.hasTop ? line([dotX, ROW_TOP], [dotX, ROW_MIDDLE], color(row.color)) : '',
    ...row.parents.map((p) => line([dotX, ROW_MIDDLE], [laneX(p.to), ROW_BOTTOM], color(p.color))),
    dot({ x: dotX, color: color(row.color), isHead, isMerge: commit.parents.length > 1 }),
  ]
  const svgAttrs = {
    width: Math.max(row.width, 1) * LANE_W + 2 * EDGE_PAD,
    height: LOG_ROW_H,
    'stroke-width': 2,
    fill: 'none',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
  }
  return tag('svg', svgAttrs, pieces.join(''))
}

// ---- ref chips ----

type Chip = { kind: string; title: string; glyph: IconName; text: string; tinted: boolean }

const laneStyle = (lane: number): string => `--lane:${laneColor(lane)}`

const chipHtml = (chip: Chip, lane: number): string =>
  tag(
    'span',
    {
      class: `c-ref is-${chip.kind}`,
      style: chip.tinted ? laneStyle(lane) : undefined,
      title: chip.title,
    },
    icon(chip.glyph) + tag('span', {}, esc(chip.text)),
  )

/** The chip of a local branch; its text also names the remote branches that sit on the same commit. */
const localChip = (branch: Ref, remoteTwins: Ref[]): Chip => {
  const text = [...remoteTwins.map((t) => splitRemote(t.name).remote), branch.name].join(' & ')
  return {
    kind: classes('local', branch.current && 'is-current'),
    title: branch.current ? `${text} (current branch)` : text,
    glyph: 'branch',
    text,
    tinted: true,
  }
}

/**
 * Ref chips in the colour of the commit's lane. A local branch and the remote branches of the same
 * name share one chip ("origin & main"); the icon tells branch, remote and tag apart.
 */
export const refBadges = (refs: Ref[], lane = 0): string => {
  if (refs.length === 0) return ''
  const ofType = (type: Ref['type']): Ref[] => refs.filter((r) => r.type === type)
  const remotes = ofType('remote')
  const absorbed = new Set<string>()
  const chips: string[] = []

  if (ofType('head').length > 0) {
    chips.push(
      tag(
        'span',
        { class: 'c-ref is-head', style: laneStyle(lane), title: 'Detached HEAD' },
        icon('head') + 'HEAD',
      ),
    )
  }
  for (const branch of ofType('local')) {
    const sameName = remotes.filter((r) => splitRemote(r.name).branch === branch.name)
    sameName.forEach((r) => absorbed.add(r.name))
    chips.push(chipHtml(localChip(branch, sameName), lane))
  }
  for (const remote of remotes) {
    if (absorbed.has(remote.name)) continue
    chips.push(
      chipHtml(
        { kind: 'remote', title: remote.name, glyph: 'cloud', text: remote.name, tinted: true },
        lane,
      ),
    )
  }
  for (const tagRef of ofType('tag')) {
    chips.push(
      chipHtml(
        {
          kind: 'tag',
          title: `Tag ${tagRef.name}`,
          glyph: 'tag',
          text: tagRef.name,
          tinted: false,
        },
        lane,
      ),
    )
  }
  return tag('span', { class: 'c-refs' }, chips.join(''))
}

// ---- row ----

export type LogRowContext = {
  selected: boolean
  headSha: string | null | undefined
  narrow: boolean
}

export const logRowHtml = (
  index: number,
  commit: Commit,
  row: GraphRow,
  ctx: LogRowContext,
): string => {
  const cell = (cls: string, attrs: Record<string, string>, inner: string): string =>
    tag('div', { class: cls, ...attrs }, inner)
  const subject = esc(commit.subject)
  const cells = [
    cell('c-log_graph', {}, graphSvg(row, commit, commit.hash === ctx.headSha)),
    cell(
      'c-log_subject',
      {},
      refBadges(commit.refs, row.color) +
        tag('span', { class: 'c-log_text', title: commit.subject }, subject),
    ),
    cell(
      'c-log_author',
      { title: `${commit.author} <${commit.email}>` },
      avatarHtml(commit.author, commit.email, 'row') + esc(commit.author),
    ),
    cell(
      'c-log_date',
      { title: new Date(commit.time).toLocaleString() },
      esc(shortDate(commit.time, ctx.narrow)),
    ),
  ]
  const attrs = {
    class: classes(
      'c-log_row',
      commit.parents.length > 1 && 'is-merge',
      ctx.selected && 'is-selected',
    ),
    'data-i': index,
    role: 'row',
    'aria-selected': String(ctx.selected),
    style: laneStyle(row.color),
  }
  return tag('div', attrs, cells.join(''))
}

export const LOADING_ROW =
  '<div class="c-log_row is-more" role="row"><span class="c-spinner"></span>Loading older commits</div>'

// The sections of the changes list (conflicts, staged, unstaged, unversioned) with the icon buttons
// of each section header and each row, and the HTML that lays them out.
import { esc } from '../../../core/ui/format.utils.ts'
import type { ChangeGroup, ChangeRow } from '../../../shell/panel.store.ts'
import { fileRowHtml } from '../../log/ui/file-row.view.ts'
import { tag } from '../../log/ui/markup.ts'
import { iconBtn } from '../../stash/ui/stash.view.ts'
import { rowKey } from './changes.dom.ts'

type Control = {
  glyph: Parameters<typeof iconBtn>[0]
  tip: string
  /** Value of data-a: which handler runs on click. */
  action: string
  /** Further data-* attributes of the button, without the prefix. */
  data?: Record<string, string>
}

type SectionSpec = {
  group: ChangeGroup
  title: string
  /** Buttons in the section header: they act on the whole group. */
  bulk: Control[]
  /** Buttons at the end of each row. */
  perRow: Control[]
}

const SECTION_SPECS: SectionSpec[] = [
  {
    group: 'conflicts',
    title: 'Merge Conflicts',
    bulk: [{ glyph: 'merge', tip: 'Resolve conflicts…', action: 'resolveAll' }],
    perRow: [
      { glyph: 'merge', tip: 'Merge…', action: 'merge' },
      { glyph: 'plus', tip: 'Mark as resolved (stage)', action: 'stage' },
    ],
  },
  {
    group: 'staged',
    title: 'Staged',
    bulk: [{ glyph: 'minus', tip: 'Unstage all', action: 'unstageAll' }],
    perRow: [{ glyph: 'minus', tip: 'Unstage', action: 'unstage' }],
  },
  {
    group: 'unstaged',
    title: 'Changes',
    bulk: [
      { glyph: 'plus', tip: 'Stage all changes', action: 'stageGroup', data: { g: 'unstaged' } },
      { glyph: 'undo', tip: 'Rollback all changes…', action: 'discardGroup' },
    ],
    perRow: [
      { glyph: 'plus', tip: 'Stage', action: 'stage' },
      { glyph: 'undo', tip: 'Rollback…', action: 'discard' },
    ],
  },
  {
    group: 'untracked',
    title: 'Unversioned Files',
    bulk: [
      { glyph: 'plus', tip: 'Add all to Git', action: 'stageGroup', data: { g: 'untracked' } },
    ],
    perRow: [
      { glyph: 'plus', tip: 'Add to Git', action: 'stage' },
      { glyph: 'trash', tip: 'Delete…', action: 'discard' },
    ],
  },
]

const dataAttributes = (pairs: Record<string, string | number>): string =>
  Object.entries(pairs)
    .map(([name, value]) => `data-${name}="${value}"`)
    .join(' ')

const controlHtml = (c: Control, rowIndex?: number): string => {
  const pairs: Record<string, string | number> = { a: c.action, ...c.data }
  if (rowIndex !== undefined) pairs.i = rowIndex
  return iconBtn(c.glyph, c.tip, dataAttributes(pairs))
}

export type SectionsView = {
  html: string
  /** The rows in the order they were drawn: the n-th row carries data-i="n". */
  rows: ChangeRow[]
}

/** Draws every non-empty section; `selectedKey` is the row to mark as selected. */
export const buildSections = (
  groups: Record<ChangeGroup, ChangeRow[]>,
  selectedKey: string | null,
): SectionsView => {
  const rows: ChangeRow[] = []
  const html = SECTION_SPECS.map((spec) => {
    const members = groups[spec.group]
    if (members.length === 0) return ''
    const rowsHtml = members.map((row) => {
      const at = rows.push(row) - 1
      const buttons = spec.perRow.map((c) => controlHtml(c, at)).join('')
      const actions = tag('span', { class: 'c-file_acts' }, buttons)
      return fileRowHtml(row, at, actions, selectedKey === rowKey(row))
    })
    const header = [
      esc(spec.title),
      tag('span', { class: 'c-group_n' }, String(members.length)),
      tag('span', { class: 'l-spacer' }),
      spec.bulk.map((c) => controlHtml(c)).join(''),
    ]
    return tag('div', { class: `c-group is-${spec.group}` }, header.join('')) + rowsHtml.join('')
  })
  return { html: html.join(''), rows }
}

// Markup of one changed-file row (status letter, name, folder, line counts). Used by the commit
// details and by the Changes tab.
import type { ChangedFile } from '#src/core/shared/git.types.ts'
import { esc, splitPath } from '../../../core/ui/format.utils.ts'
import { STATUS_NAMES } from '../../../core/ui/ui.constants.ts'
import { classes, tag } from './markup.ts'

/** "+3 −1", or "bin" for a binary file; nothing when the counts were not read. */
const lineCountsHtml = (file: ChangedFile): string => {
  if (file.add === undefined) return ''
  if (file.add === null) return tag('span', { class: 'c-file_num c-muted' }, 'bin')
  const added = tag('span', { class: 'is-add' }, `+${file.add}`)
  const removed = tag('span', { class: 'is-del' }, `−${file.del}`)
  return tag('span', { class: 'c-file_num' }, added + removed)
}

export const fileRowHtml = (
  file: ChangedFile,
  index: number,
  extra = '',
  selected = false,
): string => {
  const { name, dir } = splitPath(file.path)
  // An untracked file is shown as "N" (new).
  const letter = file.status === '?' ? 'N' : file.status
  const statusName = STATUS_NAMES[file.status] ?? file.status
  const where = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path
  const cells = [
    tag('span', { class: `c-st is-${letter}`, 'aria-label': statusName }, esc(letter)),
    tag('span', { class: 'c-file_name' }, esc(name)),
    tag('span', { class: 'c-file_dir' }, esc(dir)),
    lineCountsHtml(file),
    extra,
  ]
  const attrs = {
    class: classes('c-file', selected && 'is-selected'),
    'data-i': index,
    title: `${statusName}: ${where}`,
  }
  return tag('div', attrs, cells.join(''))
}

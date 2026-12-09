// Markup of the Conflicts dialog. Pure functions of the data, so the controller only swaps innerHTML.
import type { ConflictInfo } from '#src/modules/conflicts/conflicts.types.ts'
import type { Operation } from '#src/core/shared/git.types.ts'
import { icon } from '../../../core/ui/dom.utils.ts'
import { esc, plural, splitPath } from '../../../core/ui/format.utils.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'

/** The dialog title: the stopped operation, or a generic one when nothing is running. */
export const titleFor = (op: Operation | null): string => (op ? OP_TITLES[op] : 'Conflicts')

const button = (action: string, label: string, primary = false): string =>
  `<button type="button" class="c-btn${primary ? ' is-primary' : ''}" data-cf="${action}">${label}</button>`

/** Buttons that end the stopped operation, shown once no file is left in conflict. */
const finishRow = (op: Operation | null): string => {
  if (!op) return ''
  const buttons =
    op === 'merge'
      ? [button('finish:commitMerge', 'Commit merge', true)]
      : [
          button('finish:continue', `Continue ${esc(OP_TITLES[op])}`, true),
          button('finish:skip', op === 'am' ? 'Skip this patch' : 'Skip this commit'),
        ]
  return `<div class="p-conflicts_finish">${buttons.join('')}</div>`
}

const fileRow = (path: string, type: string, index: number, selected: boolean): string => {
  const { name, dir } = splitPath(path)
  return [
    `<div class="p-conflicts_row${selected ? ' is-selected' : ''}" data-i="${index}" role="option" aria-selected="${selected}">`,
    `<span class="c-file_name">${esc(name)}</span>`,
    `<span class="c-file_dir">${esc(dir)}</span>`,
    `<span class="p-conflicts_type">${esc(type)}</span>`,
    '</div>',
  ].join('')
}

const sideNote = (who: string, label: string): string => `<span><b>${who}</b> ${esc(label)}</span>`

const fileList = (info: ConflictInfo, selected: ReadonlySet<string>): string => {
  const rows = info.files.map((f, k) => fileRow(f.path, f.type, k, selected.has(f.path)))
  return [
    '<div class="p-conflicts_sides">',
    sideNote('Yours', info.oursLabel),
    sideNote('Theirs', info.theirsLabel),
    '</div>',
    '<div class="p-conflicts_main">',
    `<div class="p-conflicts_list" role="listbox" aria-multiselectable="true" tabindex="0">${rows.join('')}</div>`,
    '<div class="p-conflicts_acts">',
    button('ours', 'Accept Yours'),
    button('theirs', 'Accept Theirs'),
    button('merge', 'Merge…', true),
    '</div></div>',
  ].join('')
}

const allResolved = (op: Operation | null): string =>
  `<p class="p-conflicts_done">${icon('check')} All conflicts are resolved.</p>${finishRow(op)}`

export const dialogHtml = (info: ConflictInfo, selected: ReadonlySet<string>): string => {
  const count = info.files.length
  const heading = titleFor(info.op) + (count ? ` · ${plural(count, 'conflicted file')}` : '')
  const body = count ? fileList(info, selected) : allResolved(info.op)
  return [
    '<div class="p-dialog p-conflicts" role="dialog" aria-modal="true" aria-label="Conflicts">',
    `<h3 class="p-dialog_title">${esc(heading)}</h3>${body}`,
    `<div class="p-dialog_buttons">${button('close', 'Close')}</div>`,
    '</div>',
  ].join('')
}

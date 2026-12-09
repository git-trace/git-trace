// Handles shared by the files of the Changes tab: its two containers, the key of a row, and the
// text of the empty diff pane.
import { $ } from '../../../core/ui/dom.utils.ts'
import type { ChangeRow } from '../../../shell/panel.store.ts'
import { emptyNotice } from '../../log/ui/markup.ts'

export const listEl = (): HTMLElement => $('#changesList')
export const diffEl = (): HTMLElement => $('#changesDiff')

/** Identifies a row across redraws: the same path can sit in two groups (staged and unstaged). */
export const rowKey = (row: ChangeRow): string => `${row.group}:${row.path}`

export const EMPTY_PANE_HTML = emptyNotice('No file selected', 'Pick a file to see its diff.')

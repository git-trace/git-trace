// The list half of the Changes tab: draws the sections, remembers which row is which, and tracks
// the selection.
import { changeGroups, state, type ChangeRow } from '../../../shell/panel.store.ts'
import { emptyNotice } from '../../log/ui/markup.ts'
import { stashSectionHtml } from '../../stash/ui/stash.view.ts'
import { showWorkingDiff } from './changes.diff-pane.ts'
import { listEl, rowKey } from './changes.dom.ts'
import { buildSections } from './changes.sections.ts'
import { paintCommitButtons } from './commit-box.ts'

// Rows as of the last draw; data-i on the elements indexes into this list.
let drawn: ChangeRow[] = []

export const rowAt = (index: string | undefined): ChangeRow | null => drawn[Number(index)] ?? null

export const findRowByKey = (key: string): ChangeRow | null =>
  drawn.find((row) => rowKey(row) === key) ?? null

/** Nothing is said about a working tree that was not read yet: it may well have changes. */
const emptyListHtml = (): string =>
  state.status
    ? emptyNotice('Working tree clean', 'Edits to tracked files and new files show up here.')
    : ''

export const renderChanges = (): void => {
  const view = buildSections(changeGroups(), state.changeSel)
  drawn = view.rows
  const host = listEl()
  const scrollTop = host.scrollTop
  const body = view.html || emptyListHtml()
  host.innerHTML = body + stashSectionHtml(view.rows.length > 0)
  host.scrollTop = scrollTop
  paintCommitButtons()
}

/** Remembers the selection (null for none) and clears the highlight; the caller marks the clicked element. */
export const setSelection = (key: string | null): void => {
  state.changeSel = key
  listEl()
    .querySelectorAll('.c-file.is-selected')
    .forEach((el) => el.classList.remove('is-selected'))
}

/** The palette command "select first change": selects the top row and shows its diff. */
export const selectFirstChange = (): void => {
  const top = drawn[0]
  if (!top) return
  setSelection(rowKey(top))
  renderChanges()
  void showWorkingDiff(top)
}

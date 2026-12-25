// Keeps the Changes tab current: reads the status, redraws list and banner, follows conflicts and
// stash leftovers, and keeps the open diff in step.
import { $ } from '../../../core/ui/dom.utils.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { emptyNotice } from '../../log/ui/markup.ts'
import { stashKey } from '../../stash/ui/stash.format.ts'
import { loadStashes } from '../../stash/ui/stash.view.ts'
import { refreshAll } from '../../workspaces/ui/workspace.controller.ts'
import { renderBanner } from './banner.view.ts'
import { clearChangesDiff, showWorkingDiff } from './changes.diff-pane.ts'
import { findRowByKey, renderChanges, setSelection } from './changes.list.ts'
import { nextStashFlags, panelBehindRepo } from './changes.logic.ts'

// Gives git a moment to settle before the rest of the panel is asked to catch up.
const CATCH_UP_DELAY_MS = 300

/** Applies the stash bookkeeping that follows from the new conflict count. */
const followStash = (conflicts: number): void => {
  const flags = nextStashFlags(
    { stashConflict: state.stashConflict, stashKept: state.stashKept },
    { conflicts, inProgress: state.status?.inProgress ?? null, lastOp: state.lastOp },
  )
  state.stashConflict = flags.stashConflict
  state.stashKept = flags.stashKept
}

/** Stores the new conflict count and returns the one it replaces (null before the first read). */
const swapConflictCount = (next: number): number | null => {
  const previous = state.conflictCount
  state.conflictCount = next
  return previous
}

/** The selected file's diff is redrawn in place, or dropped when the file has no changes left. */
const syncOpenDiff = (): void => {
  const selected = state.changeSel
  if (!selected || selected.startsWith('stash:')) return
  const row = findRowByKey(selected)
  if (row) {
    void showWorkingDiff(row, true)
    return
  }
  setSelection(null)
  clearChangesDiff(
    emptyNotice(
      'No changes left in this file',
      'It was committed, staged elsewhere or rolled back.',
    ),
  )
}

const paintCount = (files: number): void => {
  $('#changesCount').textContent = files > 0 ? String(files) : ''
}

/** Empties the tab for another repository, whose status is not known yet. */
export const resetChanges = (): void => {
  paintCount(0)
  renderBanner()
  renderChanges()
  clearChangesDiff()
}

/** Reads the status and brings everything that shows it up to date. */
export const loadStatus = async (): Promise<void> => {
  const askedFor = state.repo
  const fresh = await git('git.status')
  // The user switched repository while the request ran.
  if (askedFor !== state.repo) return
  state.status = fresh
  const signature = JSON.stringify(fresh)
  if (signature === state.sig.status) return
  state.sig.status = signature

  if (panelBehindRepo(state.branches, fresh)) setTimeout(() => void refreshAll(), CATCH_UP_DELAY_MS)
  paintCount(fresh.files.length)

  const conflicts = fresh.files.filter((f) => f.kind === 'conflict').length
  const conflictsBefore = swapConflictCount(conflicts)
  followStash(conflicts)
  renderBanner()

  // Conflicts that just appeared open the resolver, as the dialogs after other actions do.
  const justStopped = conflictsBefore === 0 && conflicts > 0
  if (justStopped && !conflictsDialog.isOpen()) void conflictsDialog.open()
  else void conflictsDialog.refresh()
  renderChanges()
  syncOpenDiff()
}

/** The stash list changed: redraw, and drop the diff of a stash that no longer exists. */
export const refreshStashes = async (): Promise<void> => {
  if (!(await loadStashes())) return
  const selected = state.changeSel
  const gone =
    selected !== null &&
    selected.startsWith('stash:') &&
    !state.stashes.some((s) => stashKey(s) === selected)
  if (gone) {
    setSelection(null)
    clearChangesDiff()
  }
  if (state.status) renderChanges()
}

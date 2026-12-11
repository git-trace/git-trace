// Shows the view a palette command (or the merge editor) asked the panel for.
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import { $ } from '../core/ui/dom.utils.ts'
import { openBranchPicker } from '../modules/branches/ui/branch-picker.view.ts'
import { openPullFrom } from '../modules/branches/ui/sync-menu.view.ts'
import { loadStatus, selectFirstChange } from '../modules/changes/ui/changes.view.ts'
import { conflictsDialog } from '../modules/conflicts/ui/conflicts.dialog.ts'
import { gotoCommit, selectRow } from '../modules/log/ui/log.view.ts'
import { openSwitcher } from '../modules/workspaces/ui/switcher.view.ts'
import { loadWorkspaces, pickWorkspace } from '../modules/workspaces/ui/workspace.controller.ts'
import { setTab } from './layout.ts'
import { state } from './panel.store.ts'

/** Makes the panel show another repository's workspace, without moving Orca's own selection. */
const focusRepo = async (repo: string | undefined): Promise<void> => {
  if (!repo || repo === state.repo) return
  if (state.workspaces.length === 0) await loadWorkspaces()
  await pickWorkspace(state.workspaces.find((w) => w.path === repo))
}

/** Selects the first change (Changes tab) or the first commit (otherwise), when there is one. */
const selectFirst = async (tab: ViewRequest['tab']): Promise<void> => {
  if (tab !== 'changes') {
    if (state.commits.length > 0) selectRow(0)
    return
  }
  try {
    await loadStatus()
  } catch {
    // a failed read leaves the old list; select from that
  }
  selectFirstChange()
}

export const showView = async (view: ViewRequest): Promise<void> => {
  // A view that names a repository lets scripts and screenshots pick the workspace to show.
  await focusRepo(view.repo)
  if (view.tab) setTab(view.tab)
  if (view.commit) return gotoCommit(view.commit)
  if (view.conflicts) return conflictsDialog.open()
  if (view.switcher) return openSwitcher()
  if (view.picker === 'checkout') return openBranchPicker($('#branchChip'))
  if (view.picker === 'pullFrom') return openPullFrom($('[data-act="syncMenu"]'))
  if (view.select === 'first') await selectFirst(view.tab)
}

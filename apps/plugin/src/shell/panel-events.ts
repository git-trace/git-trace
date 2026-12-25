// Connects the panel to the outside: worker events, Orca events, the window and the toolbar.
import { $, $$ } from '../core/ui/dom.utils.ts'
import { readJobs, watchJobs } from '../core/ui/jobs.service.ts'
import { onBusy, request } from '../core/ui/request.service.ts'
import { fetchAll, newBranch, pull, push } from '../modules/branches/ui/branch-ops.service.ts'
import { openBranchPicker } from '../modules/branches/ui/branch-picker.view.ts'
import { openSyncMenu } from '../modules/branches/ui/sync-menu.view.ts'
import { loadStatus } from '../modules/changes/ui/changes.view.ts'
import { loadBoard } from '../modules/worktrees/ui/board.view.ts'
import { toggleSwitcher } from '../modules/workspaces/ui/switcher.view.ts'
import { refreshAll, scheduleWorkspaces } from '../modules/workspaces/ui/workspace.controller.ts'
import { readSettings } from './panel-settings.ts'
import { state } from './panel.store.ts'
import { showView } from './view-request.ts'

/** Bursts of repo.changed events (one per git write) lead to a single refresh after this pause. */
const REFRESH_DEBOUNCE_MS = 250

const TOOLBAR: Record<string, () => unknown> = {
  fetch: fetchAll,
  pull,
  push: () => push(),
  syncMenu: () => openSyncMenu($('[data-act="syncMenu"]')),
  newBranch: () => newBranch('HEAD'),
  refresh: () => refreshAll(),
}

const ignore = (): undefined => undefined

const isSwitcherShortcut = (e: KeyboardEvent): boolean =>
  e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !(e.shiftKey || e.altKey)

let refreshTimer = 0

const scheduleRefresh = (): void => {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    void refreshAll()
    if (state.tab === 'board') void loadBoard(true)
  }, REFRESH_DEBOUNCE_MS)
}

const reloadOnFocus = (): void => {
  void readJobs().catch(ignore)
  if (!state.repo || state.acting) return
  void loadStatus().catch(ignore)
}

const onShortcut = (e: KeyboardEvent): void => {
  if (!isSwitcherShortcut(e)) return
  e.preventDefault()
  toggleSwitcher()
}

export const wireEvents = (): void => {
  orca.plugin.on('repo.changed', (change) => {
    if (!change || change.repo !== state.repo || state.acting) return
    // A fetch may end beside another action, and conflicts are never its doing.
    if (change.reason && change.reason !== 'fetch') state.lastOp = change.reason
    scheduleRefresh()
  })
  watchJobs()
  orca.plugin.on('settings.changed', () => void readSettings())
  orca.on('workspace.changed', scheduleWorkspaces)
  orca.plugin.on('workspaces.updated', scheduleWorkspaces)
  orca.plugin.on('ui.show', (asked) => {
    // Tell the worker that the panel is here, so that it stops holding the view for a later panel.
    void request('ui.pending').catch(() => null)
    void showView(asked ?? {})
  })
  // Coming back to the window: changes made in a terminal or an editor show up.
  addEventListener('focus', reloadOnFocus)
  document.addEventListener('keydown', onShortcut)
  const chip = $('#branchChip')
  chip.addEventListener('click', () => void openBranchPicker(chip))
  $$('[data-act]').forEach((button) => {
    button.addEventListener('click', () => void TOOLBAR[button.dataset.act as string]?.())
  })
  onBusy((busy) => ($('#busy').hidden = !busy))
}

// Git Trace panel entry: restores preferences, starts every view, connects the events and then
// loads the workspaces. A view requested before the panel existed is shown at the end.
import { applyIcons, readPref } from '../core/ui/dom.utils.ts'
import { readJobs } from '../core/ui/jobs.service.ts'
import { request } from '../core/ui/request.service.ts'
import { initTooltips } from '../core/ui/tooltip.ts'
import { PREF_KEYS } from '../core/ui/ui.constants.ts'
import { initBranchTree } from '../modules/branches/ui/branch-tree.view.ts'
import { initBanner } from '../modules/changes/ui/banner.view.ts'
import { initChanges } from '../modules/changes/ui/changes.view.ts'
import { initCommitBox } from '../modules/changes/ui/commit-box.ts'
import { initConflictsDialog } from '../modules/conflicts/ui/conflicts.dialog.ts'
import { initDetails, resetDetails } from '../modules/log/ui/details.view.ts'
import { initLog } from '../modules/log/ui/log.view.ts'
import { initSwitcher } from '../modules/workspaces/ui/switcher.view.ts'
import { loadWorkspaces } from '../modules/workspaces/ui/workspace.controller.ts'
import { initBoard } from '../modules/worktrees/ui/board.view.ts'
import { initJobs } from './jobs.view.ts'
import { initLayout } from './layout.ts'
import { wireEvents } from './panel-events.ts'
import { readSettings } from './panel-settings.ts'
import { state } from './panel.store.ts'
import { showView } from './view-request.ts'

const restorePrefs = (): void => {
  state.follow = readPref(PREF_KEYS.follow, true)
  state.lastPickedId = readPref<string | null>(PREF_KEYS.lastPicked, null)
  state.stashesOpen = readPref(PREF_KEYS.stashesOpen, true)
}

const restoreFavorites = async (): Promise<void> => {
  const stored = await orca.storage.get('favorites').catch(() => null)
  if (stored && typeof stored === 'object') state.favorites = stored as Record<string, string[]>
}

// Order matters: the layout must exist before the views measure it, and the placeholder of the
// details pane is drawn after every view has been started.
const STARTUP_STEPS: (() => void)[] = [
  applyIcons,
  initTooltips,
  initLayout,
  initLog,
  initDetails,
  initBranchTree,
  initChanges,
  initBoard,
  initCommitBox,
  initBanner,
  initJobs,
  initConflictsDialog,
  initSwitcher,
  resetDetails,
  wireEvents,
]

const start = async (): Promise<void> => {
  restorePrefs()
  STARTUP_STEPS.forEach((step) => step())
  await restoreFavorites()
  for (const load of [readSettings, loadWorkspaces]) await load()
  // Writes started before the panel was closed may still run, or have ended since.
  await readJobs().catch(() => undefined)
  // A command may have asked for a view while the panel was still loading.
  const waiting = await request('ui.pending', undefined, 5000).catch(() => null)
  if (waiting?.view) await showView(waiting.view)
}

void start()

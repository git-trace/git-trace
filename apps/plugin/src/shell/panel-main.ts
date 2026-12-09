// Git Trace panel entry: wires the views, follows Orca's workspaces and the worker's change events,
// and answers views asked for by palette commands.
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import { initBanner } from '../modules/changes/ui/banner.view.ts'
import { initBranchTree } from '../modules/branches/ui/branch-tree.view.ts'
import { fetchAll, newBranch, pull, push } from '../modules/branches/ui/branch-ops.service.ts'
import { initBoard, loadBoard } from '../modules/worktrees/ui/board.view.ts'
import { initChanges, loadStatus, selectFirstChange } from '../modules/changes/ui/changes.view.ts'
import { initCommitBox } from '../modules/changes/ui/commit-box.ts'
import { conflictsDialog, initConflictsDialog } from '../modules/conflicts/ui/conflicts.dialog.ts'
import { initDetails, renderDetailsEmpty } from '../modules/log/ui/details.view.ts'
import { $, $$, applyIcons, readPref } from '../core/ui/dom.utils.ts'
import { initTooltips } from '../core/ui/tooltip.ts'
import { initLayout, setTab } from './layout.ts'
import { gotoCommit, initLog, selectRow } from '../modules/log/ui/log.view.ts'
import { state } from './panel.store.ts'
import { onBusy, request } from '../core/ui/request.service.ts'
import {
  initSwitcher,
  openSwitcher,
  toggleSwitcher,
} from '../modules/workspaces/ui/switcher.view.ts'
import { PREF_KEYS } from '../core/ui/ui.constants.ts'
import {
  loadWorkspaces,
  pickWorkspace,
  refreshAll,
  scheduleWorkspaces,
} from '../modules/workspaces/ui/workspace.controller.ts'

const TOOLBAR: Record<string, () => unknown> = {
  fetch: fetchAll,
  pull,
  push: () => push(),
  newBranch: () => newBranch('HEAD'),
  refresh: () => refreshAll(),
}

/** A view asked for by a palette command or the merge editor. */
const showView = async (v: ViewRequest): Promise<void> => {
  // repo shows that workspace's Git without moving Orca (scripts and screenshots use it).
  if (v.repo && v.repo !== state.repo) {
    if (!state.workspaces.length) await loadWorkspaces()
    await pickWorkspace(state.workspaces.find((w) => w.path === v.repo))
  }
  if (v.tab) setTab(v.tab)
  if (v.commit) return gotoCommit(v.commit)
  if (v.conflicts) return conflictsDialog.open()
  if (v.switcher) return openSwitcher()
  if (v.select !== 'first') return
  if (v.tab === 'changes') {
    await loadStatus().catch(() => undefined)
    selectFirstChange()
  } else if (state.commits.length) selectRow(0)
}

const readSettings = async (): Promise<void> => {
  const size = Number(await orca.settings.get('logPageSize').catch(() => 0))
  if (size >= 50) state.pageSize = Math.min(size, 5000)
  state.diffInTab = (await orca.settings.get('diffOpen').catch(() => 'tab')) !== 'panel'
  $('#changesView').classList.toggle('is-tab-diff', state.diffInTab)
}

let changedTimer = 0
const wireEvents = (): void => {
  orca.plugin.on('repo.changed', (p) => {
    if (!p || p.repo !== state.repo || state.acting) return
    if (p.reason) state.lastOp = p.reason
    clearTimeout(changedTimer)
    changedTimer = setTimeout(() => {
      void refreshAll()
      if (state.tab === 'board') void loadBoard(true)
    }, 250)
  })
  // A new page size applies to the next page loaded; the commits shown stay.
  orca.plugin.on('settings.changed', () => void readSettings())
  orca.on('workspace.changed', scheduleWorkspaces)
  orca.plugin.on('workspaces.updated', scheduleWorkspaces)
  orca.plugin.on('ui.show', (view) => {
    void request('ui.pending').catch(() => null)
    void showView(view ?? {})
  })
  addEventListener('focus', () => {
    if (state.repo && !state.acting) void loadStatus().catch(() => undefined)
  })
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      toggleSwitcher()
    }
  })
  for (const b of $$('[data-act]'))
    b.addEventListener('click', () => void TOOLBAR[b.dataset.act as string]?.())
  onBusy((busy) => ($('#busy').hidden = !busy))
}

const init = async (): Promise<void> => {
  state.follow = readPref(PREF_KEYS.follow, true)
  state.lastPickedId = readPref<string | null>(PREF_KEYS.lastPicked, null)
  state.stashesOpen = readPref(PREF_KEYS.stashesOpen, true)
  applyIcons()
  initTooltips()
  initLayout()
  initLog()
  initDetails()
  initBranchTree()
  initChanges()
  initBoard()
  initCommitBox()
  initBanner()
  initConflictsDialog()
  initSwitcher()
  renderDetailsEmpty()
  wireEvents()
  const fav = await orca.storage.get('favorites').catch(() => null)
  if (fav && typeof fav === 'object') state.favorites = fav as Record<string, string[]>
  await readSettings()
  await loadWorkspaces()
  // A view asked for before the panel was loaded.
  const pending = await request('ui.pending', undefined, 5000).catch(() => null)
  if (pending?.view) await showView(pending.view)
}

void init()

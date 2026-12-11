// The "…" button at the end of the Fetch/Pull/Push group opens VS Code's Pull and Push menu here: Pull,
// Pull (Rebase), Pull from…, Push…, Push to…, Fetch and Checkout to…. Pull from… and Push to… pick a
// remote branch or a remote in a quick-pick.
import { $ } from '../../../core/ui/dom.utils.ts'
import { type MenuItem, closePopups, showMenu, toast } from '../../../core/ui/overlay.ts'
import { openQuickPick } from '../../../core/ui/quick-pick.ts'
import { state } from '../../../shell/panel.store.ts'
import { fetchAll, pull, push } from './branch-ops.service.ts'
import { openBranchPicker, readBranches } from './branch-picker.view.ts'
import {
  type Availability,
  pullFromItems,
  pushToItems,
  syncAvailability,
} from './sync-menu.utils.ts'

const PULL_FROM_PLACEHOLDER = 'Select a remote branch to pull into the current branch'
const PUSH_TO_PLACEHOLDER = 'Select a remote to push the current branch to'
const NO_REMOTE_BRANCHES = 'No remote branches: fetch first'

/** False, with a toast saying why, when the entry cannot run (asked from a command, say). */
const allowed = (can: Availability, title: string): boolean => {
  if (can.disabled) toast(title, can.why ?? '', { kind: 'warn' })
  return !can.disabled
}

/** Picks a remote branch and pulls it into the checked-out branch; the upstream stays as it is. */
export const openPullFrom = async (anchor: HTMLElement | null): Promise<void> => {
  if (!(await readBranches()) || !state.branches) return
  if (!allowed(syncAvailability(state.branches).pullFrom, 'Pull from')) return
  openQuickPick({
    anchor,
    placeholder: PULL_FROM_PLACEHOLDER,
    items: pullFromItems(state.branches),
    empty: NO_REMOTE_BRANCHES,
    onPick: (pick) => pull({ remote: pick.remote, branch: pick.branch }),
  })
}

/** Picks a remote and pushes the checked-out branch there, after the usual push dialog. */
const openPushTo = (anchor: HTMLElement | null): void => {
  const data = state.branches
  if (!data || !allowed(syncAvailability(data).pushTo, 'Push to')) return
  openQuickPick({
    anchor,
    placeholder: PUSH_TO_PLACEHOLDER,
    items: pushToItems(data),
    onPick: (remote) => push(undefined, remote),
  })
}

export const openSyncMenu = (button: HTMLElement): void => {
  // A Pull from… or Push to… picker open under the same button would stay behind the menu.
  closePopups()
  const can = syncAvailability(state.branches)
  const items: MenuItem[] = [
    { label: 'Pull', run: () => pull(), ...can.pull },
    { label: 'Pull (Rebase)', run: () => pull({ rebase: true }), ...can.pull },
    { label: 'Pull from…', run: () => openPullFrom(button), ...can.pullFrom },
    '-',
    { label: 'Push…', run: () => push() },
    { label: 'Push to…', run: () => openPushTo(button), ...can.pushTo },
    '-',
    { label: 'Fetch', run: () => fetchAll(), ...can.fetch },
    '-',
    { label: 'Checkout to…', run: () => openBranchPicker($('#branchChip')) },
  ]
  const at = button.getBoundingClientRect()
  showMenu({ clientX: at.left, clientY: at.bottom + 4 }, items)
}

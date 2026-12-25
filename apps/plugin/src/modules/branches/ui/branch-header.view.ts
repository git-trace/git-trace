// The branch chip beside the repository picker and the counters on the Pull and Push buttons.
import { $, icon } from '../../../core/ui/dom.utils.ts'
import { esc, plural } from '../../../core/ui/format.utils.ts'
import { state } from '../../../shell/panel.store.ts'
import type { LocalBranch } from '#src/modules/branches/branches.types.ts'

type SyncButton = { action: 'pull' | 'push'; count: number; tip: string; due: boolean }

const paintSyncButton = ({ action, count, tip, due }: SyncButton): void => {
  const button = $(`[data-act="${action}"]`)
  button.title = tip
  button.classList.toggle('is-due', due)
  $(`#${action}Count`).textContent = count > 0 ? String(count) : ''
}

const pullButton = (upstream: string | null | undefined, behind: number): SyncButton => {
  let tip = 'Pull (no upstream branch)'
  if (upstream) {
    tip =
      behind > 0
        ? `Pull ${plural(behind, 'commit')} from ${upstream}`
        : `Pull from ${upstream}: up to date`
  }
  return { action: 'pull', count: behind, tip, due: behind > 0 }
}

const pushButton = (
  upstream: string | null | undefined,
  ahead: number,
  onBranch: boolean,
): SyncButton => {
  let tip: string
  if (!upstream) tip = onBranch ? 'Push and set an upstream branch…' : 'Push…'
  // Counted against the upstream; a push may go elsewhere (a fork), which its dialog says.
  else if (ahead > 0) tip = `Push… (${plural(ahead, 'commit')} ahead of ${upstream})`
  else tip = `Push… (nothing ahead of ${upstream})`
  return { action: 'push', count: ahead, tip, due: ahead > 0 || (!upstream && onBranch) }
}

/** Pull and Push show the incoming and outgoing counts and name the branch they act on. */
const paintSyncButtons = (current: LocalBranch | undefined, onBranch: boolean): void => {
  const upstream = current?.upstream
  paintSyncButton(pullButton(upstream, upstream ? (current?.behind ?? 0) : 0))
  paintSyncButton(pushButton(upstream, upstream ? (current?.ahead ?? 0) : 0, onBranch))
}

const PICK_HINT = 'Click to check out another branch or tag'

/** Shows the checked-out branch, flagged "local" while it has no upstream; a click opens the picker. */
export const renderBranchHeader = (): void => {
  const data = state.branches
  const chipEl = $('#branchChip')
  chipEl.hidden = !data
  // No branches read yet: the counts on Pull and Push would be those of another repository.
  if (!data) return paintSyncButtons(undefined, false)

  const current = data.locals.find((l) => l.current)
  const onBranch = data.head.branch !== null
  const name = data.head.branch ?? `detached ${data.head.sha?.slice(0, 8) ?? ''}`
  const localFlag =
    onBranch && !current?.upstream
      ? '<span class="is-none" title="No upstream branch; Push sets one">local</span>'
      : ''

  paintSyncButtons(current, onBranch)
  const chevron = icon('chevronDown', 'c-chip_chev')
  chipEl.innerHTML = `${icon('branch')}<span class="c-chip_name">${esc(name)}</span>${localFlag}${chevron}`
  const tracks = current?.upstream ? `${name} tracks ${current.upstream}` : name
  chipEl.title = `${tracks}\n${PICK_HINT}`
}

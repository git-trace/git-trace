// The banner under the tabs while an operation is in progress: resolve, commit the merge, continue,
// skip or abort; and after a stash that conflicted, the choice to drop it.
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { esc, plural } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask } from '../../../core/ui/overlay.ts'
import { state } from '../../../shell/panel.store.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'

type Button = [action: string, text: string, primary?: boolean]

export const renderBanner = (): void => {
  const st = state.status
  const banner = $('#banner')
  const op = st?.inProgress ?? null
  const conflicts = st?.files.filter((f) => f.kind === 'conflict').length ?? 0
  const label = op ? OP_TITLES[op] : ''
  const buttons: Button[] = []
  let text = ''
  if (conflicts) {
    text = op
      ? `${label} in progress with ${plural(conflicts, 'conflict')}.`
      : `${plural(conflicts, 'conflict')} to resolve.`
    buttons.push(['resolve', 'Resolve conflicts…', true])
  } else if (op === 'merge') {
    text = 'Merge in progress: all conflicts are resolved.'
    buttons.push(['commitMerge', 'Commit merge', true])
  } else if (op) {
    text = `${label} paused: nothing is in conflict.`
    buttons.push(
      ['continue', `Continue ${label}`, true],
      ['skip', op === 'am' ? 'Skip this patch' : 'Skip this commit'],
    )
  } else if (state.stashKept) {
    text = 'Conflicts resolved. The stash was kept.'
    buttons.push(['dropStash', 'Drop stash'], ['dismiss', 'Dismiss'])
  }
  if (op) buttons.push(['abort', `Abort ${label}`])
  banner.hidden = !text
  banner.classList.toggle('is-warn', conflicts > 0)
  banner.innerHTML = text
    ? `<span class="c-banner_text">${esc(text)}</span><span class="c-banner_acts">${buttons
        .map(
          ([a, t, primary]) =>
            `<button class="c-btn is-small${primary ? ' is-primary' : ''}" data-banner="${a}">${esc(t)}</button>`,
        )
        .join('')}</span>`
    : ''
}

const onClick = async (a: string): Promise<void> => {
  const op = state.status?.inProgress ?? null
  if (a === 'resolve') return conflictsDialog.open()
  if ((a === 'commitMerge' || a === 'continue' || a === 'skip') && (op || a === 'commitMerge'))
    return conflictsDialog.finish(a, op)
  if (a === 'dismiss') {
    state.stashKept = false
    return renderBanner()
  }
  if (a === 'dropStash') {
    const ok = await ask({
      title: 'Drop the newest stash entry?',
      message:
        'Git kept stash@{0} because applying it hit conflicts. Check that its changes are in your files before dropping it.',
      ok: 'Drop',
      danger: true,
    })
    if (ok && (await tryAct('stashDrop', {}, { success: 'Stash dropped' }))) {
      state.stashKept = false
      renderBanner()
    }
    return
  }
  if (a === 'abort' && op) {
    const label = OP_TITLES[op]
    const ok = await ask({
      title: `Abort ${label}?`,
      message: 'Changes made by this operation will be discarded.',
      ok: 'Abort',
      danger: true,
    })
    if (ok) await tryAct('abort', { what: op }, { success: `${label} aborted` })
  }
}

export const initBanner = (): void => {
  $('#banner').addEventListener('click', (e) => {
    const b = closest(e, '[data-banner]')
    if (b) void onClick(b.dataset.banner as string)
  })
}

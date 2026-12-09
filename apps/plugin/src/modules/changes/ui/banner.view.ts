// The banner under the tabs: shows what planBanner decides and runs the button that was clicked.
import type { Operation } from '#src/core/shared/git.types.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask } from '../../../core/ui/overlay.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'
import { state } from '../../../shell/panel.store.ts'
import { tag } from '../../log/ui/markup.ts'
import { planBanner, type BannerButton } from './banner.logic.ts'

const buttonHtml = (b: BannerButton): string =>
  tag(
    'button',
    { class: b.primary ? 'c-btn is-small is-primary' : 'c-btn is-small', 'data-banner': b.action },
    esc(b.label),
  )

export const renderBanner = (): void => {
  const plan = planBanner(state.status, state.stashKept)
  const box = $('#banner')
  box.hidden = plan.text === ''
  box.classList.toggle('is-warn', plan.warn)
  box.innerHTML =
    plan.text === ''
      ? ''
      : tag('span', { class: 'c-banner_text' }, esc(plan.text)) +
        tag('span', { class: 'c-banner_acts' }, plan.buttons.map(buttonHtml).join(''))
}

/** Records whether the stash from a conflicted restore is still around, and redraws. */
const setStashKept = (kept: boolean): void => {
  state.stashKept = kept
  renderBanner()
}

const DROP_STASH_WARNING =
  'Git kept stash@{0} because applying it hit conflicts. ' +
  'Check that its changes are in your files before dropping it.'

const dropKeptStash = async (): Promise<void> => {
  const heading = 'Drop the newest stash entry?'
  const answer = await ask({
    title: heading,
    message: DROP_STASH_WARNING,
    ok: 'Drop',
    danger: true,
  })
  if (!answer) return
  if (await tryAct('stashDrop', {}, { success: 'Stash dropped' })) setStashKept(false)
}

const ABORT_NOTICE = 'Changes made by this operation will be discarded.'

const abortRunning = async (op: Operation): Promise<void> => {
  const name = OP_TITLES[op]
  const answer = await ask({
    danger: true,
    ok: 'Abort',
    title: `Abort ${name}?`,
    message: ABORT_NOTICE,
  })
  if (answer) await tryAct('abort', { what: op }, { success: `${name} aborted` })
}

type Handler = (op: Operation | null) => unknown

const HANDLERS = new Map<string, Handler>([
  ['resolve', () => conflictsDialog.open()],
  ['commitMerge', (op) => conflictsDialog.finish('commitMerge', op)],
  ['continue', (op) => op && conflictsDialog.finish('continue', op)],
  ['skip', (op) => op && conflictsDialog.finish('skip', op)],
  ['dismiss', () => setStashKept(false)],
  ['dropStash', () => dropKeptStash()],
  ['abort', (op) => op && abortRunning(op)],
])

export const initBanner = (): void => {
  $('#banner').addEventListener('click', (ev) => {
    const button = closest(ev, '[data-banner]')
    const run = HANDLERS.get(button?.dataset.banner ?? '')
    if (run) void run(state.status?.inProgress ?? null)
  })
}

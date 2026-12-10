// Markup of the interactive rebase dialog. Pure functions of the plan, so the controller swaps innerHTML.
import { icon } from '../../../core/ui/dom.utils.ts'
import { esc, relativeTime } from '../../../core/ui/format.utils.ts'
import { type DraftStep, STEP_ACTIONS } from './rebase-steps.ts'

const HINT =
  'Oldest at the top: commits are replayed from top to bottom. Squash and fixup join the commit ' +
  'above. Drag a row by its handle, or move it with Alt+↑ and Alt+↓.'

const actionPicker = (step: DraftStep, k: number): string => {
  const options = STEP_ACTIONS.map(({ value, label, hint }) => {
    const chosen = value === step.action ? ' selected' : ''
    return `<option value="${value}" title="${esc(hint)}"${chosen}>${label}</option>`
  })
  return `<select class="c-select p-rebase_act" data-act="${k}" aria-label="What to do with ${esc(step.subject)}">${options.join('')}</select>`
}

const messageBox = (step: DraftStep, k: number): string =>
  step.action === 'reword'
    ? `<textarea class="c-field p-rebase_msg" rows="3" spellcheck="false" data-msg="${k}" aria-label="New message">${esc(step.newMessage)}</textarea>`
    : ''

const stepRow = (step: DraftStep, k: number): string =>
  [
    `<li class="p-rebase_row is-${step.action}" data-i="${k}">`,
    `<span class="p-rebase_grip" draggable="true" title="Drag to move">${icon('grip')}</span>`,
    actionPicker(step, k),
    `<code class="p-rebase_hash">${esc(step.hash.slice(0, 8))}</code>`,
    `<span class="p-rebase_subject" title="${esc(step.message)}">${esc(step.subject)}</span>`,
    `<span class="p-rebase_meta">${esc(step.author)} · ${esc(relativeTime(step.time))}</span>`,
    messageBox(step, k),
    '</li>',
  ].join('')

/** The footer note and whether Start can run; the controller also updates them while typing. */
export type RebaseFooter = { note: string; ready: boolean }

export const dialogHtml = (title: string, steps: DraftStep[], footer: RebaseFooter): string =>
  [
    `<div class="p-dialog p-rebase" role="dialog" aria-modal="true" aria-label="${esc(title)}">`,
    `<h3 class="p-dialog_title">${esc(title)}</h3>`,
    `<p class="p-dialog_msg">${esc(HINT)}</p>`,
    `<ol class="p-rebase_list">${steps.map(stepRow).join('')}</ol>`,
    '<div class="p-dialog_buttons">',
    `<span class="p-rebase_note js-note">${esc(footer.note)}</span>`,
    '<button type="button" class="c-btn" data-rb="cancel">Cancel</button>',
    `<button type="button" class="c-btn is-primary" data-rb="start"${footer.ready ? '' : ' disabled'}>Start Rebase</button>`,
    '</div></div>',
  ].join('')

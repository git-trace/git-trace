// The commit box above the changes list (the host's toasts take the bottom corner): message, the AI
// writer, amend checkbox, Commit and Commit and push.
import { $ } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { act } from '../../../core/ui/git-actions.service.ts'
import { ask, toast, toastError } from '../../../core/ui/overlay.ts'
import { errorCode, errorText } from '../../../core/ui/request.service.ts'
import { changeGroups, git, state } from '../../../shell/panel.store.ts'
import { clearChangesDiff } from './changes.diff-pane.ts'
import {
  buttonState,
  isPushRejection,
  planCommit,
  subjectHint,
  successCaption,
} from './commit-form.logic.ts'

/** The worker gives an agent 90 seconds; the request waits a little longer than that. */
const AI_TIMEOUT_MS = 110_000

const messageField = (): HTMLTextAreaElement => $('#commitMessage')
const amendToggle = (): HTMLInputElement => $('#amend')

const paintSubjectHint = (): void => {
  const hint = subjectHint(messageField().value)
  const badge = $('#subjectHint')
  badge.textContent = hint.text
  badge.classList.toggle('is-over', hint.over)
  badge.title = hint.title
}

export const paintCommitButtons = (): void => {
  const { staged, unstaged } = changeGroups()
  const view = buttonState(
    { staged: staged.length, unstaged: unstaged.length },
    amendToggle().checked,
  )
  for (const selector of ['#commitBtn', '#commitPushBtn'])
    $<HTMLButtonElement>(selector).disabled = view.disabled
  $('#commitBtn').textContent = view.commitLabel
  $('#commitPushBtn').textContent = view.pushLabel
}

const askToCommitAll = async (trackedCount: number): Promise<boolean> => {
  const heading = 'Nothing is staged'
  const files = plural(trackedCount, 'changed tracked file')
  const answer = await ask({
    title: heading,
    message: `Commit all ${files}? Unversioned files are not included.`,
    ok: 'Commit All',
  })
  return Boolean(answer)
}

type CommitRequest = { message: string; amend: boolean; all: boolean; push: boolean }

/** Sends the commit; resolves true when the commit exists (even if the push after it failed). */
const sendCommit = async (req: CommitRequest): Promise<boolean> => {
  try {
    return await act('commit', req, { success: successCaption(req.push, req.amend) })
  } catch (err) {
    // The commit is already in the history when only the push failed, so the form is done with.
    const committed = isPushRejection(errorCode(err), errorText(err))
    toastError(committed ? 'Committed, but push failed' : 'Commit failed', err)
    return committed
  }
}

const resetForm = (): void => {
  messageField().value = ''
  amendToggle().checked = false
  paintSubjectHint()
  paintCommitButtons()
  clearChangesDiff()
}

const submit = async (push: boolean): Promise<void> => {
  const amend = amendToggle().checked
  const message = messageField().value.trim()
  const { staged, unstaged } = changeGroups()
  const plan = planCommit({
    text: message,
    amend,
    staged: staged.length,
    unstaged: unstaged.length,
  })
  if (plan === 'nothing-to-commit') return
  if (plan === 'need-message') {
    messageField().focus()
    toast('Enter a commit message', '', { kind: 'error', timeout: 3000 })
    return
  }
  const all = plan === 'confirm-commit-all'
  if (all && !(await askToCommitAll(unstaged.length))) return
  if (await sendCommit({ message, amend, all, push })) resetForm()
}

/** Ticking amend with an empty box fills in the message of the last commit. */
const onAmendChange = async (): Promise<void> => {
  const field = messageField()
  if (amendToggle().checked && !field.value.trim() && state.branches?.head.sha) {
    const last = await git('git.details', { hash: 'HEAD' }).catch(() => null)
    // The user may have typed while the request was out; do not overwrite that.
    if (last && !field.value.trim()) field.value = last.message
    paintSubjectHint()
  }
  paintCommitButtons()
}

/** Puts text in the box as if it were typed, so Ctrl/Cmd+Z brings the old message back. */
const replaceMessage = (text: string): void => {
  const field = messageField()
  field.focus()
  field.select()
  // insertText is the one way to change a textarea that keeps the browser's undo history.
  if (!document.execCommand('insertText', false, text)) field.value = text
  paintSubjectHint()
  paintCommitButtons()
}

const writeMessage = async (): Promise<void> => {
  const button = $<HTMLButtonElement>('#commitAiBtn')
  if (button.disabled) return
  const repo = state.repo
  button.disabled = true
  button.classList.add('is-busy')
  try {
    const { message, source } = await git('git.suggestMessage', {}, AI_TIMEOUT_MS)
    // Another project may be open by now; its box is not the one this message was written for.
    if (state.repo !== repo) return
    replaceMessage(message)
    toast(`Message written by ${source}`, 'Read it before you commit.', { timeout: 3000 })
  } catch (err) {
    toastError('Could not write a message', err)
  } finally {
    button.disabled = false
    button.classList.remove('is-busy')
  }
}

export const initCommitBox = (): void => {
  $('#commitAiBtn').addEventListener('click', () => void writeMessage())
  $('#commitBtn').addEventListener('click', () => void submit(false))
  $('#commitPushBtn').addEventListener('click', () => void submit(true))
  amendToggle().addEventListener('change', () => void onAmendChange())
  messageField().addEventListener('input', paintSubjectHint)
  messageField().addEventListener('keydown', (ev) => {
    const modified = ev.ctrlKey || ev.metaKey
    if (ev.key !== 'Enter' || !modified) return
    ev.preventDefault()
    void submit(ev.shiftKey)
  })
}

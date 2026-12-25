// The commit box above the changes list (the host's toasts take the bottom corner): message, the AI
// writer, amend checkbox, Commit and Commit and push. Each repository has its own unfinished message.
import { mayCommit } from '../../../core/ui/before-commit.service.ts'
import { $ } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { act } from '../../../core/ui/git-actions.service.ts'
import { ask, toast, toastError } from '../../../core/ui/overlay.ts'
import { changeGroups, git, state } from '../../../shell/panel.store.ts'
import { clearChangesDiff } from './changes.diff-pane.ts'
import { buttonState, planCommit, subjectHint, successCaption } from './commit-form.logic.ts'

/** The worker gives an agent 90 seconds; the request waits a little longer than that. */
const AI_TIMEOUT_MS = 110_000

/** Messages not committed yet of the repositories not on show, by path; kept while the panel lives. */
const drafts = new Map<string, string>()
/** The message Amend put in the box: as long as it was not edited, nobody wrote it. */
let filledIn = ''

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

/**
 * Puts away the message of the repository the panel leaves and brings back the one of the repository
 * it shows. Amend is always off after that: what it would change is another commit now.
 */
export const switchCommitBox = (from: string | null, to: string | null): void => {
  if (from === to) return
  const field = messageField()
  const written = !(amendToggle().checked && field.value === filledIn)
  if (from && written && field.value.trim()) drafts.set(from, field.value)
  else if (from) drafts.delete(from)
  filledIn = ''
  field.value = drafts.get(to ?? '') ?? ''
  amendToggle().checked = false
  paintSubjectHint()
  paintCommitButtons()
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

const NOT_PUSHED = {
  coming: 'This commit will not be pushed',
  title: 'Committed, not pushed',
  hint: 'It takes too long for that. Push it yourself once the commit is made.',
  again: 'Push again when the other action has ended.',
}

type CommitRequest = { message: string; amend: boolean; all: boolean }

/**
 * Makes the commit. When a push follows, the toast and the refresh wait for it: a refresh still running
 * as the push ends would leave its commits shown as not pushed.
 *
 * After a commit that took longer than a request may (`late`) nothing is pushed: minutes have passed, and
 * the push would come or not depending on whether this panel stayed open.
 */
const sendCommit = async (
  req: CommitRequest,
  repo: string | null,
  pushFollows: boolean,
): Promise<{ made: boolean; late: boolean }> => {
  let late = false
  const onLate = (): void => {
    late = true
    if (pushFollows) toast(NOT_PUSHED.coming, NOT_PUSHED.hint, { kind: 'warn', timeout: 10_000 })
  }
  const report = pushFollows
    ? { quiet: true, refresh: false }
    : { success: successCaption(req.amend) }
  try {
    return { made: await act('commit', req, { ...report, repo, onLate }), late }
  } catch (err) {
    toastError('Commit failed', err)
    return { made: false, late }
  }
}

/**
 * The push of Commit and push. It is a request of its own: hooks and network together may take longer
 * than one is given, and then a commit that exists would be reported as failed. A checkout may come
 * between the two, so it names the branch the commit was made on.
 */
const pushCommitted = async (repo: string | null, committedOn: string): Promise<void> => {
  try {
    const pushed = await act('push', { committedOn }, { success: 'Committed and pushed', repo })
    // Refused, most likely because an earlier push is still at work: act has said why.
    if (!pushed && repo === state.repo) toast(NOT_PUSHED.title, NOT_PUSHED.again, { kind: 'warn' })
  } catch (err) {
    toastError('Committed, but push failed', err)
  }
}

const resetForm = (): void => {
  messageField().value = ''
  amendToggle().checked = false
  paintSubjectHint()
  paintCommitButtons()
  clearChangesDiff()
}

const untickAmend = (): void => {
  amendToggle().checked = false
  paintCommitButtons()
}

const submit = async (push: boolean): Promise<void> => {
  const { repo } = state
  const branch = (state.status ?? state.branches?.head)?.branch ?? ''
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
  if (!(await mayCommit(repo, all))) return
  const { made, late } = await sendCommit({ message, amend, all }, repo, push)
  if (!made) return
  // The panel may show another repository by now, whose message has nothing to do with this commit.
  const onShow = repo === state.repo
  if (!onShow && repo && drafts.get(repo)?.trim() === message) drafts.delete(repo)
  if (onShow && messageField().value.trim() === message) resetForm()
  // The next message was begun meanwhile; Amend was for the commit that is made.
  else if (onShow) untickAmend()
  if (!push) return
  if (late) toast(NOT_PUSHED.title, branch ? `Push ${branch} when you are ready.` : '')
  else await pushCommitted(repo, branch)
}

/** Ticking amend with an empty box fills in the message of the last commit. */
const onAmendChange = async (): Promise<void> => {
  const field = messageField()
  const { repo } = state
  if (amendToggle().checked && !field.value.trim() && state.branches?.head.sha) {
    const last = await git('git.details', { hash: 'HEAD' }).catch(() => null)
    if (repo !== state.repo) return
    // The user may have typed while the request was out; do not overwrite that.
    if (last && !field.value.trim()) {
      filledIn = last.message
      field.value = filledIn
    }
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

// The commit message box under the changes: subject length hint, amend, Commit and Commit and push.
import { $ } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { act } from '../../../core/ui/git-actions.service.ts'
import { ask, toast, toastError } from '../../../core/ui/overlay.ts'
import { changeGroups, git, state } from '../../../shell/panel.store.ts'
import { errorCode, errorText } from '../../../core/ui/request.service.ts'
import { clearChangesDiff } from './changes.view.ts'

const message = (): HTMLTextAreaElement => $('#commitMessage')
const amendBox = (): HTMLInputElement => $('#amend')

const updateSubjectHint = (): void => {
  const len = message().value.split('\n')[0].length
  const hint = $('#subjectHint')
  hint.textContent = len ? `${len}/72` : ''
  hint.classList.toggle('is-over', len > 72)
  hint.title =
    len > 72 ? 'Subject lines read best at 72 characters or fewer' : 'Subject line length'
}

export const updateCommitButtons = (): void => {
  const g = changeGroups()
  const amend = amendBox().checked
  const any = g.staged.length + g.unstaged.length > 0
  for (const id of ['#commitBtn', '#commitPushBtn'])
    $<HTMLButtonElement>(id).disabled = !any && !amend
  $('#commitBtn').textContent = amend
    ? 'Amend commit'
    : g.staged.length
      ? `Commit ${g.staged.length} staged`
      : 'Commit'
  $('#commitPushBtn').textContent = amend ? 'Amend and push' : 'Commit and push'
}

const commit = async (push: boolean): Promise<void> => {
  const amend = amendBox().checked
  const text = message().value.trim()
  const g = changeGroups()
  if (!text && !amend) {
    message().focus()
    return toast('Enter a commit message', '', { kind: 'error', timeout: 3000 })
  }
  let all = false
  if (!g.staged.length && !amend) {
    if (!g.unstaged.length) return
    const ok = await ask({
      title: 'Nothing is staged',
      message: `Commit all ${plural(g.unstaged.length, 'changed tracked file')}? Unversioned files are not included.`,
      ok: 'Commit All',
    })
    if (!ok) return
    all = true
  }
  let done: boolean
  try {
    done = await act(
      'commit',
      { message: text, amend, all, push },
      { success: push ? 'Committed and pushed' : amend ? 'Commit amended' : 'Committed' },
    )
  } catch (err) {
    // A rejected push after a successful commit: the commit is made, so clear the form like a success.
    done =
      errorCode(err) === 'push_failed' || /^Committed, but the push failed/.test(errorText(err))
    toastError(done ? 'Committed, but push failed' : 'Commit failed', err)
  }
  if (!done) return
  message().value = ''
  amendBox().checked = false
  updateSubjectHint()
  updateCommitButtons()
  clearChangesDiff()
}

/** Amend starts from the last commit's message when the box is empty. */
const onAmendToggle = async (): Promise<void> => {
  if (amendBox().checked && !message().value.trim() && state.branches?.head.sha) {
    const d = await git('git.details', { hash: 'HEAD' }).catch(() => null)
    if (d && !message().value.trim()) message().value = d.message
    updateSubjectHint()
  }
  updateCommitButtons()
}

export const initCommitBox = (): void => {
  $('#commitBtn').addEventListener('click', () => void commit(false))
  $('#commitPushBtn').addEventListener('click', () => void commit(true))
  amendBox().addEventListener('change', () => void onAmendToggle())
  message().addEventListener('input', updateSubjectHint)
  message().addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    void commit(e.shiftKey)
  })
}

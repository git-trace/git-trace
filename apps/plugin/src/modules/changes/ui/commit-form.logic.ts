// Pure rules of the commit box: the subject-length hint, what the buttons say, and what a click on
// Commit has to do before anything is sent.

/** Subject lines longer than this are flagged (not blocked). */
export const SUBJECT_LIMIT = 72

export type SubjectHint = { text: string; over: boolean; title: string }

/** The counter shown next to the message: length of the first line. */
export const subjectHint = (message: string): SubjectHint => {
  const length = message.split('\n')[0].length
  const over = length > SUBJECT_LIMIT
  return {
    text: length > 0 ? `${length}/${SUBJECT_LIMIT}` : '',
    over,
    title: over
      ? `Subject lines read best at ${SUBJECT_LIMIT} characters or fewer`
      : 'Subject line length',
  }
}

export type ButtonState = { disabled: boolean; commitLabel: string; pushLabel: string }

/** Enabled state and captions of the Commit and Commit-and-push buttons. */
export const buttonState = (
  counts: { staged: number; unstaged: number },
  amend: boolean,
): ButtonState => {
  const hasWork = counts.staged + counts.unstaged > 0
  let commitLabel = 'Commit'
  if (amend) commitLabel = 'Amend commit'
  else if (counts.staged > 0) commitLabel = `Commit ${counts.staged} staged`
  return {
    disabled: !hasWork && !amend,
    commitLabel,
    pushLabel: amend ? 'Amend and push' : 'Commit and push',
  }
}

export type CommitPlan = 'need-message' | 'nothing-to-commit' | 'confirm-commit-all' | 'send'

/**
 * What a click on Commit leads to. With nothing staged and no amend, the tracked changes can be
 * committed together after the user agrees.
 */
export const planCommit = (form: {
  text: string
  amend: boolean
  staged: number
  unstaged: number
}): CommitPlan => {
  if (form.text === '' && !form.amend) return 'need-message'
  if (form.staged > 0 || form.amend) return 'send'
  return form.unstaged > 0 ? 'confirm-commit-all' : 'nothing-to-commit'
}

/** The toast shown when the commit goes through. */
export const successCaption = (push: boolean, amend: boolean): string => {
  if (push) return 'Committed and pushed'
  return amend ? 'Commit amended' : 'Committed'
}

const PUSH_FAILURE_PREFIX = /^Committed, but the push failed/

/** True when the error says the commit was made and only the push after it was rejected. */
export const isPushRejection = (code: string, text: string): boolean =>
  code === 'push_failed' || PUSH_FAILURE_PREFIX.test(text)

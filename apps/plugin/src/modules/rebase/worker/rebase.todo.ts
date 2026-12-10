// The todo list git rebase -i follows, written from the steps the panel sent. Every hash must be one of
// the commits being replayed, each exactly once, so a plan can only reorder, join, reword or drop them.
import type { RebaseStep, RebaseStepAction } from '#src/modules/rebase/rebase.types.ts'
import { GitError } from '../../../core/worker/git-runner.ts'

const ACTIONS: readonly string[] = ['pick', 'reword', 'edit', 'squash', 'fixup', 'drop']
const JOINS: readonly string[] = ['squash', 'fixup']
const STALE = 'The branch changed since the list was read. Open the rebase again.'
const TAB = 9
const LINE_FEED = 10

/** Control characters other than tab and line feed have no place in a message or a todo line. */
const dropControls = (text: string): string =>
  [...text]
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code === TAB || code === LINE_FEED || (code >= 0x20 && code !== 0x7f)
    })
    .join('')

/** One shell word: single quotes keep everything as it is, except a single quote, written '\''. */
const shellWord = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`

/**
 * The todo line that gives the commit just picked a new message. The message rides inside the todo,
 * one shell word per line, so it survives a stop for a conflict and the `--continue` after it.
 */
export const rewordLine = (message: string): string => {
  const lines = dropControls(message.replace(/\r\n?/g, '\n')).trim().split('\n')
  const words = lines.map(shellWord).join(' ')
  return `exec printf '%s\\n' ${words} | git commit --amend --only --allow-empty --file=-`
}

const checkStep = (step: RebaseStep, keptBefore: number): RebaseStepAction => {
  const action = String(step?.action)
  if (!ACTIONS.includes(action)) throw new GitError(`Unknown rebase step: ${action}`)
  if (JOINS.includes(action) && keptBefore === 0)
    throw new GitError('The first commit kept has no commit above it to squash or fix up into.')
  return action as RebaseStepAction
}

/** The todo for `steps`, checked against `replayed`: the hashes the rebase replays, oldest first. */
export const buildTodo = (steps: unknown, replayed: string[]): string => {
  if (!Array.isArray(steps) || steps.length !== replayed.length) throw new GitError(STALE)
  const left = new Set(replayed)
  const lines: string[] = []
  let kept = 0
  for (const step of steps as RebaseStep[]) {
    const action = checkStep(step, kept)
    // A hash the range does not hold, or one listed twice, means the list is not this branch's.
    if (!left.delete(step.hash)) throw new GitError(STALE)
    if (action !== 'drop') kept++
    if (action !== 'reword') {
      lines.push(`${action} ${step.hash}`)
      continue
    }
    const message = typeof step.message === 'string' ? step.message.trim() : ''
    if (message === '') throw new GitError('A reworded commit needs a message.')
    lines.push(`pick ${step.hash}`, rewordLine(message))
  }
  if (kept === 0)
    throw new GitError('Keep at least one commit. To drop them all, reset the branch.')
  return lines.join('\n') + '\n'
}

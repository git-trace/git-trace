// The plan the rebase dialog edits: one step per commit, oldest first, with what happens to it. Pure, so
// moving, checking and sending a plan are tested without a DOM.
import type {
  RebaseCommit,
  RebaseStep,
  RebaseStepAction,
} from '#src/modules/rebase/rebase.types.ts'

export type DraftStep = RebaseCommit & { action: RebaseStepAction; newMessage: string }

export const STEP_ACTIONS: { value: RebaseStepAction; label: string; hint: string }[] = [
  { value: 'pick', label: 'Pick', hint: 'Keep the commit' },
  { value: 'reword', label: 'Reword', hint: 'Keep it with a new message' },
  { value: 'edit', label: 'Edit', hint: 'Stop after it to amend it' },
  { value: 'squash', label: 'Squash', hint: 'Join the commit above, keeping both messages' },
  { value: 'fixup', label: 'Fixup', hint: "Join the commit above, keeping that one's message" },
  { value: 'drop', label: 'Drop', hint: 'Remove the commit' },
]

export const draftSteps = (commits: RebaseCommit[]): DraftStep[] =>
  commits.map((c) => ({ ...c, action: 'pick', newMessage: c.message }))

/** The steps with the one at `from` moved to `to`; out-of-range moves change nothing. */
export const moveStep = (steps: DraftStep[], from: number, to: number): DraftStep[] => {
  if (from === to || from < 0 || to < 0 || from >= steps.length || to >= steps.length) return steps
  const moved = [...steps]
  const [step] = moved.splice(from, 1)
  moved.splice(to, 0, step)
  return moved
}

/** Why the plan cannot run, or null when it can. */
export const planProblem = (steps: DraftStep[]): string | null => {
  const kept = steps.filter((s) => s.action !== 'drop')
  if (kept.length === 0) return 'Keep at least one commit. To drop them all, reset the branch.'
  if (kept[0].action === 'squash' || kept[0].action === 'fixup')
    return 'The first commit kept has no commit above it to join.'
  if (steps.some((s) => s.action === 'reword' && s.newMessage.trim() === ''))
    return 'A reworded commit needs a message.'
  return null
}

/** True when running the plan would replay every commit as it is. */
export const changesNothing = (steps: DraftStep[], original: RebaseCommit[]): boolean =>
  steps.every((s, k) => s.action === 'pick' && s.hash === original[k]?.hash)

/** What the worker needs: the hash and action of each step, the message of a reworded one. */
export const toRequest = (steps: DraftStep[]): RebaseStep[] =>
  steps.map((s) =>
    s.action === 'reword'
      ? { hash: s.hash, action: s.action, message: s.newMessage }
      : { hash: s.hash, action: s.action },
  )

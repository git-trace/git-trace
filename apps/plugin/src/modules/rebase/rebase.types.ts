// Data shapes of an interactive rebase: the commits it replays and what happens to each of them.

/** What happens to one commit, in the words of git's todo list. */
export type RebaseStepAction = 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop'

/** One line of the plan; `message` is the new message of a reworded commit. */
export type RebaseStep = { hash: string; action: RebaseStepAction; message?: string }

/** A commit the rebase replays, with its whole message for rewording. */
export type RebaseCommit = {
  hash: string
  author: string
  /** Author time in ms. */
  time: number
  subject: string
  message: string
}

/** The commits from the chosen one (included) up to HEAD, oldest first. */
export type RebasePlan = { commits: RebaseCommit[] }

/** Writes the rebase area handles, by `op`. */
export type RebaseAction = { op: 'rebaseSteps'; from: string; steps: RebaseStep[] }

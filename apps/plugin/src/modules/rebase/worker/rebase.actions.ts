// Runs an interactive rebase with the plan from the dialog. git asks its sequence editor for the todo
// list; here that editor is `cat`, which writes the todo this worker pipes into git's stdin.
import type { ActionHandlers } from '#src/core/worker/action.types.ts'
import type { RebaseAction } from '#src/modules/rebase/rebase.types.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { replayRange } from './rebase.read.ts'
import { buildTodo } from './rebase.todo.ts'

// Reworded commits run the commit hooks, which may take a while; the panel waits two minutes.
const REBASE_TIMEOUT_MS = 110_000

export const rebaseActions: ActionHandlers<RebaseAction> = {
  rebaseSteps: async (repo, { from, steps }) => {
    const { base, commits } = await replayRange(repo, from)
    const todo = buildTodo(
      steps,
      commits.map((c) => c.hash),
    )
    const onto = base ? [base] : ['--root']
    // --no-autosquash: the order is the one the person chose, not the one fixup! subjects ask for.
    return runGit(repo, ['rebase', '--interactive', '--no-autosquash', ...onto], {
      input: todo,
      env: { GIT_SEQUENCE_EDITOR: 'cat >' },
      timeoutMs: REBASE_TIMEOUT_MS,
    })
  },
}

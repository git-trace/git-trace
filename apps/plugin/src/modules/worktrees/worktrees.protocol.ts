// Requests for the Worktrees board.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Board } from '#src/modules/worktrees/worktrees.types.ts'

declare module 'orca' {
  interface PluginRequests {
    /** Every worktree of the repository's project against a base branch (default: origin's). */
    'worktrees.board': { input: RepoInput & { base?: string }; output: Board }
  }
}

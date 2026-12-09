// Data shapes of the Worktrees board.

/** Agent state Orca reports for a workspace. */
export type AgentState = 'working' | 'permission' | 'done' | 'active' | 'inactive'

/** One worktree on the board, compared with the base branch. */
export type BoardRow = {
  path: string
  /** Orca's name for the workspace, else the folder name. */
  name: string
  workspaceId: string | null
  agent: AgentState | null
  branch: string | null
  head: string
  isBase: boolean
  /** Commits on this branch not in the base, and in the base not here. */
  ahead: number
  behind: number
  mergeBase: string | null
  upstream: string | null
  upAhead: number
  upBehind: number
  /** Uncommitted files (staged, unstaged and untracked). */
  dirty: number
  lastTime: number
  lastSubject: string
  /** Files that conflict with the base: exact on git 2.38+, else changed on both sides. */
  conflicts: string[]
  /** Other worktrees changing the same files as this one. */
  overlaps: { name: string; files: string[]; count: number }[]
  error?: string
}

export type Board = {
  base: string
  /** Local branches the base can be picked from. */
  branches: string[]
  /** Conflicts come from a real merge (git 2.38+), not an overlap of changed files. */
  exact: boolean
  rows: BoardRow[]
}

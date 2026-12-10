// Data shapes of the working tree status, and the writes on changes.
import type { Operation } from '#src/core/shared/git.types.ts'

export type StatusFileKind = 'changed' | 'untracked' | 'conflict'

export type StatusFile = {
  path: string
  oldPath?: string
  index: string
  worktree: string
  kind: StatusFileKind
}

export type RepoStatus = {
  branch: string | null
  oid: string | null
  upstream: string | null
  ahead: number
  behind: number
  files: StatusFile[]
  inProgress: Operation | null
}

/** A commit message an AI wrote, and who wrote it ("Claude Code", "Codex", "Copilot (…)"). */
export type CommitSuggestion = { message: string; source: string }

/** Writes the changes area handles, by `op`. */
export type ChangesAction =
  | { op: 'stageAll' | 'unstageAll' | 'commitMerge' }
  | { op: 'abort'; what: Operation }
  | { op: 'continue' | 'skip'; what: Operation }
  | { op: 'stage' | 'unstage'; paths: string[] }
  | { op: 'discard'; paths?: string[]; untracked?: string[] }
  | { op: 'commit'; message: string; amend?: boolean; all?: boolean; push?: boolean }

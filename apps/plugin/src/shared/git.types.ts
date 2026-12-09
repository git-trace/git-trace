// Data shapes shared by the worker, the panel and the merge editor. Every value crosses
// orca.plugin.request as JSON, so only plain objects, arrays, strings, numbers and booleans.

export type RefType = 'head' | 'local' | 'remote' | 'tag' | 'other'
export type Ref = { type: RefType; name: string; current?: boolean }

export type Commit = {
  hash: string
  parents: string[]
  author: string
  email: string
  /** Author time in ms. */
  time: number
  refs: Ref[]
  subject: string
}

export type LocalBranch = {
  name: string
  sha: string
  upstream: string | null
  ahead: number
  behind: number
  gone: boolean
  current: boolean
  date: number
  subject: string
}
export type RemoteBranch = {
  name: string
  remote: string
  branch: string
  sha: string
  date: number
  subject: string
}
export type Tag = { name: string; sha: string; date: number }
export type Branches = {
  head: { branch: string | null; sha: string | null }
  locals: LocalBranch[]
  remotes: RemoteBranch[]
  tags: Tag[]
  remotesList: string[]
}

export type LogQuery = {
  ref?: string
  text?: string
  author?: string
  since?: string
  path?: string
  skip?: number
  limit?: number
}
export type LogPage = { commits: Commit[]; hasMore: boolean }

export type FileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | '?' | string
export type ChangedFile = {
  status: FileStatus
  path: string
  oldPath?: string
  /** Lines added and deleted; null for a binary file, absent when not read. */
  add?: number | null
  del?: number | null
}

export type CommitDetails = {
  hash: string
  parents: string[]
  author: string
  email: string
  time: number
  committer: string
  committerEmail: string
  commitTime: number
  refs: Ref[]
  message: string
  files: ChangedFile[]
}

export type StatusFileKind = 'changed' | 'untracked' | 'conflict'
export type StatusFile = {
  path: string
  oldPath?: string
  index: string
  worktree: string
  kind: StatusFileKind
}
export type Operation = 'merge' | 'rebase' | 'am' | 'cherry-pick' | 'revert'
export type RepoStatus = {
  branch: string | null
  oid: string | null
  upstream: string | null
  ahead: number
  behind: number
  files: StatusFile[]
  inProgress: Operation | null
}

export type BinarySizes = { oldSize: number; newSize: number }
export type DiffQuery = {
  hash?: string
  parent?: string | null
  path?: string
  oldPath?: string
  staged?: boolean
  untracked?: boolean
  stash?: string
}
/** Where an image version is read from: the file on disk, the index, or a commit. */
export type ImageSource = { at: 'disk' } | { at: 'index' } | { at: 'rev'; rev: string }
export type DiffResult = { diff: string; truncated: boolean; binary: BinarySizes | null }

export type Stash = { ref: string; sha: string; date: number; message: string }

export type ConflictEntry = { path: string; code: string; type: string }
export type ConflictInfo = {
  op: Operation | null
  oursLabel: string
  theirsLabel: string
  files: ConflictEntry[]
}
export type WholeReason = false | 'binary' | 'large' | 'structural'
export type ConflictData = {
  path: string
  base: string | null
  ours: string | null
  theirs: string | null
  current: string | null
  whole: WholeReason
  deleted: 'both' | 'ours' | 'theirs' | null
  mode: string
}

export type WorkspaceEntry = {
  id: string
  kind: string
  name: string
  path: string
  branch: string | null
  git: boolean
  project: string | null
  root: string | null
  main: boolean
  pending?: boolean
}
export type RepoContext = {
  workspaces: WorkspaceEntry[]
  focused: string | null
  candidates: string[]
  hasContext: boolean
}

export type ResetMode = 'soft' | 'mixed' | 'hard' | 'keep'
export type Side = 'ours' | 'theirs'

/** Every write the panel can ask for, by `op`. The worker validates each field before git sees it. */
export type GitAction =
  | { op: 'fetch' | 'pull' | 'stageAll' | 'unstageAll' | 'commitMerge' }
  | { op: 'push'; branch?: string; force?: boolean }
  | { op: 'updateBranch'; branch: string }
  | { op: 'checkout'; ref: string; remote?: boolean; detach?: boolean }
  | { op: 'createBranch'; name: string; start?: string; checkout?: boolean }
  | { op: 'renameBranch'; from: string; to: string }
  | { op: 'deleteBranch'; name: string; remote?: boolean; force?: boolean }
  | { op: 'merge' | 'rebase'; ref: string }
  | { op: 'abort'; what: Operation }
  | { op: 'continue' | 'skip'; what: Operation }
  | { op: 'cherryPick' | 'revert'; hash: string }
  | { op: 'reset'; hash: string; mode: ResetMode }
  | { op: 'createTag'; name: string; hash: string; message?: string }
  | { op: 'deleteTag'; name: string }
  | { op: 'stage' | 'unstage'; paths: string[] }
  | { op: 'discard'; paths?: string[]; untracked?: string[] }
  | { op: 'commit'; message: string; amend?: boolean; all?: boolean; push?: boolean }
  | { op: 'stash'; message?: string }
  | { op: 'stashPop' | 'stashDrop'; ref?: string }
  | { op: 'stashApply'; ref: string }
  | { op: 'stashBranch'; ref: string; name: string }
  | { op: 'resolveSide'; paths: string[]; side: Side }
  | { op: 'writeResolved'; path: string; content: string }

export type GitActionOp = GitAction['op']

/** What the panel should show, asked for by a palette command or the merge editor. */
export type ViewRequest = {
  tab?: 'log' | 'changes' | 'board'
  switcher?: boolean
  select?: 'first'
  conflicts?: boolean
  repo?: string
  /** Selects this commit in the log. */
  commit?: string
  /** Brings the panel forward (asked from an editor tab). */
  reveal?: boolean
}

/** Contents of a merge-editor stub file: which conflict the tab resolves. */
export type MergeStub = { v: 1; repo: string; path: string }

/** One commit that last touched some lines of a file (git blame). */
export type BlameCommit = {
  hash: string
  author: string
  email: string
  /** Author time in ms. */
  time: number
  summary: string
  /** The file's name in this commit (blame follows renames). */
  path: string
  /** The commit and path before this one: where "blame before this change" goes. */
  previous: { hash: string; path: string } | null
}
/** c: index into Blame.commits; line: the line number in that commit. */
export type BlameLine = { c: number; line: number; text: string }
export type Blame = { path: string; rev: string | null; commits: BlameCommit[]; lines: BlameLine[] }
/** A commit that changed a file, with the file's name in that commit (renames are followed). */
export type FileCommit = Commit & { status: string; path: string; oldPath?: string }
export type FileHistory = { commits: FileCommit[]; hasMore: boolean }
/** A blame / history tab; rev null is the working tree. */
export type BlameStub = {
  v: 1
  repo: string
  path: string
  rev: string | null
  mode: 'blame' | 'history'
}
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

/** A diff tab: what git.diff reads, and the header it shows. */
export type DiffStub = {
  v: 1
  repo: string
  query: DiffQuery
  /** Status letter of the file (M, A, D, R…). */
  status: string
  /** Which version: "Working tree", "Staged", or the commit's hash and subject. */
  where: string
}

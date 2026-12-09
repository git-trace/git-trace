// State of the Git panel, and the repository-scoped request helper every view uses.
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'
import type { Branches } from '#src/modules/branches/branches.types.ts'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import type { RepoStatus, StatusFile } from '#src/modules/changes/changes.types.ts'
import type { Stash } from '#src/modules/stash/stash.types.ts'
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { createGraph, type GraphRow } from '../modules/log/ui/graph-layout.ts'
import { request } from '../core/ui/request.service.ts'

export type Filters = { ref: string; text: string; author: string; since: string }
export type ChangeGroup = 'conflicts' | 'staged' | 'unstaged' | 'untracked'
export type ChangeRow = StatusFile & { status: string; group: ChangeGroup }
export type Tab = 'log' | 'changes' | 'board'

export const emptyFilters = (): Filters => ({ ref: 'all', text: '', author: '', since: '' })

export const state = {
  workspaces: [] as WorkspaceEntry[],
  repo: null as string | null,
  branches: null as Branches | null,
  status: null as RepoStatus | null,
  stashes: [] as Stash[],
  // Log
  commits: [] as Commit[],
  rows: [] as GraphRow[],
  graph: createGraph(),
  hasMore: false,
  loadingLog: false,
  logToken: 0,
  filters: emptyFilters(),
  pageSize: 500,
  /** Diffs open in their own editor tab (the diffOpen setting), else inside the panel. */
  diffInTab: true,
  selected: null as string | null,
  details: null as CommitDetails | null,
  // Branch tree
  favorites: {} as Record<string, string[]>,
  collapsed: new Set(['tags']),
  branchSel: null as string | null,
  // Changes
  tab: 'log' as Tab,
  changeSel: null as string | null,
  stashesOpen: true,
  // Actions and conflicts
  acting: false,
  lastOp: '',
  conflictCount: null as number | null,
  stashConflict: false,
  stashKept: false,
  // Workspaces
  focusedId: undefined as string | null | undefined,
  follow: true,
  lastPickedId: null as string | null,
  pickSeq: 0,
  narrow: false,
  /** What each view last drew, to skip redraws when a refresh brings nothing new. */
  sig: { log: '', branches: '', status: '', stashes: '' },
}

type RepoRequest = {
  [K in keyof PluginRequests]: PluginRequestInput<K> extends { repo: string } ? K : never
}[keyof PluginRequests]
type WithoutRepo<T> = T extends unknown ? Omit<T, 'repo'> : never

/** A request about the repository the panel shows. */
export const git = <K extends RepoRequest>(
  name: K,
  input?: WithoutRepo<PluginRequestInput<K>>,
  timeoutMs?: number,
): Promise<PluginRequestOutput<K>> =>
  request(name, { repo: state.repo, ...input } as PluginRequestInput<K>, timeoutMs)

export const currentWorkspace = (): WorkspaceEntry | undefined =>
  state.workspaces.find((w) => w.path === state.repo)

/** The working tree's files by section of the Changes tab. */
export const changeGroups = (): Record<ChangeGroup, ChangeRow[]> => {
  const files = state.status?.files ?? []
  const of = (
    group: ChangeGroup,
    list: StatusFile[],
    status: (f: StatusFile) => string,
  ): ChangeRow[] => list.map((f) => ({ ...f, status: status(f), group }))
  return {
    conflicts: of(
      'conflicts',
      files.filter((f) => f.kind === 'conflict'),
      () => 'U',
    ),
    staged: of(
      'staged',
      files.filter((f) => f.kind === 'changed' && f.index !== '.'),
      (f) => f.index,
    ),
    unstaged: of(
      'unstaged',
      files.filter((f) => f.kind === 'changed' && f.worktree !== '.'),
      (f) => f.worktree,
    ),
    untracked: of(
      'untracked',
      files.filter((f) => f.kind === 'untracked'),
      () => '?',
    ),
  }
}

/** "remote/branch" split on the longest known remote name (a remote may be called "team/a"). */
export const splitRemote = (name: string): { remote: string; branch: string } => {
  const remote = (state.branches?.remotesList ?? [])
    .filter((r) => name.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0]
  if (remote) return { remote, branch: name.slice(remote.length + 1) }
  const slash = name.indexOf('/')
  return slash > 0
    ? { remote: name.slice(0, slash), branch: name.slice(slash + 1) }
    : { remote: name, branch: name }
}

// The Git panel's shared state, plus the helpers that derive from it (change sections, remote names)
// and the request helper that scopes calls to the repository on show.
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'
import type { Branches } from '#src/modules/branches/branches.types.ts'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import type { RepoStatus, StatusFile } from '#src/modules/changes/changes.types.ts'
import type { Stash } from '#src/modules/stash/stash.types.ts'
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { createGraph, type GraphRow } from '../modules/log/ui/graph-layout.ts'
import { request } from '../core/ui/request.service.ts'

/** What the log's search box looks in: messages and hashes, changed files, or changed text. */
export type SearchKind = 'message' | 'file' | 'content'
export type Filters = { ref: string; kind: SearchKind; text: string; author: string; since: string }
export type ChangeGroup = 'conflicts' | 'staged' | 'unstaged' | 'untracked'
export type ChangeRow = StatusFile & { status: string; group: ChangeGroup }
export type Tab = 'log' | 'changes' | 'board'

export const emptyFilters = (): Filters => ({
  ref: 'all',
  kind: 'message',
  text: '',
  author: '',
  since: '',
})

const graph = createGraph()

// Flags describing a stash that was applied or popped into a conflicted tree.
const stashFlags = { stashConflict: false, stashKept: false }

export const state = {
  workspaces: [] as WorkspaceEntry[],
  repo: null as string | null,
  branches: null as Branches | null,
  status: null as RepoStatus | null,
  stashes: [] as Stash[],
  // Log
  commits: [] as Commit[],
  rows: [] as GraphRow[],
  graph,
  hasMore: false,
  loadingLog: false,
  logToken: 0,
  filters: emptyFilters(),
  pageSize: 500,
  /** Diffs open in their own editor tab (the diffOpen setting), else inside the panel. */
  diffInTab: true,
  /** Author pictures from the repository's remote or Gravatar (the authorAvatars setting). */
  authorAvatars: true,
  selected: null as string | null,
  details: null as CommitDetails | null,
  // Branch tree
  favorites: {} as Record<string, string[]>,
  collapsed: new Set<string>(['tags']),
  branchSel: null as string | null,
  // Changes
  tab: 'log' as Tab,
  changeSel: null as string | null,
  stashesOpen: true,
  // Actions and conflicts
  acting: false,
  lastOp: '',
  conflictCount: null as number | null,
  ...stashFlags,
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

type Section = {
  group: ChangeGroup
  /** Which files belong to the section. */
  has: (f: StatusFile) => boolean
  /** The one-letter state shown for a file in it. */
  letter: (f: StatusFile) => string
}

/** A tracked file whose index (staged) or worktree (unstaged) side is not "." (unchanged). */
const differs = (f: StatusFile, side: 'index' | 'worktree'): boolean =>
  f.kind === 'changed' && f[side] !== '.'

const SECTIONS: Section[] = [
  { group: 'conflicts', has: (f) => f.kind === 'conflict', letter: () => 'U' },
  { group: 'staged', has: (f) => differs(f, 'index'), letter: (f) => f.index },
  { group: 'unstaged', has: (f) => differs(f, 'worktree'), letter: (f) => f.worktree },
  { group: 'untracked', has: (f) => f.kind === 'untracked', letter: () => '?' },
]

/** The working tree's files, sorted into the sections of the Changes tab. */
export const changeGroups = (): Record<ChangeGroup, ChangeRow[]> => {
  const entries = state.status?.files ?? []
  const sections = SECTIONS.map(({ group, has, letter }): [ChangeGroup, ChangeRow[]] => [
    group,
    entries.filter(has).map((f) => ({ ...f, status: letter(f), group })),
  ])
  return Object.fromEntries(sections) as Record<ChangeGroup, ChangeRow[]>
}

/**
 * Splits "remote/branch" at the remote's name. The longest known remote wins, because a remote
 * itself may contain a slash ("team/a"); an unknown prefix falls back to the first slash.
 */
export const splitRemote = (name: string): { remote: string; branch: string } => {
  const byLength = [...(state.branches?.remotesList ?? [])].sort((a, b) => b.length - a.length)
  const known = byLength.find((r) => name.startsWith(`${r}/`))
  if (known) return { remote: known, branch: name.slice(known.length + 1) }
  const cut = name.indexOf('/')
  if (cut <= 0) return { remote: name, branch: name }
  return { remote: name.slice(0, cut), branch: name.slice(cut + 1) }
}

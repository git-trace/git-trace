// Measures one worktree against the base branch: its state, divergence and merge conflicts.
import path from 'node:path'
import type { BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import type { MeasuredRow } from './board-logic.ts'
import { parseMergeTreeNames, type WorktreeEntry } from './worktrees.parse.ts'

/** What Orca knows about the workspace behind a worktree. */
export type BoardWorkspace = { id: string; name: string; agent: BoardRow['agent'] }

export type BoardBase = { name: string; sha: string; exact: boolean }

const GIT_TIMEOUT_MS = 20_000

type Git = (args: string[], okExitCodes?: number[]) => Promise<string>

const names = (output: string): string[] => output.split('\0').filter(Boolean)

const emptyRow = (
  wt: WorktreeEntry,
  base: BoardBase,
  ws: BoardWorkspace | undefined,
): BoardRow => ({
  path: wt.path,
  name: ws?.name ?? path.basename(wt.path),
  workspaceId: ws?.id ?? null,
  agent: ws?.agent ?? null,
  branch: wt.branch,
  head: wt.head,
  isBase: wt.branch === base.name,
  ahead: 0,
  behind: 0,
  mergeBase: null,
  upstream: null,
  upAhead: 0,
  upBehind: 0,
  dirty: 0,
  lastTime: 0,
  lastSubject: '',
  conflicts: [],
  overlaps: [],
})

/** Working tree state and the latest commit; returns the dirty paths. */
const readLocalState = async (row: BoardRow, git: Git): Promise<string[]> => {
  const [statusOut, lastOut] = await Promise.all([
    git(['status', '-z', '--branch', '--porcelain=v2', '--untracked-files=normal']),
    git(['log', '--format=%ct%x00%s', '-n', '1', 'HEAD'], [0, 128]),
  ])
  const status = parseStatus(statusOut)
  const [seconds, subject] = lastOut.trim().split('\0')
  row.upstream = status.upstream
  row.upAhead = status.ahead
  row.upBehind = status.behind
  row.dirty = status.files.length
  row.lastTime = Number(seconds) * 1000 || 0
  row.lastSubject = subject ?? ''
  return status.files.map((f) => f.path)
}

/** Commits either side of the merge base; returns every path changed here since then. */
const readDivergence = async (
  row: BoardRow,
  git: Git,
  baseSha: string,
  dirty: string[],
): Promise<Set<string>> => {
  const [counts, mergeBase] = await Promise.all([
    git(['rev-list', '--count', '--left-right', `${baseSha}...HEAD`]),
    git(['merge-base', baseSha, 'HEAD'], [0, 1]),
  ])
  const [behind, ahead] = counts.trim().split(/\s+/).map(Number)
  row.ahead = ahead || 0
  row.behind = behind || 0
  row.mergeBase = mergeBase.trim() || null
  const committed = row.mergeBase
    ? names(await git(['diff', '-z', '--name-only', row.mergeBase, 'HEAD']))
    : []
  return new Set([...committed, ...dirty])
}

/** Exact via `merge-tree` on git 2.38+ (committed work only), else files changed on both sides. */
const readConflicts = async (
  row: BoardRow,
  git: Git,
  base: BoardBase,
  changed: Set<string>,
): Promise<void> => {
  if (base.exact) {
    if (!row.ahead) return
    const out = await git(
      ['merge-tree', '--name-only', '--write-tree', '--no-messages', base.sha, 'HEAD'],
      [0, 1],
    )
    row.conflicts = parseMergeTreeNames(out)
  } else if (row.mergeBase && changed.size > 0) {
    const theirs = names(await git(['diff', '-z', '--name-only', row.mergeBase, base.sha]))
    row.conflicts = theirs.filter((file) => changed.has(file))
  }
}

export const measureWorktree = async (
  wt: WorktreeEntry,
  base: BoardBase,
  ws: BoardWorkspace | undefined,
): Promise<MeasuredRow> => {
  const row = emptyRow(wt, base, ws)
  const changed = new Set<string>()
  const git: Git = (args, okExitCodes = [0]) =>
    runGit(wt.path, args, { okExitCodes, timeoutMs: GIT_TIMEOUT_MS })
  try {
    const dirty = await readLocalState(row, git)
    if (!row.isBase) {
      for (const file of await readDivergence(row, git, base.sha, dirty)) changed.add(file)
      await readConflicts(row, git, base, changed)
    }
  } catch (err) {
    row.error = String((err as Error)?.message ?? err).split('\n')[0]
  }
  return { row, changed }
}

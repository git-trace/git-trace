// The worktree board: every worktree of a project against a base branch, with Orca's agent state,
// what each would conflict with when merged, and which worktrees change the same files.
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { AgentState, Board, BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { parseMergeTreeNames, parseWorktreeList, type WorktreeEntry } from './worktrees.parse.ts'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { mapLimit, runGit } from '../../../core/worker/git-runner.ts'

type Workspace = { id: string; name: string; agent: AgentState | null }
type Row = BoardRow & { changed: Set<string> }

const MAX_FILES = 5
const split = (out: string, sep = '\n'): string[] => out.split(sep).filter(Boolean)

let mergeTreeOk: boolean | null = null
/** git 2.38 added `merge-tree --write-tree`, a real merge that touches no worktree. */
const hasMergeTree = async (repo: string): Promise<boolean> => {
  if (mergeTreeOk === null) {
    const m = /(\d+)\.(\d+)/.exec(await runGit(repo, ['version']))
    mergeTreeOk = !!m && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) >= 38))
  }
  return mergeTreeOk
}

/** origin's default branch when it is a local branch too, else main, master or develop. */
const defaultBase = async (repo: string, branches: string[]): Promise<string> => {
  const remote = (
    await runGit(repo, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'], {
      okExitCodes: [0, 1, 128],
    })
  ).trim()
  const local = remote.replace(/^origin\//, '')
  for (const b of [local, 'main', 'master', 'develop']) if (b && branches.includes(b)) return b
  return remote || branches[0] || 'HEAD'
}

/** Orca's local workspaces by path, with their agent state. */
const workspacesByPath = async (orca: OrcaWorkerApi): Promise<Map<string, Workspace>> => {
  const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
  const map = new Map<string, Workspace>()
  for (const w of workspaces) {
    if (w.hostId && w.hostId !== 'local') continue
    map.set(path.resolve(w.path), { id: w.id, name: w.name, agent: w.status?.state ?? null })
  }
  return map
}

const readRow = async (
  wt: WorktreeEntry,
  base: string,
  baseSha: string,
  exact: boolean,
  ws: Workspace | undefined,
): Promise<Row> => {
  const row: Row = {
    path: wt.path,
    name: ws?.name ?? path.basename(wt.path),
    workspaceId: ws?.id ?? null,
    agent: ws?.agent ?? null,
    branch: wt.branch,
    head: wt.head,
    isBase: wt.branch === base,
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
    changed: new Set(),
  }
  try {
    const git = (args: string[], ok = [0]): Promise<string> =>
      runGit(wt.path, args, { okExitCodes: ok, timeoutMs: 20_000 })
    const [statusOut, lastOut] = await Promise.all([
      git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal']),
      git(['log', '-1', '--format=%ct%x00%s', 'HEAD'], [0, 128]),
    ])
    const st = parseStatus(statusOut)
    const [time, subject] = lastOut.trim().split('\0')
    Object.assign(row, {
      upstream: st.upstream,
      upAhead: st.ahead,
      upBehind: st.behind,
      dirty: st.files.length,
      lastTime: Number(time) * 1000 || 0,
      lastSubject: subject ?? '',
    })
    const dirtyPaths = st.files.map((f) => f.path)
    if (row.isBase) return row
    const [counts, mb] = await Promise.all([
      git(['rev-list', '--left-right', '--count', `${baseSha}...HEAD`]),
      git(['merge-base', baseSha, 'HEAD'], [0, 1]),
    ])
    const [behind, ahead] = counts.trim().split(/\s+/).map(Number)
    row.ahead = ahead || 0
    row.behind = behind || 0
    row.mergeBase = mb.trim() || null
    const committed = row.mergeBase
      ? split(await git(['diff', '--name-only', '-z', row.mergeBase, 'HEAD']), '\0')
      : []
    row.changed = new Set([...committed, ...dirtyPaths])
    if (exact && row.ahead) {
      // Committed work only: what a merge of this branch would do right now.
      const out = await git(
        ['merge-tree', '--write-tree', '--name-only', '--no-messages', baseSha, 'HEAD'],
        [0, 1],
      )
      row.conflicts = parseMergeTreeNames(out)
    } else if (!exact && row.mergeBase && row.changed.size) {
      const theirs = split(await git(['diff', '--name-only', '-z', row.mergeBase, baseSha]), '\0')
      row.conflicts = theirs.filter((f) => row.changed.has(f))
    }
  } catch (err) {
    row.error = String((err as Error)?.message ?? err).split('\n')[0]
  }
  return row
}

/** Worktrees changing the same files, both ways round; the base is left out. */
const addOverlaps = (rows: Row[]): void => {
  const work = rows.filter((r) => !r.isBase && r.changed.size)
  for (let i = 0; i < work.length; i++)
    for (let j = i + 1; j < work.length; j++) {
      const [a, b] = [work[i], work[j]]
      const files = [...a.changed].filter((f) => b.changed.has(f))
      if (!files.length) continue
      const shown = files.slice(0, MAX_FILES)
      a.overlaps.push({ name: b.name, files: shown, count: files.length })
      b.overlaps.push({ name: a.name, files: shown, count: files.length })
    }
}

export const readBoard = async (
  orca: OrcaWorkerApi,
  repo: string,
  base?: string,
): Promise<Board> => {
  const [listOut, branchOut, workspaces] = await Promise.all([
    runGit(repo, ['worktree', 'list', '--porcelain']),
    runGit(repo, ['for-each-ref', '--format=%(refname:short)', '--count=300', 'refs/heads']),
    workspacesByPath(orca).catch(() => new Map<string, Workspace>()),
  ])
  const branches = split(branchOut)
  const baseName = base ? assertRev(base) : await defaultBase(repo, branches)
  const [baseSha, exact] = await Promise.all([
    runGit(repo, ['rev-parse', '--verify', '--quiet', `${baseName}^{commit}`]).then((s) =>
      s.trim(),
    ),
    hasMergeTree(repo),
  ])
  const worktrees = parseWorktreeList(listOut).filter((w) => !w.bare && !w.prunable)
  const rows = await mapLimit(worktrees, 4, (wt) =>
    readRow(wt, baseName, baseSha, exact, workspaces.get(path.resolve(wt.path))),
  )
  addOverlaps(rows)
  // The base first, then the most recently active.
  rows.sort((a, b) => Number(b.isBase) - Number(a.isBase) || b.lastTime - a.lastTime)
  return {
    base: baseName,
    branches,
    exact,
    rows: rows.map(({ changed: _changed, ...r }) => r),
  }
}

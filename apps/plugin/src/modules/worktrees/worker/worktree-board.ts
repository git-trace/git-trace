// The worktree board: every worktree of a project against a base branch, with Orca's agent state,
// what each would conflict with when merged, and which worktrees change the same files.
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Board } from '#src/modules/worktrees/worktrees.types.ts'
import { assertRev } from '../../../core/worker/git-guards.ts'
import { mapLimit, runGit } from '../../../core/worker/git-runner.ts'
import { attachOverlaps, orderRows, supportsMergeTreeWrite } from './board-logic.ts'
import { measureWorktree, type BoardBase, type BoardWorkspace } from './board-row.ts'
import { parseWorktreeList } from './worktrees.parse.ts'

const MEASURE_PARALLEL = 4
const BRANCH_LIMIT = 300
// Exit 1 means origin has no HEAD ref, 128 means there is no origin at all.
const ORIGIN_HEAD_ARGS = ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']
const FALLBACK_BASES = ['main', 'master', 'develop']

const lines = (output: string): string[] => output.split('\n').filter(Boolean)

let mergeTreeWrite: boolean | null = null
const canWriteMergeTree = async (repo: string): Promise<boolean> => {
  mergeTreeWrite ??= supportsMergeTreeWrite(await runGit(repo, ['version']))
  return mergeTreeWrite
}

/** origin's default branch when it also exists locally, else main, master or develop. */
const guessBase = async (repo: string, branches: string[]): Promise<string> => {
  const head = await runGit(repo, ORIGIN_HEAD_ARGS, { okExitCodes: [0, 1, 128] })
  const remoteHead = head.trim()
  const originDefault = remoteHead.replace(/^origin\//, '')
  const pick = [originDefault, ...FALLBACK_BASES].find((name) => name && branches.includes(name))
  return pick ?? (remoteHead || branches[0] || 'HEAD')
}

/** Orca's local workspaces by resolved path, with their agent state. */
const indexWorkspaces = async (orca: OrcaWorkerApi): Promise<Map<string, BoardWorkspace>> => {
  const reply = await orca.host.call('workspace.list', { includeStatus: true })
  const byPath = new Map<string, BoardWorkspace>()
  for (const w of reply.workspaces) {
    const remote = Boolean(w.hostId) && w.hostId !== 'local'
    if (remote) continue
    byPath.set(path.resolve(w.path), { id: w.id, name: w.name, agent: w.status?.state ?? null })
  }
  return byPath
}

export const readBoard = async (
  orca: OrcaWorkerApi,
  repo: string,
  requestedBase?: string,
): Promise<Board> => {
  const [worktreeText, branchText, workspaces] = await Promise.all([
    runGit(repo, ['worktree', 'list', '--porcelain']),
    runGit(repo, [
      'for-each-ref',
      '--count=' + BRANCH_LIMIT,
      '--format=%(refname:short)',
      'refs/heads',
    ]),
    indexWorkspaces(orca).catch(() => new Map<string, BoardWorkspace>()),
  ])
  const branches = lines(branchText)
  const name = requestedBase ? assertRev(requestedBase) : await guessBase(repo, branches)
  const [sha, exact] = await Promise.all([
    runGit(repo, ['rev-parse', '--quiet', '--verify', `${name}^{commit}`]),
    canWriteMergeTree(repo),
  ])
  const base: BoardBase = { name, sha: sha.trim(), exact }
  const worktrees = parseWorktreeList(worktreeText).filter((w) => !w.bare && !w.prunable)
  const measured = await mapLimit(worktrees, MEASURE_PARALLEL, (wt) =>
    measureWorktree(wt, base, workspaces.get(path.resolve(wt.path))),
  )
  attachOverlaps(measured)
  return { base: name, branches, exact, rows: orderRows(measured.map((m) => m.row)) }
}

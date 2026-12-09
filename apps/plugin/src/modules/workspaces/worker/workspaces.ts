// Orca's workspaces as Git sees them: which project each worktree belongs to, and which one is focused.
import type { OrcaWorkerApi } from 'orca/worker'
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { mapLimit, runGit } from '../../../core/worker/git-runner.ts'

type HostWorkspace = {
  id: string
  kind: string
  name: string
  project?: string | null
  path: string
  branch: string | null
  hostId: string | null
}
type FocusContext = { workspaceId?: string; branch: string; displayName: string } | null
type ProjectInfo = { git: boolean; project: string | null; root: string | null; main: boolean }

const NOT_GIT: ProjectInfo = { git: false, project: null, root: null, main: false }

/** Answers already known by path, so a context read never waits on paths asked before. */
const known = new Map<string, ProjectInfo>()
/** Folders that are not Git, with when to ask again (a later `git init` shows up then). */
const notGit = new Map<string, number>()
const NOT_GIT_TTL = 60_000

const knownInfo = (path: string): ProjectInfo | undefined =>
  known.get(path) ?? ((notGit.get(path) ?? 0) > Date.now() ? NOT_GIT : undefined)
const asking = new Map<string, Promise<ProjectInfo>>()

/** The repository a folder belongs to. Cached: it never changes for a worktree; a non-Git folder for a minute. */
export const projectOf = (path: string): Promise<ProjectInfo> => {
  const hit = knownInfo(path)
  if (hit) return Promise.resolve(hit)
  const pending = asking.get(path)
  if (pending) return pending
  const run = runGit(
    path,
    ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'],
    { timeoutMs: 15_000 },
  )
    .then(
      (out): ProjectInfo => {
        const [common, top] = out.trim().split('\n')
        const root = common.replace(/\/\.git\/?$/, '')
        const name = root.split('/').filter(Boolean).pop() ?? root
        return { git: true, project: name.replace(/\.git$/, ''), root, main: top === root }
      },
      () => NOT_GIT,
    )
    .then((info) => {
      if (info.git) known.set(path, info)
      else notGit.set(path, Date.now() + NOT_GIT_TTL)
      asking.delete(path)
      return info
    })
  asking.set(path, run)
  return run
}

const plainBranch = (b: string | null | undefined): string =>
  (b ?? '').replace(/^refs\/heads\//, '')

/** A first guess while git is asked: Orca's own project name, else the folder layout. */
const guessProject = (w: HostWorkspace): string => {
  if (w.project) return w.project
  const parts = w.path.replace(/\\/g, '/').split('/').filter(Boolean)
  const i = parts.lastIndexOf('workspaces')
  return i >= 0 && parts[i + 1] && i + 2 < parts.length ? parts[i + 1] : (parts.at(-1) ?? w.path)
}

/**
 * Every workspace that fits the focus, best evidence first. Orca names the focused one by id;
 * older Orca only by display name and branch, which several worktrees can share ("main").
 */
export const focusCandidates = (workspaces: HostWorkspace[], context: FocusContext): string[] => {
  if (!context) return []
  const id = context.workspaceId
  if (id) {
    const idPath = id.includes('::') ? id.slice(id.indexOf('::') + 2) : null
    const hit = workspaces.find((w) => w.id === id) ?? workspaces.find((w) => w.path === idPath)
    if (hit) return [hit.id]
  }
  const branch = plainBranch(context.branch)
  const byBoth = workspaces.filter(
    (w) => w.name === context.displayName && plainBranch(w.branch) === branch,
  )
  if (byBoth.length) return byBoth.map((w) => w.id)
  const byName = workspaces.filter((w) => w.name === context.displayName)
  if (byName.length) return byName.map((w) => w.id)
  return branch ? workspaces.filter((w) => plainBranch(w.branch) === branch).map((w) => w.id) : []
}

/** The one focused workspace, or null when there is none or it stays ambiguous. */
export const matchFocused = (
  workspaces: HostWorkspace[],
  context: FocusContext,
  prefer: string | null = null,
): string | null => {
  const ids = focusCandidates(workspaces, context)
  if (ids.length === 1) return ids[0]
  return prefer && ids.includes(prefer) ? prefer : null
}

/** Local workspaces only: git runs on this machine. */
export const localWorkspaces = async (orca: OrcaWorkerApi): Promise<HostWorkspace[]> => {
  const { workspaces } = await orca.host.call('workspace.list')
  return workspaces.filter((w) => !w.hostId || w.hostId === 'local')
}

let resolving: Promise<unknown> | null = null

/**
 * Answers at once from what is known: the focused workspace is resolved first, the rest in the
 * background, after which panels hear `workspaces.updated` and ask again.
 */
export const listWorkspaces = async (orca: OrcaWorkerApi): Promise<RepoContext> => {
  const [usable, context] = await Promise.all([
    localWorkspaces(orca),
    orca.host.call('workspace.readContext').catch(() => null),
  ])
  const candidates = focusCandidates(usable, context)
  for (const id of candidates.slice(0, 4)) {
    const w = usable.find((x) => x.id === id)
    if (w) await projectOf(w.path)
  }
  const unknown = usable.filter((w) => !knownInfo(w.path))
  if (unknown.length && !resolving) {
    // Panels ask again on workspaces.updated, so post only when an answer differs from the guess
    // they got (a Git project): posting for a folder that stays non-Git would loop.
    const wasNotGit = new Set(unknown.filter((w) => notGit.has(w.path)).map((w) => w.path))
    resolving = mapLimit(unknown, 6, (w) => projectOf(w.path))
      .then((infos) => {
        if (infos.some((info, k) => info.git || !wasNotGit.has(unknown[k].path)))
          orca.panels.post('workspaces.updated', {})
      })
      .catch(() => undefined)
      .finally(() => (resolving = null))
  }
  const entries: WorkspaceEntry[] = usable.map((w) => {
    const info = knownInfo(w.path)
    return {
      id: w.id,
      kind: w.kind,
      name: w.name,
      path: w.path,
      branch: plainBranch(w.branch) || null,
      ...(info ?? { git: true, project: guessProject(w), root: null, main: false, pending: true }),
    }
  })
  return {
    workspaces: entries,
    focused: candidates.length === 1 ? candidates[0] : null,
    candidates,
    hasContext: !!context,
  }
}

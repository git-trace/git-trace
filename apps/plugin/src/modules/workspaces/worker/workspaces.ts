// Orca's workspaces as Git sees them: the project each worktree belongs to and which one is focused.
import type { OrcaWorkerApi } from 'orca/worker'
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { mapLimit } from '../../../core/worker/git-runner.ts'
import {
  bareBranch,
  focusCandidates,
  type FocusContext,
  type HostWorkspace,
} from './focus-match.ts'
import { projectOf, recallProject, wasRecordedNonGit, type ProjectInfo } from './project-info.ts'

export { focusCandidates, matchFocused } from './focus-match.ts'
export { projectOf } from './project-info.ts'

/** How many of the best focus matches are resolved before answering (the rest ride along later). */
const RESOLVE_BEFORE_REPLY = 4
const BACKGROUND_PARALLEL = 6

const runsOnThisMachine = (hostId: string | null | undefined): boolean =>
  !hostId || hostId === 'local'

/** Local workspaces only: git runs on this machine. */
export const localWorkspaces = async (orca: OrcaWorkerApi): Promise<HostWorkspace[]> => {
  const reply = await orca.host.call('workspace.list')
  return reply.workspaces.filter((w) => runsOnThisMachine(w.hostId))
}

/** Folder-layout guess shown while git has not answered: Orca's project name, else the layout. */
export const provisionalProject = (w: HostWorkspace): string => {
  if (w.project) return w.project
  const segments = w.path.split(/[\\/]+/).filter(Boolean)
  const anchor = segments.lastIndexOf('workspaces')
  const ownerFolder = anchor >= 0 && anchor + 2 < segments.length ? segments[anchor + 1] : undefined
  return ownerFolder ?? segments[segments.length - 1] ?? w.path
}

let backgroundScan: Promise<void> | null = null

/**
 * Resolves every still-unknown path off the reply's critical path, then tells panels to ask again.
 * Panels re-ask on `workspaces.updated`, so it is only posted when an answer differs from the guess
 * they were given (a Git project): posting for a folder that stays non-Git would loop forever.
 */
const scanInBackground = (orca: OrcaWorkerApi, pending: HostWorkspace[]): void => {
  if (pending.length === 0 || backgroundScan) return
  const knownPlain = new Set(pending.filter((w) => wasRecordedNonGit(w.path)).map((w) => w.path))
  backgroundScan = (async () => {
    try {
      const infos = await mapLimit(pending, BACKGROUND_PARALLEL, (w) => projectOf(w.path))
      const news = infos.some((info, k) => info.git || !knownPlain.has(pending[k].path))
      if (news) orca.panels.post('workspaces.updated', {})
    } catch {
      // A failed scan only means the next listing tries again.
    } finally {
      backgroundScan = null
    }
  })()
}

const entryFor = (w: HostWorkspace, info: ProjectInfo | undefined): WorkspaceEntry => ({
  path: w.path,
  name: w.name,
  kind: w.kind,
  id: w.id,
  branch: bareBranch(w.branch) || null,
  ...(info ?? {
    git: true,
    project: provisionalProject(w),
    root: null,
    main: false,
    pending: true,
  }),
})

/**
 * Answers at once from what is known: the focused workspace is resolved first, the rest in the
 * background.
 */
export const listWorkspaces = async (orca: OrcaWorkerApi): Promise<RepoContext> => {
  const [local, context]: [HostWorkspace[], FocusContext] = await Promise.all([
    localWorkspaces(orca),
    orca.host.call('workspace.readContext').catch(() => null),
  ])
  const candidates = focusCandidates(local, context)
  for (const id of candidates.slice(0, RESOLVE_BEFORE_REPLY)) {
    const match = local.find((w) => w.id === id)
    if (match) await projectOf(match.path)
  }
  scanInBackground(
    orca,
    local.filter((w) => !recallProject(w.path)),
  )
  return {
    workspaces: local.map((w) => entryFor(w, recallProject(w.path))),
    focused: candidates.length === 1 ? candidates[0] : null,
    candidates,
    hasContext: Boolean(context),
  }
}

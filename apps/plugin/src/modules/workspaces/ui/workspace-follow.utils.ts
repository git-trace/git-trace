// The decisions behind "which repository does the panel show": reading Orca's focus report, and
// choosing the next repository after a fresh workspace list. Pure, so they can be tested without a DOM.
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'

export type FocusHints = {
  /** Workspace id the person picked last. */
  lastPickedId: string | null
  /** Id of the workspace whose repository the panel is showing now. */
  shownId: string | undefined
  /** Id of the workspace Orca was last seen focusing. */
  focusedId: string | null | undefined
}

/**
 * The workspace Orca has focused. Orca may name it by display name and branch only, which several
 * workspaces can share, so ties go to what the person picked last or what the panel already shows.
 * undefined: Orca reports no focus (Settings is open). null: still ambiguous. Neither moves the panel.
 */
export const resolveFocus = (ctx: RepoContext, hints: FocusHints): string | null | undefined => {
  if (ctx.hasContext === false) return undefined
  const options = ctx.candidates.length ? ctx.candidates : ctx.focused ? [ctx.focused] : []
  if (options.length < 2) return options[0] ?? null
  const preferred = [hints.lastPickedId, hints.shownId, hints.focusedId]
  return preferred.find((id) => id && options.includes(id)) ?? null
}

export type NextRepoInput = {
  workspaces: WorkspaceEntry[]
  /** Repository path shown now. */
  current: string | null
  /** The focused workspace, when it is a Git one. */
  focused: WorkspaceEntry | undefined
  /** Orca's focus moved, the panel follows it, and the person did not pick anything meanwhile. */
  followFocus: boolean
  lastPickedId: string | null
}

/** The repository path to show after a workspace list arrived. null when no workspace is Git. */
export const nextRepoPath = (input: NextRepoInput): string | null => {
  const { workspaces, focused } = input
  const anyGit = workspaces.find((w) => w.git)?.path
  const wanted = input.followFocus && focused ? focused.path : input.current
  if (!wanted) {
    const lastPicked = workspaces.find((w) => w.id === input.lastPickedId && w.git)
    return focused?.path ?? lastPicked?.path ?? anyGit ?? null
  }
  // A workspace the person had open may have been removed from Orca meanwhile.
  return workspaces.some((w) => w.path === wanted) ? wanted : (focused?.path ?? anyGit ?? null)
}

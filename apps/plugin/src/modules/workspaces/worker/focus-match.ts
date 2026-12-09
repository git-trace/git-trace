// Matching Orca's "focused workspace" report to one of its workspaces.
export type HostWorkspace = {
  id: string
  kind: string
  name: string
  project?: string | null
  path: string
  branch: string | null
  hostId: string | null
}

export type FocusContext = { workspaceId?: string; branch: string; displayName: string } | null

export const bareBranch = (ref: string | null | undefined): string =>
  (ref ?? '').replace(/^refs\/heads\//, '')

/** Workspace ids look like `<host>::<path>`; the path part identifies a worktree on older Orca. */
const findById = (list: HostWorkspace[], id: string): HostWorkspace | undefined => {
  const exact = list.find((w) => w.id === id)
  if (exact) return exact
  const cut = id.indexOf('::')
  return cut < 0 ? undefined : list.find((w) => w.path === id.slice(cut + 2))
}

/**
 * Every workspace that fits the focus, best evidence first. Newer Orca names the focused one by id;
 * older Orca gives only a display name and branch, which several worktrees can share ("main").
 */
export const focusCandidates = (list: HostWorkspace[], context: FocusContext): string[] => {
  if (context === null) return []
  const byId = context.workspaceId ? findById(list, context.workspaceId) : undefined
  if (byId) return [byId.id]
  const wanted = bareBranch(context.branch)
  const tiers: ((w: HostWorkspace) => boolean)[] = [
    (w) => w.name === context.displayName && bareBranch(w.branch) === wanted,
    (w) => w.name === context.displayName,
    (w) => wanted !== '' && bareBranch(w.branch) === wanted,
  ]
  for (const fits of tiers) {
    const found = list.filter(fits)
    if (found.length > 0) return found.map((w) => w.id)
  }
  return []
}

/** The one focused workspace, or null when there is none or it stays ambiguous (`prefer` breaks a tie). */
export const matchFocused = (
  list: HostWorkspace[],
  context: FocusContext,
  prefer: string | null = null,
): string | null => {
  const ids = focusCandidates(list, context)
  const [only, ...rest] = ids
  if (only !== undefined && rest.length === 0) return only
  return prefer !== null && ids.includes(prefer) ? prefer : null
}

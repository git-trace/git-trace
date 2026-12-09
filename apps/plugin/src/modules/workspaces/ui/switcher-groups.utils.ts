// Pure list logic of the project switcher: grouping and filtering workspaces, and arrow-key stepping.
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'

export const NON_GIT_GROUP = 'Not a Git repository'

export type WorkspaceGroup = { project: string; members: WorkspaceEntry[] }

const matchesQuery = (w: WorkspaceEntry, terms: string[]): boolean => {
  const haystack = [w.project ?? NON_GIT_GROUP, w.name, w.branch ?? ''].join(' ').toLowerCase()
  return terms.every((term) => haystack.includes(term))
}

/** Main worktree first, then by name with numbers read as numbers (wt2 before wt10). */
const byMainThenName = (a: WorkspaceEntry, b: WorkspaceEntry): number => {
  if (a.main !== b.main) return a.main ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { numeric: true })
}

/**
 * Workspaces matching `query` (every word must appear in project, name or branch), grouped by
 * project. The group of `currentProject` comes first, then groups with a Git workspace, then the rest.
 */
export const groupWorkspaces = (
  workspaces: WorkspaceEntry[],
  query: string,
  currentProject: string | null | undefined,
): WorkspaceGroup[] => {
  const trimmed = query.trim().toLowerCase()
  const terms = trimmed ? trimmed.split(/\s+/) : []
  const byProject = new Map<string, WorkspaceEntry[]>()
  for (const w of workspaces) {
    if (!matchesQuery(w, terms)) continue
    const key = w.project ?? NON_GIT_GROUP
    const bucket = byProject.get(key)
    if (bucket) bucket.push(w)
    else byProject.set(key, [w])
  }
  const tier = (g: WorkspaceGroup): number => {
    if (g.project === currentProject) return 0
    return g.members.some((w) => w.git) ? 1 : 2
  }
  return [...byProject]
    .map(([project, members]) => ({ project, members: members.sort(byMainThenName) }))
    .sort((a, b) => tier(a) - tier(b) || a.project.localeCompare(b.project))
}

/**
 * The index an arrow key lands on: the next Git entry in that direction, wrapping around, skipping
 * entries that cannot be picked. null when none can.
 */
export const stepToPickable = (
  items: WorkspaceEntry[],
  from: number,
  direction: 1 | -1,
): number | null => {
  const total = items.length
  for (let hop = 1; hop <= total; hop++) {
    const index = (((from + direction * hop) % total) + total) % total
    if (items[index].git) return index
  }
  return null
}

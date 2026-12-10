// Turns VS Code's folders into the rows of Orca's `workspace.list`: each Git worktree once (a
// folder inside a repository stands for its worktree), the repository's other worktrees too, and
// plain folders as they are. Pure, so it is tested without VS Code.

export type WorkspaceRow = {
  id: string
  kind: 'worktree' | 'folder'
  name: string
  project: string | null
  path: string
  branch: string | null
  hostId: 'local'
}

/** What git says about one folder: its worktrees (the main one first), or null outside Git. */
export type FolderScan = {
  folder: string
  worktrees: { path: string; branch: string | null; bare: boolean; prunable: boolean }[] | null
  /** The worktree that holds the folder. */
  toplevel: string | null
}

const baseName = (p: string): string =>
  p
    .split(/[\\/]+/)
    .filter(Boolean)
    .pop() ?? p

/** Ids keep Orca's `<host>::<path>` form, which the plugin's focus matching understands. */
export const rowId = (p: string): string => `local::${p}`

export const workspaceRows = (scans: FolderScan[]): WorkspaceRow[] => {
  const rows = new Map<string, WorkspaceRow>()
  const add = (row: WorkspaceRow): void => void (rows.has(row.path) || rows.set(row.path, row))
  for (const { folder, worktrees, toplevel } of scans) {
    const usable = worktrees?.filter((w) => !w.bare && !w.prunable) ?? []
    if (!toplevel || usable.length === 0) {
      add({
        id: rowId(folder),
        kind: 'folder',
        name: baseName(folder),
        project: null,
        path: folder,
        branch: null,
        hostId: 'local',
      })
      continue
    }
    const project = baseName(worktrees?.[0]?.path ?? toplevel)
    const own = usable.find((w) => w.path === toplevel)
    add({
      id: rowId(toplevel),
      kind: 'worktree',
      name: baseName(toplevel),
      project,
      path: toplevel,
      branch: own?.branch ?? null,
      hostId: 'local',
    })
    for (const w of usable)
      add({
        id: rowId(w.path),
        kind: 'worktree',
        name: baseName(w.path),
        project,
        path: w.path,
        branch: w.branch,
        hostId: 'local',
      })
  }
  return [...rows.values()]
}

const slashes = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '')

/** The row a file belongs to: the deepest row whose folder holds it. */
export const rowOfFile = (rows: WorkspaceRow[], file: string): WorkspaceRow | null => {
  const target = slashes(file)
  const holds = (row: WorkspaceRow): boolean => {
    const dir = slashes(row.path)
    return target === dir || target.startsWith(`${dir}/`)
  }
  return rows.filter(holds).sort((a, b) => b.path.length - a.path.length)[0] ?? null
}

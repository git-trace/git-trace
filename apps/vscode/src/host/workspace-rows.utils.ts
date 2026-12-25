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
  /** The folder as git names it, in the worktree's own terms; `folder` is how it was opened. */
  resolved: string | null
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

/** One spelling for comparing paths: forward slashes, no trailing one, an upper-case drive letter. */
const slashes = (p: string): string =>
  p
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .replace(/^[a-z]:/, (drive) => drive.toUpperCase())

const isInside = (dir: string, target: string): boolean =>
  target === dir || target.startsWith(`${dir}/`)

/** A path VS Code gave, in the terms git uses: the part that is a window folder is resolved. */
export const resolveInFolders = (scans: FolderScan[], file: string): string => {
  const target = slashes(file)
  const [holder] = scans
    .filter((s) => s.resolved !== null && isInside(slashes(s.folder), target))
    .sort((a, b) => b.folder.length - a.folder.length)
  if (!holder?.resolved) return file
  return slashes(holder.resolved) + target.slice(slashes(holder.folder).length)
}

/** The row a file belongs to: the deepest row whose folder holds it. */
export const rowOfFile = (rows: WorkspaceRow[], file: string): WorkspaceRow | null => {
  const target = slashes(file)
  const holds = (row: WorkspaceRow): boolean => isInside(slashes(row.path), target)
  return rows.filter(holds).sort((a, b) => b.path.length - a.path.length)[0] ?? null
}

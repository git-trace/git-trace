// Data shapes of Orca workspaces mapped to Git projects.

export type WorkspaceEntry = {
  id: string
  kind: string
  name: string
  path: string
  branch: string | null
  git: boolean
  project: string | null
  root: string | null
  main: boolean
  pending?: boolean
}

export type RepoContext = {
  workspaces: WorkspaceEntry[]
  focused: string | null
  candidates: string[]
  hasContext: boolean
}

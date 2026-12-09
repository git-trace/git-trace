// Requests for Orca workspaces and their Git projects.
import type { RepoContext } from '#src/modules/workspaces/workspaces.types.ts'

declare module 'orca' {
  interface PluginRequests {
    /** Orca's local workspaces with the Git project each belongs to, and which one is focused. */
    'repo.context': { output: RepoContext }
    /** Shows a workspace in Orca's window. */
    'workspace.focus': { input: { workspaceId: string }; output: { opened: boolean } }
  }
}

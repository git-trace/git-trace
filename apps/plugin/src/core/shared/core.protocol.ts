// Requests and events every module shares: git writes, showing a view, and panel notifications.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { GitAction } from '#src/core/shared/action.types.ts'
import type { ViewRequest } from '#src/core/shared/view.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.action': { input: RepoInput & GitAction; output: { output: string } }
    'ui.show': { input: ViewRequest; output: { shown: boolean } }
    /** A view a command asked for while no panel was open to hear it. */
    'ui.pending': { output: { view: ViewRequest | null } }
  }
  interface PluginPanelEvents {
    /** The repository changed: an action, a fetch, or something outside Orca (a terminal). */
    'repo.changed': { repo: string; reason?: string; external?: boolean; from?: string | null }
    /** Worktrees resolved to their Git projects in the background: ask for the context again. */
    'workspaces.updated': Record<string, never>
    'settings.changed': Record<string, never>
    'ui.show': ViewRequest
  }
}

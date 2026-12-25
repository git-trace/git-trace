// Requests and events every module shares: git writes and those still running, showing a view, and
// panel notifications.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { GitAction } from '#src/core/shared/action.types.ts'
import type { ActionReply, Job } from '#src/core/shared/job.types.ts'
import type { ViewRequest } from '#src/core/shared/view.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.action': { input: RepoInput & GitAction; output: ActionReply }
    /** The writes that are running, and those that ended without a panel hearing how. */
    'git.jobs': { output: { jobs: Job[] } }
    /** The person has seen how a write ended: it leaves the list, which is the answer. */
    'git.jobSeen': { input: { id: string }; output: { jobs: Job[] } }
    'ui.show': { input: ViewRequest; output: { shown: boolean } }
    /** A view a command asked for while no panel was open to hear it. */
    'ui.pending': { output: { view: ViewRequest | null } }
  }
  interface PluginPanelEvents {
    /** The repository changed: an action, a fetch, or something outside Orca (a terminal). */
    'repo.changed': { repo: string; reason?: string; external?: boolean; from?: string | null }
    /** Every write there is to know about, each time one of them starts to take long, or ends. */
    'jobs.changed': { jobs: Job[] }
    /** Worktrees resolved to their Git projects in the background: ask for the context again. */
    'workspaces.updated': Record<string, never>
    'settings.changed': Record<string, never>
    'ui.show': ViewRequest
  }
}

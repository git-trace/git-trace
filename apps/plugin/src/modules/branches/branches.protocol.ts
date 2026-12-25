// Requests for branches, remotes and tags.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Branches, PushTargets } from '#src/modules/branches/branches.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.branches': { input: RepoInput; output: Branches }
    /** Asked before a push of a branch whose upstream has another name; null when there is no choice. */
    'git.pushTargets': { input: RepoInput & { branch: string }; output: PushTargets | null }
  }
}

// Requests for branches, remotes and tags.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Branches } from '#src/modules/branches/branches.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.branches': { input: RepoInput; output: Branches }
  }
}

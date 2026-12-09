// Requests for the working tree status.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.status': { input: RepoInput; output: RepoStatus }
  }
}

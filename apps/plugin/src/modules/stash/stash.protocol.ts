// Requests for stashes.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Stash } from '#src/modules/stash/stash.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.stashes': { input: RepoInput; output: Stash[] }
  }
}

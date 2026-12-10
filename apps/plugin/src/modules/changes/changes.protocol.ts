// Requests for the working tree status and the commit message an AI writes.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { CommitSuggestion, RepoStatus } from '#src/modules/changes/changes.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.status': { input: RepoInput; output: RepoStatus }
    'git.suggestMessage': { input: RepoInput; output: CommitSuggestion }
  }
}

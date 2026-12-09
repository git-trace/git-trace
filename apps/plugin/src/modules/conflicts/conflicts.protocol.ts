// Requests for conflicted files and the merge editor tab.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { ConflictInfo, ConflictData } from '#src/modules/conflicts/conflicts.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.conflicts': { input: RepoInput; output: ConflictInfo }
    'git.conflict': { input: RepoInput & { path: string }; output: ConflictData }
    /** Opens the merge editor tab for one conflicted file. */
    'merge.open': { input: RepoInput & { path: string }; output: { opened: boolean } }
  }
}

// Requests for conflicted files and the merge editor tab.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type {
  ConflictHead,
  ConflictInfo,
  ResultPart,
} from '#src/modules/conflicts/conflicts.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.conflicts': { input: RepoInput; output: ConflictInfo }
    'git.conflict': { input: RepoInput & { path: string }; output: ConflictHead }
    /** A later part of a version `git.conflict` returned the first part of. */
    'git.conflictText': {
      input: RepoInput & { sha: string; part: number }
      output: { text: string }
    }
    /** Sends one part of a long Result; `writeResolved` then names the upload and writes the file. */
    'merge.resultPart': { input: RepoInput & ResultPart; output: { received: number } }
    /** Opens the merge editor tab for one conflicted file. */
    'merge.open': { input: RepoInput & { path: string }; output: { opened: boolean } }
  }
}

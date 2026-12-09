// Requests for blame, file history and their editor tab.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Blame, FileHistory, BlameStub } from '#src/modules/blame/blame.types.ts'

declare module 'orca' {
  interface PluginRequests {
    /** Who last changed each line of a file; rev null is the working tree. */
    'git.blame': { input: RepoInput & { path: string; rev: string | null }; output: Blame }
    /** Commits that changed a file, newest first, following renames. */
    'git.fileHistory': {
      input: RepoInput & { path: string; rev: string | null; skip?: number; limit?: number }
      output: FileHistory
    }
    /** Opens a file's blame or history in its own editor tab. */
    'blame.open': { input: BlameStub; output: { opened: boolean } }
  }
}

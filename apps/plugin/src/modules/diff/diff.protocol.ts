// Requests for diffs and images, and the diff tab.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { DiffQuery, ImageSource, DiffResult, DiffStub } from '#src/modules/diff/diff.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.diff': { input: RepoInput & DiffQuery; output: DiffResult }
    /** Opens a file's diff in its own editor tab; tag names the version in the tab title. */
    'diff.open': { input: DiffStub & { tag: string }; output: { opened: boolean } }
    /** One version of an image as a data URL; url null when missing or too large. */
    'git.image': {
      input: RepoInput & { path: string; source: ImageSource }
      output: { url: string | null; size: number }
    }
  }
}

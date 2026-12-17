// Requests for diffs and images, and the diff tab.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { DiffQuery, ImageSource, DiffResult, DiffStub } from '#src/modules/diff/diff.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.diff': { input: RepoInput & DiffQuery; output: DiffResult }
    /**
     * Opens a diff in the repository's shared diff tab, or with newTab in a tab of its own, where tag
     * names the version in the title.
     */
    'diff.open': {
      input: DiffStub & { tag: string; newTab?: boolean }
      output: { opened: boolean }
    }
    /** What the repository's shared diff tab should show now. */
    'diff.shared': { input: RepoInput; output: { stub: DiffStub | null } }
    /** One version of an image as a data URL; url null when missing or too large. */
    'git.image': {
      input: RepoInput & { path: string; source: ImageSource }
      output: { url: string | null; size: number }
    }
  }
  interface PluginPanelEvents {
    /** Another diff was opened in the repository's shared diff tab. */
    'diff.shared': { repo: string }
  }
}

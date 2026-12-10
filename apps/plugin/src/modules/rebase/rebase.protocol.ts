// Requests of the interactive rebase.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { RebasePlan } from '#src/modules/rebase/rebase.types.ts'

declare module 'orca' {
  interface PluginRequests {
    /** What an interactive rebase from `from` would replay: that commit and every later one. */
    'git.rebasePlan': { input: RepoInput & { from: string }; output: RebasePlan }
  }
}

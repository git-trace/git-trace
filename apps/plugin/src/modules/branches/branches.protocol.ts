// Requests for branches, remotes and tags.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { Branches, PushPlan } from '#src/modules/branches/branches.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.branches': { input: RepoInput; output: Branches }
    /** Asked before every push: where it will land (on `remote`, when the person picked one). */
    'git.pushPlan': { input: RepoInput & { branch: string; remote?: string }; output: PushPlan }
  }
}

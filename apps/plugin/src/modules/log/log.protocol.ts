// Requests for the commit log and commit details.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { LogQuery, LogPage, CommitDetails } from '#src/modules/log/log.types.ts'

declare module 'orca' {
  interface PluginRequests {
    'git.log': { input: RepoInput & LogQuery; output: LogPage }
    'git.authors': { input: RepoInput; output: string[] }
    'git.details': { input: RepoInput & { hash: string }; output: CommitDetails }
    /** Branches containing a commit; separate because `git branch --contains` is slow on big repositories. */
    'git.containedIn': { input: RepoInput & { hash: string }; output: string[] }
  }
}

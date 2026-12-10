// The request that fetches author pictures.
import type { RepoInput } from '#src/core/shared/git.types.ts'
import type { AvatarMap } from '#src/modules/avatars/avatars.types.ts'

declare module 'orca' {
  interface PluginRequests {
    /**
     * Pictures for author addresses, found through the repository's remote or Gravatar. The worker
     * downloads them (the panel may not load remote URLs); every address is answered, null for none.
     */
    'avatars.get': { input: RepoInput & { emails: string[] }; output: { avatars: AvatarMap } }
  }
}

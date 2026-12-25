// Asks the host before a commit starts, when the host has editors whose unsaved changes the commit
// would miss (VS Code; Orca has none, so there a commit starts right away).
import { toastError } from './overlay.ts'
import { state } from '../../shell/panel.store.ts'
import { refreshAll } from '../../modules/workspaces/ui/workspace.controller.ts'

/** What the host adds to `orca` when it wants to be asked. Resolves false when the person cancels. */
type CommitHost = {
  beforeCommit?: (commit: { repo: string; all: boolean }) => Promise<boolean>
}

let asking = false

/** Whether the commit may go ahead; `all`: it takes every tracked change, not only what is staged. */
export const mayCommit = async (repo: string | null, all: boolean): Promise<boolean> => {
  const host = orca as unknown as CommitHost
  // With another action at work the commit is refused anyway, so there is nothing to save files for.
  if (!host.beforeCommit || !repo || state.acting) return true
  if (asking) return false
  asking = true
  try {
    return await host.beforeCommit({ repo, all })
  } catch (err) {
    toastError('Nothing was committed', err)
    // Some files may have been saved: what they have on disk is no longer what is staged.
    void refreshAll()
    return false
  } finally {
    asking = false
  }
}

// Opens a file's blame or history in its own Orca editor tab, from the panel or a diff tab.
import type { BlameStub } from '#src/modules/blame/blame.types.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { request } from '../../../core/ui/request.service.ts'

/** rev null is the working tree. */
export const openBlameTab = async (
  repo: string | null,
  path: string,
  rev: string | null,
  mode: BlameStub['mode'],
): Promise<void> => {
  if (!repo) return
  try {
    await request('blame.open', { v: 1, repo, path, rev, mode })
  } catch (err) {
    toastError(mode === 'history' ? 'Could not open the file history' : 'Could not open blame', err)
  }
}

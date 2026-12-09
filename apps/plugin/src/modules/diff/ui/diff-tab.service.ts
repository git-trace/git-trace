// Opens a file's diff in its own Orca editor tab (the default of the diffOpen setting).
import type { DiffQuery } from '#src/modules/diff/diff.types.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { git } from '../../../shell/panel.store.ts'

/**
 * status: the file's status letter; where: the version shown in the tab header; tag: the short
 * version in the tab title ("a1b2c3d4", "staged", "changes").
 */
export const openDiffTab = async (
  query: DiffQuery,
  status: string,
  where: string,
  tag: string,
): Promise<void> => {
  try {
    await git('diff.open', { v: 1, query, status, where, tag })
  } catch (err) {
    toastError('Could not open the diff', err)
  }
}

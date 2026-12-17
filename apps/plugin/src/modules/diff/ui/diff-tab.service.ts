// Opens a diff in an Orca editor tab (the default of the diffOpen setting): the one tab all diffs
// share, or a tab of its own when the person asks for one.
import type { DiffQuery } from '#src/modules/diff/diff.types.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { git } from '../../../shell/panel.store.ts'

/** Ctrl/Cmd+click asks for a new tab, as on a link in a browser. */
export const wantsNewTab = (e: MouseEvent): boolean => e.ctrlKey || e.metaKey

/**
 * status: the file's status letter; where: the version shown in the tab header; tag: the short
 * version in the title of a tab of its own ("a1b2c3d4", "staged", "changes").
 */
export const openDiffTab = async (
  query: DiffQuery,
  status: string,
  where: string,
  tag: string,
  newTab = false,
): Promise<void> => {
  try {
    await git('diff.open', { v: 1, query, status, where, tag, newTab })
  } catch (err) {
    toastError('Could not open the diff', err)
  }
}

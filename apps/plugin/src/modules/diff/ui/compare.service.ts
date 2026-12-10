// Comparing two revisions (branches, tags or commits): every file that differs between them opens in
// one diff tab. "Select for Compare" remembers one revision until another is picked; it belongs to the
// repository it was picked in.
import type { MenuAction } from '../../../core/ui/overlay.ts'
import { state } from '../../../shell/panel.store.ts'
import { openDiffTab } from './diff-tab.service.ts'

/** A revision and how titles name it: a branch or tag name, or a short hash. */
export type CompareSide = { rev: string; label: string }

let picked: (CompareSide & { repo: string }) | null = null

const pickedHere = (): CompareSide | null => (picked && picked.repo === state.repo ? picked : null)

/** The diff that turns `from` into `to`, titled the way the worktree board titles its diffs. */
const compare = (from: CompareSide, to: CompareSide): Promise<void> => {
  const title = `${to.label} vs ${from.label}`
  return openDiffTab({ parent: from.rev, hash: to.rev }, 'M', title, title)
}

/** The checked-out branch, or the detached commit. */
const headSide = (): CompareSide => ({ rev: 'HEAD', label: state.branches?.head.branch ?? 'HEAD' })

/**
 * The compare items of a revision's menu. `isHead` greys out comparing a revision with itself.
 */
export const compareItems = (side: CompareSide, isHead: boolean): MenuAction[] => {
  const chosen = pickedHere()
  return [
    {
      label: 'Compare with Current Branch',
      run: () => compare(headSide(), side),
      disabled: isHead,
    },
    {
      label: 'Select for Compare',
      run: () => {
        picked = { ...side, repo: state.repo ?? '' }
      },
    },
    {
      label: chosen ? `Compare with '${chosen.label}'` : 'Compare with Selected',
      run: () => chosen && compare(chosen, side),
      disabled: !chosen || chosen.rev === side.rev,
      why: chosen
        ? 'That is the selected revision'
        : 'Pick another one with Select for Compare first',
    },
  ]
}

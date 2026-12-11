// The branch picker: the branch chip and the "Checkout to…" command open it to check out a branch,
// a remote branch or a tag, or to start a new branch, as VS Code's checkout picker does.
import { toastError } from '../../../core/ui/overlay.ts'
import { openQuickPick } from '../../../core/ui/quick-pick.ts'
import { state } from '../../../shell/panel.store.ts'
import { checkout, newBranch } from './branch-ops.service.ts'
import {
  type BranchPick,
  type PickMode,
  type RefPick,
  branchPickItems,
} from './branch-picker.utils.ts'
import { loadBranches } from './branch-tree.view.ts'

const CHECKOUT_PLACEHOLDER = 'Select a branch or tag to check out'
const CREATE_FROM_PLACEHOLDER = 'Select a ref to create the new branch from'
const DETACH_PLACEHOLDER = 'Select a ref to check out detached'

/** The branches, read first when the panel has none yet (a command opened it before they loaded). */
export const readBranches = async (): Promise<boolean> => {
  if (state.branches) return true
  if (!state.repo) return false
  try {
    await loadBranches()
  } catch (err) {
    toastError('Could not read branches', err)
  }
  return state.branches !== null
}

const openPicker = async (
  anchor: HTMLElement | null,
  mode: PickMode,
  placeholder: string,
  onPick: (pick: BranchPick, query: string) => unknown,
): Promise<void> => {
  if (!(await readBranches())) return
  openQuickPick<BranchPick>({
    anchor,
    placeholder,
    // Read on every keystroke, so a refresh while the picker is open shows up.
    items: (query) => (state.branches ? branchPickItems(state.branches, query, mode) : []),
    onPick,
  })
}

/** Picks a ref, then hands it to `use`: the second step of "new branch from" and "detached". */
const pickRef = (
  anchor: HTMLElement | null,
  placeholder: string,
  use: (ref: RefPick) => unknown,
): Promise<void> =>
  openPicker(anchor, 'ref', placeholder, (pick) => ('ref' in pick ? use(pick) : undefined))

const runPick = (pick: BranchPick, anchor: HTMLElement | null): unknown => {
  switch (pick.kind) {
    case 'local':
      return checkout(pick.ref)
    case 'remote':
      return checkout(pick.ref, { remote: true })
    case 'tag':
      return checkout(pick.ref, { detach: true })
    case 'create':
      return newBranch('HEAD', pick.name)
    case 'createFrom':
      return pickRef(anchor, CREATE_FROM_PLACEHOLDER, (ref) =>
        newBranch(ref.ref, ref.kind === 'remote' ? ref.branch : ''),
      )
    case 'detached':
      return pickRef(anchor, DETACH_PLACEHOLDER, (ref) => checkout(ref.ref, { detach: true }))
  }
}

/** Opens the picker under `anchor` (the chip), or at the top of the panel when there is none. */
export const openBranchPicker = (anchor: HTMLElement | null): Promise<void> =>
  openPicker(anchor, 'checkout', CHECKOUT_PLACEHOLDER, (pick) => runPick(pick, anchor))

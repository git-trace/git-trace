// The branch picker: the branch chip and the "Checkout to…" command open it to check out a branch,
// a remote branch or a tag, or to start a new branch, as VS Code's checkout picker does.
import type { Branches } from '#src/modules/branches/branches.types.ts'
import { toastError } from '../../../core/ui/overlay.ts'
import { type QuickPickItem, openQuickPick } from '../../../core/ui/quick-pick.ts'
import { state } from '../../../shell/panel.store.ts'
import { checkout, newBranch } from './branch-ops.service.ts'
import {
  type BranchPick,
  type PickMode,
  type RefPick,
  actionItems,
  fullRef,
  refItems,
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

/** The ref rows of the last read branches, so typing only rebuilds the actions above them. */
let built: { data: Branches; mode: PickMode; rows: QuickPickItem<BranchPick>[] } | null = null

const rowsFor = (query: string, mode: PickMode): QuickPickItem<BranchPick>[] => {
  const data = state.branches
  if (!data) return []
  if (built?.data !== data || built.mode !== mode)
    built = { data, mode, rows: refItems(data, mode) }
  const actions = mode === 'checkout' ? actionItems(data, query) : []
  return [...actions, ...built.rows]
}

const openPicker = async (
  anchor: HTMLElement | null,
  mode: PickMode,
  placeholder: string,
  onPick: (pick: BranchPick, query: string) => unknown,
): Promise<void> => {
  if (!(await readBranches())) return
  built = null // ages in the rows ("5 min ago") are worked out again for each opening
  openQuickPick<BranchPick>({
    anchor,
    placeholder,
    // Asked on every keystroke, so a refresh while the picker is open shows up.
    items: (query) => rowsFor(query, mode),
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
      return checkout(fullRef(pick), { detach: true })
    case 'create':
      return newBranch('HEAD', pick.name)
    case 'createFrom':
      return pickRef(anchor, CREATE_FROM_PLACEHOLDER, (ref) =>
        newBranch(fullRef(ref), ref.kind === 'remote' ? ref.branch : ''),
      )
    case 'detached':
      return pickRef(anchor, DETACH_PLACEHOLDER, (ref) => checkout(fullRef(ref), { detach: true }))
  }
}

/** Opens the picker under `anchor` (the chip), or at the top of the panel when there is none. */
export const openBranchPicker = (anchor: HTMLElement | null): Promise<void> =>
  openPicker(anchor, 'checkout', CHECKOUT_PLACEHOLDER, (pick) => runPick(pick, anchor))

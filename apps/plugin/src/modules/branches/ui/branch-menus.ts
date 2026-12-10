// Context menus of the branch tree: one builder per kind of row.
import type { LocalBranch, RemoteBranch, Tag } from '#src/modules/branches/branches.types.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { type MenuAction, type MenuItem, copyText } from '../../../core/ui/overlay.ts'
import { compareItems } from '../../diff/ui/compare.service.ts'
import { setRefFilter } from '../../log/ui/log.view.ts'
import {
  checkout,
  deleteBranch,
  deleteTag,
  mergeRef,
  newBranch,
  pull,
  push,
  rebaseOnto,
  renameBranch,
} from './branch-ops.service.ts'
import { isFavorite, toggleFavorite } from './branch-favorites.service.ts'

const SEPARATOR = '-' as const
const PULL_LABEL = 'Update (Pull)'
const NOT_IN_HEAD_LABEL = 'Show Commits Not in Current Branch'

/** What menu builders need from the tree: the checked-out branch and a way to repaint. */
export type MenuContext = { head: string; repaint: () => void }

const commitsNotInHead = (ref: string, disabled = false): MenuAction => ({
  run: () => setRefFilter(`HEAD..${ref}`),
  label: NOT_IN_HEAD_LABEL,
  disabled,
})

const newBranchFrom = (ref: string, suggestion?: string): MenuAction => ({
  label: `New Branch from '${ref}'…`,
  run: () => newBranch(ref, suggestion),
})

const mergeInto = (ref: string, ctx: MenuContext, disabled = false): MenuAction => ({
  label: `Merge '${ref}' into '${ctx.head}'`,
  run: () => mergeRef(ref),
  disabled,
})

const rebaseHeadOnto = (ref: string, ctx: MenuContext, disabled = false): MenuAction => ({
  label: `Rebase '${ctx.head}' onto '${ref}'`,
  run: () => rebaseOnto(ref),
  disabled,
})

const favoriteToggle = (name: string, ctx: MenuContext): MenuAction => ({
  label: isFavorite(name) ? 'Remove from Favorites' : 'Add to Favorites',
  run: () => toggleFavorite(name).then(ctx.repaint),
})

const copyName = (label: string, name: string): MenuAction => ({
  label,
  run: () => copyText(name),
})

/** Bring a local branch up to date: pull when it is checked out, fast-forward otherwise. */
const updateItem = (branch: LocalBranch): MenuAction =>
  branch.current
    ? {
        label: PULL_LABEL,
        run: () => pull(),
        disabled: !branch.upstream,
        why: 'No upstream branch: Push sets one',
      }
    : {
        label: 'Update (Fast-Forward)',
        run: () =>
          tryAct('updateBranch', { branch: branch.name }, { success: `Updated ${branch.name}` }),
        disabled: !branch.upstream,
        why: 'No upstream branch to update from',
      }

export const localBranchMenu = (branch: LocalBranch, ctx: MenuContext): MenuItem[] => {
  const here = branch.current
  return [
    { head: branch.name },
    { label: 'Checkout', run: () => checkout(branch.name), disabled: here },
    newBranchFrom(branch.name),
    commitsNotInHead(branch.name, here),
    SEPARATOR,
    ...compareItems({ rev: branch.name, label: branch.name }, here),
    SEPARATOR,
    mergeInto(branch.name, ctx, here),
    rebaseHeadOnto(branch.name, ctx, here),
    SEPARATOR,
    updateItem(branch),
    { label: 'Push…', run: () => push(branch.name) },
    SEPARATOR,
    favoriteToggle(branch.name, ctx),
    { label: 'Rename…', run: () => renameBranch(branch.name) },
    copyName('Copy Branch Name', branch.name),
    { label: 'Delete', danger: true, run: () => deleteBranch(branch.name), disabled: here },
  ]
}

export const remoteBranchMenu = (branch: RemoteBranch, ctx: MenuContext): MenuItem[] => [
  { head: branch.name },
  { label: 'Checkout', run: () => checkout(branch.name, { remote: true }) },
  newBranchFrom(branch.name, branch.branch),
  commitsNotInHead(branch.name),
  SEPARATOR,
  ...compareItems({ rev: branch.name, label: branch.name }, false),
  SEPARATOR,
  mergeInto(branch.name, ctx),
  rebaseHeadOnto(branch.name, ctx),
  SEPARATOR,
  favoriteToggle(branch.branch, ctx),
  copyName('Copy Branch Name', branch.name),
  { label: 'Delete Remote Branch', danger: true, run: () => deleteBranch(branch.name, true) },
]

export const tagMenu = (tag: Tag, ctx: MenuContext): MenuItem[] => [
  { head: `tag ${tag.name}` },
  { label: 'Checkout Tag (Detached)', run: () => checkout(tag.name, { detach: true }) },
  newBranchFrom(tag.name),
  mergeInto(tag.name, ctx),
  SEPARATOR,
  ...compareItems({ rev: `refs/tags/${tag.name}`, label: tag.name }, false),
  SEPARATOR,
  copyName('Copy Tag Name', tag.name),
  { label: 'Delete Tag', danger: true, run: () => deleteTag(tag.name) },
]

/** The "HEAD" row stands for the checked-out branch as a whole. */
export const headMenu = (): MenuItem[] => [
  { run: () => newBranch('HEAD'), label: 'New Branch…' },
  { run: () => pull(), label: PULL_LABEL },
  { run: () => push(), label: 'Push…' },
]

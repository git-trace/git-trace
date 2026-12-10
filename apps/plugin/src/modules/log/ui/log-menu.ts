// The context menu of a commit row in the log.
import type { Commit } from '#src/core/shared/git.types.ts'
import {
  checkout,
  cherryPick,
  newBranch,
  newTag,
  resetTo,
  revertCommit,
} from '../../branches/ui/branch-ops.service.ts'
import { shortRev } from '../../../core/ui/format.utils.ts'
import { compareItems } from '../../diff/ui/compare.service.ts'
import { openRebase } from '../../rebase/ui/rebase.dialog.ts'
import { copyText, showMenu } from '../../../core/ui/overlay.ts'
import { state } from '../../../shell/panel.store.ts'
import { copyMessage } from './details.view.ts'

type MenuEntry = Parameters<typeof showMenu>[1][number]

const action = (label: string, run: () => unknown): MenuEntry => ({ label, run })

const copyEntries = (commit: Commit): MenuEntry[] => [
  action('Copy Revision Number', () => copyText(commit.hash)),
  action('Copy Commit Message', () => copyMessage(commit)),
]

const switchEntries = (commit: Commit): MenuEntry[] => {
  // Local branches pointing here, other than the checked-out one, can be switched to directly.
  const here = commit.refs.filter((ref) => ref.type === 'local' && !ref.current)
  return [
    ...here.map((ref) => action(`Checkout '${ref.name}'`, () => checkout(ref.name))),
    action('Checkout Revision (Detached)', () => checkout(commit.hash, { detach: true })),
    action('New Branch…', () => newBranch(commit.hash)),
    action('New Tag…', () => newTag(commit.hash)),
  ]
}

const rewriteEntries = (commit: Commit): MenuEntry[] => [
  action('Cherry-Pick', () => cherryPick(commit)),
  action('Revert Commit', () => revertCommit(commit)),
  {
    label: 'Interactively Rebase from Here…',
    run: () => openRebase(commit),
    disabled: !state.branches?.head.sha || Boolean(state.status?.inProgress),
    why: 'Finish or abort the operation in progress first',
  },
  {
    label: 'Reset Current Branch to Here…',
    run: () => resetTo(commit),
    danger: true,
    disabled: !state.branches?.head.sha,
  },
]

export const showCommitMenu = (e: MouseEvent, commit: Commit): void => {
  const title: MenuEntry = { head: `${shortRev(commit.hash)} ${commit.subject}` }
  const compare = compareItems(
    { rev: commit.hash, label: shortRev(commit.hash) },
    commit.hash === state.branches?.head.sha,
  )
  const groups = [copyEntries(commit), switchEntries(commit), compare, rewriteEntries(commit)]
  // A separator goes between the groups, never at either end.
  const entries = groups.flatMap((group, at) => (at === 0 ? group : ['-' as const, ...group]))
  showMenu(e, [title, ...entries])
}

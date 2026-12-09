// Branch, tag and history operations started from menus and the toolbar, each with its confirmation.
import type { Commit } from '#src/core/shared/git.types.ts'
import type { ResetMode } from '#src/modules/log/log.types.ts'
import { plural, shortRev } from '../../../core/ui/format.utils.ts'
import { act, tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, toast, toastError } from '../../../core/ui/overlay.ts'
import { splitRemote, state } from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'

const currentName = (): string => state.branches?.head.branch ?? 'HEAD'

export const checkout = async (
  ref: string,
  opts: { remote?: boolean; detach?: boolean } = {},
): Promise<void> => {
  const label = opts.remote ? splitRemote(ref).branch : shortRev(ref)
  try {
    await act('checkout', { ref, ...opts }, { success: `Checked out ${label}` })
  } catch (err) {
    const msg = errorText(err)
    if (!/would be overwritten|commit your changes or stash/i.test(msg))
      return toastError('Checkout failed', err)
    const ok = await ask({
      title: 'Local changes would be overwritten',
      message: `${msg}\n\nStash your changes, check out ${label}, and keep the stash to restore later?`,
      ok: 'Stash and Checkout',
    })
    if (!ok) return
    if (
      await tryAct(
        'stash',
        { message: `Git Trace: before checkout ${label}` },
        { quiet: true, refresh: false },
      )
    ) {
      await tryAct(
        'checkout',
        { ref, ...opts },
        { success: `Checked out ${label}. Your changes are in the stash.` },
      )
    }
  }
}

export const newBranch = async (start = 'HEAD', suggested = ''): Promise<void> => {
  const r = await ask({
    title: `New branch from ${start === 'HEAD' ? currentName() : shortRev(start)}`,
    input: { value: suggested, placeholder: 'feature/my-branch' },
    checkbox: { label: 'Checkout branch', checked: true },
    ok: 'Create',
  })
  if (r)
    await tryAct(
      'createBranch',
      { name: r.value, start, checkout: r.checked },
      { success: `Created ${r.value}` },
    )
}

export const newTag = async (hash: string): Promise<void> => {
  const r = await ask({
    title: `New tag on ${shortRev(hash)}`,
    input: { placeholder: 'v1.2.3' },
    ok: 'Create',
  })
  if (r) await tryAct('createTag', { name: r.value, hash }, { success: `Tagged ${r.value}` })
}

export const renameBranch = async (from: string): Promise<void> => {
  const r = await ask({ title: `Rename ${from}`, input: { value: from }, ok: 'Rename' })
  if (r && r.value !== from)
    await tryAct('renameBranch', { from, to: r.value }, { success: `Renamed to ${r.value}` })
}

export const deleteBranch = async (name: string, remote = false): Promise<void> => {
  const ok = await ask({
    title: remote ? `Delete remote branch ${name}?` : `Delete branch ${name}?`,
    message: remote ? 'The branch is deleted on the remote server for everyone.' : undefined,
    ok: 'Delete',
    danger: true,
  })
  if (!ok) return
  try {
    await act('deleteBranch', { name, remote }, { success: `Deleted ${name}` })
  } catch (err) {
    if (remote || !/not fully merged/i.test(errorText(err))) return toastError('Delete failed', err)
    const force = await ask({
      title: `${name} is not fully merged`,
      message: 'Its commits are not in the current branch or its upstream. Delete it anyway?',
      ok: 'Force Delete',
      danger: true,
    })
    if (force) await tryAct('deleteBranch', { name, force: true }, { success: `Deleted ${name}` })
  }
}

export const deleteTag = async (name: string): Promise<void> => {
  const ok = await ask({
    title: `Delete tag ${name}?`,
    message: 'Only the local tag is deleted.',
    ok: 'Delete',
    danger: true,
  })
  if (ok) await tryAct('deleteTag', { name }, { success: `Deleted tag ${name}` })
}

export const mergeRef = async (ref: string): Promise<void> => {
  const ok = await ask({ title: `Merge ${ref} into ${currentName()}?`, ok: 'Merge' })
  if (ok) await tryAct('merge', { ref }, { success: `Merged ${ref} into ${currentName()}` })
}

export const rebaseOnto = async (ref: string): Promise<void> => {
  const ok = await ask({
    title: `Rebase ${currentName()} onto ${ref}?`,
    message: 'Commits of the current branch are replayed on top of the target.',
    ok: 'Rebase',
  })
  if (ok) await tryAct('rebase', { ref }, { success: `Rebased ${currentName()} onto ${ref}` })
}

export const cherryPick = (c: Commit): Promise<boolean> =>
  tryAct('cherryPick', { hash: c.hash }, { success: `Cherry-picked ${shortRev(c.hash)}` })

export const revertCommit = async (c: Commit): Promise<void> => {
  const ok = await ask({
    title: `Revert ${shortRev(c.hash)}?`,
    message: `A new commit undoing "${c.subject}" is created.`,
    ok: 'Revert',
  })
  if (ok) await tryAct('revert', { hash: c.hash }, { success: `Reverted ${shortRev(c.hash)}` })
}

export const resetTo = async (c: Commit): Promise<void> => {
  const r = await ask({
    title: `Reset ${currentName()} to ${shortRev(c.hash)}`,
    message: c.subject,
    choices: [
      { value: 'soft', label: 'Soft', hint: 'Keep changes staged' },
      { value: 'mixed', label: 'Mixed', hint: 'Keep changes in the working tree, unstaged' },
      { value: 'keep', label: 'Keep', hint: 'Keep local changes; refuse if they would be lost' },
      { value: 'hard', label: 'Hard', hint: 'Discard all local changes' },
    ],
    choice: 'mixed',
    ok: 'Reset',
    danger: true,
  })
  if (!r) return
  const mode = r.choice as ResetMode
  if (mode === 'hard') {
    const sure = await ask({
      title: 'Discard all local changes?',
      message: 'A hard reset cannot be undone for uncommitted work.',
      ok: 'Hard Reset',
      danger: true,
    })
    if (!sure) return
  }
  await tryAct(
    'reset',
    { hash: c.hash, mode },
    { success: `Reset ${currentName()} to ${shortRev(c.hash)} (${mode})` },
  )
}

export const fetchAll = (): Promise<boolean> =>
  tryAct('fetch', {}, { success: 'Fetched all remotes' })

export const pull = (): Promise<boolean> => tryAct('pull', {}, { success: 'Project updated' })

export const push = async (branch?: string): Promise<void> => {
  const b = state.branches
  const name = branch ?? b?.head.branch
  if (!name) return toast('HEAD is detached', 'Check out a branch to push.', { kind: 'error' })
  const local = b?.locals.find((l) => l.name === name)
  const remote = b?.remotesList.includes('origin') ? 'origin' : (b?.remotesList[0] ?? 'origin')
  const target = local?.upstream ?? `${remote}/${name} (new)`
  const behind = local?.behind
    ? `\nThe remote has ${plural(local.behind, 'commit')} you have not pulled.`
    : ''
  const r = await ask({
    title: `Push ${name}`,
    message: local?.upstream
      ? `${plural(local.ahead, 'commit')} to ${target}${behind}`
      : `To ${target}; the upstream branch is set.`,
    checkbox: { label: 'Force push (with lease)', checked: false },
    ok: 'Push',
  })
  if (r) await tryAct('push', { branch: name, force: r.checked }, { success: `Pushed ${name}` })
}

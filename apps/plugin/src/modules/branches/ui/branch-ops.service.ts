// Operations started from menus, the toolbar and the log: branches, tags, syncing and commit-level
// history edits. Anything that can lose work asks for confirmation first.
import type { Commit } from '#src/core/shared/git.types.ts'
import type { PushTarget } from '#src/modules/branches/branches.types.ts'
import type { ResetMode } from '#src/modules/log/log.types.ts'
import { plural, shortRev } from '../../../core/ui/format.utils.ts'
import { act, tryAct } from '../../../core/ui/git-actions.service.ts'
import { type AskOptions, ask, toast, toastError } from '../../../core/ui/overlay.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { git, splitRemote, state } from '../../../shell/panel.store.ts'
import { type TargetQuestion, targetQuestion, tracksOtherName } from './push-dialog.utils.ts'

/** The branch that is checked out, or "HEAD" when detached or not loaded yet. */
const headLabel = (): string => state.branches?.head.branch || 'HEAD'

// Dialog wording, kept in one place.
const FORCE_PUSH_LABEL = 'Force push (with lease)'
const DETACHED_TITLE = 'HEAD is detached'
const DETACHED_HINT = 'Check out a branch to push.'
const STASH_PROMPT_TITLE = 'Local changes would be overwritten'
const NEW_BRANCH_PLACEHOLDER = 'feature/my-branch'
const CHECKOUT_BOX_LABEL = 'Checkout branch'
const UNMERGED_NOTE = 'Its commits are not in the current branch or its upstream. Delete it anyway?'
const REBASE_NOTE = 'Commits of the current branch are replayed on top of the target.'
const LOCAL_TAG_NOTE = 'Only the local tag is deleted.'
const HARD_RESET_TITLE = 'Discard all local changes?'
const HARD_RESET_NOTE = 'A hard reset cannot be undone for uncommitted work.'

const confirmed = async (dialog: AskOptions): Promise<boolean> => (await ask(dialog)) !== null

// Syncing ----------------------------------------------------------------------------------------

export const fetchAll = (): Promise<boolean> =>
  tryAct('fetch', {}, { success: 'Fetched all remotes' })

/** A one-off rebase, or a branch of a remote to pull instead of the upstream (remote and branch). */
export type PullOptions = { rebase?: boolean; remote?: string; branch?: string }

export const pull = (opts: PullOptions = {}): Promise<boolean> => {
  const from = opts.remote && opts.branch ? `${opts.remote}/${opts.branch}` : ''
  return tryAct('pull', opts, { success: from ? `Pulled ${from}` : 'Project updated' })
}

/** Where a push to a remote the person picked lands, and whether it sets the upstream. */
const pushToSummary = (name: string, remote: string): string => {
  const data = state.branches
  const exists = data?.remotes.some((r) => r.remote === remote && r.branch === name)
  const target = `To ${remote}/${name}${exists ? '' : ' (new)'}`
  const tracked = data?.locals.find((l) => l.name === name)?.upstream
  return tracked ? target : `${target}; the upstream branch is set.`
}

/** Describes what a push will do, for the confirmation dialog. */
const pushSummary = (name: string, remote?: string): string => {
  if (remote) return pushToSummary(name, remote)
  const data = state.branches
  const local = data?.locals.find((l) => l.name === name)
  if (!local?.upstream) {
    const remotes = data?.remotesList ?? []
    const remote = remotes.includes('origin') ? 'origin' : (remotes[0] ?? 'origin')
    return `To ${remote}/${name} (new); the upstream branch is set.`
  }
  const unpulled = local.behind
    ? `\nThe remote has ${plural(local.behind, 'commit')} you have not pulled.`
    : ''
  return `${plural(local.ahead, 'commit')} to ${local.upstream}${unpulled}`
}

/** The choice to offer when the branch tracks one of another name; null when there is none. */
const askedTargets = async (name: string, remote?: string): Promise<TargetQuestion | null> => {
  const data = state.branches
  const local = data?.locals.find((l) => l.name === name)
  if (remote || !local || !tracksOtherName(local, data?.remotesList ?? [])) return null
  const targets = await git('git.pushTargets', { branch: name })
  return targets && targetQuestion(local, targets)
}

/** Pushes `branch` (default: the checked-out one) to its upstream, or to `remote` when given. */
export const push = async (branch?: string, remote?: string): Promise<void> => {
  const name = branch ?? state.branches?.head.branch
  if (!name) {
    toast(DETACHED_TITLE, DETACHED_HINT, { kind: 'error' })
    return
  }
  const { repo } = state
  let question: TargetQuestion | null
  try {
    question = await askedTargets(name, remote)
  } catch (err) {
    return toastError('Push failed', err)
  }
  if (repo !== state.repo) return
  const answer = await ask({
    ok: 'Push',
    title: remote ? `Push ${name} to ${remote}` : 'Push ' + name,
    ...(question ?? { message: pushSummary(name, remote) }),
    checkbox: { label: FORCE_PUSH_LABEL, checked: false },
  })
  if (!answer) return
  const to = question ? { to: answer.choice as PushTarget } : {}
  const args = { branch: name, force: answer.checked, ...(remote ? { remote } : {}), ...to }
  const success = remote ? `Pushed ${name} to ${remote}` : `Pushed ${name}`
  await tryAct('push', args, { success })
}

// Checkout ---------------------------------------------------------------------------------------

/** What git prints when uncommitted work stands in the way of a checkout. */
const BLOCKED_BY_LOCAL_CHANGES = /would be overwritten|commit your changes or stash/i

export const checkout = async (
  ref: string,
  opts: { remote?: boolean; detach?: boolean } = {},
): Promise<void> => {
  const label = opts.remote ? splitRemote(ref).branch : shortRev(ref)
  const args = { ref, ...opts }
  const { repo } = state
  try {
    await act('checkout', args, { success: `Checked out ${label}` })
    return
  } catch (err) {
    const reason = errorText(err)
    // Asking now would offer to stash the changes of the repository the panel has moved on to.
    if (!BLOCKED_BY_LOCAL_CHANGES.test(reason) || repo !== state.repo) {
      toastError('Checkout failed', err)
      return
    }
    const agreed = await confirmed({
      title: STASH_PROMPT_TITLE,
      message: `${reason}\n\nStash your changes, check out ${label}, and keep the stash to restore later?`,
      ok: 'Stash and Checkout',
    })
    if (!agreed) return
    const stashed = await tryAct(
      'stash',
      { message: `Git Trace: before checkout ${label}` },
      { quiet: true, refresh: false },
    )
    if (!stashed) return
    await tryAct('checkout', args, {
      repo,
      success: `Checked out ${label}. Your changes are in the stash.`,
    })
  }
}

// Branches ---------------------------------------------------------------------------------------

export const newBranch = async (start = 'HEAD', suggested = ''): Promise<void> => {
  const from = start === 'HEAD' ? headLabel() : shortRev(start)
  const answer = await ask({
    title: `New branch from ${from}`,
    input: { value: suggested, placeholder: NEW_BRANCH_PLACEHOLDER },
    checkbox: { label: CHECKOUT_BOX_LABEL, checked: true },
    ok: 'Create',
  })
  if (!answer) return
  const name = answer.value
  await tryAct(
    'createBranch',
    { name, start, checkout: answer.checked },
    { success: `Created ${name}` },
  )
}

export const renameBranch = async (from: string): Promise<void> => {
  const answer = await ask({
    title: `Rename ${from}`,
    ok: 'Rename',
    input: { value: from },
  })
  if (!answer || answer.value === from) return
  await tryAct(
    'renameBranch',
    { from, to: answer.value },
    { success: `Renamed to ${answer.value}` },
  )
}

export const deleteBranch = async (name: string, remote = false): Promise<void> => {
  const agreed = await confirmed(
    remote
      ? {
          title: `Delete remote branch ${name}?`,
          message: 'The branch is deleted on the remote server for everyone.',
          ok: 'Delete',
          danger: true,
        }
      : { title: `Delete branch ${name}?`, ok: 'Delete', danger: true },
  )
  if (!agreed) return

  const success = `Deleted ${name}`
  const { repo } = state
  try {
    await act('deleteBranch', { name, remote }, { success })
  } catch (err) {
    // Only a local delete can be retried as a forced one.
    if (remote || repo !== state.repo || !/not fully merged/i.test(errorText(err))) {
      toastError('Delete failed', err)
      return
    }
    const forced = await confirmed({
      title: name + ' is not fully merged',
      message: UNMERGED_NOTE,
      ok: 'Force Delete',
      danger: true,
    })
    if (forced) await tryAct('deleteBranch', { name, force: true }, { success })
  }
}

export const mergeRef = async (ref: string): Promise<void> => {
  const into = headLabel()
  if (!(await confirmed({ title: `Merge ${ref} into ${into}?`, ok: 'Merge' }))) return
  await tryAct('merge', { ref }, { success: `Merged ${ref} into ${into}` })
}

export const rebaseOnto = async (ref: string): Promise<void> => {
  const base = headLabel()
  const agreed = await confirmed({
    title: `Rebase ${base} onto ${ref}?`,
    message: REBASE_NOTE,
    ok: 'Rebase',
  })
  if (agreed) await tryAct('rebase', { ref }, { success: `Rebased ${base} onto ${ref}` })
}

// Tags -------------------------------------------------------------------------------------------

export const newTag = async (hash: string): Promise<void> => {
  const answer = await ask({
    title: `New tag on ${shortRev(hash)}`,
    input: { placeholder: 'v1.2.3' },
    ok: 'Create',
  })
  if (!answer) return
  await tryAct('createTag', { name: answer.value, hash }, { success: `Tagged ${answer.value}` })
}

export const deleteTag = async (name: string): Promise<void> => {
  const agreed = await confirmed({
    title: `Delete tag ${name}?`,
    message: LOCAL_TAG_NOTE,
    ok: 'Delete',
    danger: true,
  })
  if (!agreed) return
  const success = `Deleted tag ${name}`
  await tryAct('deleteTag', { name }, { success })
}

// Commits ----------------------------------------------------------------------------------------

export const cherryPick = (commit: Commit): Promise<boolean> =>
  tryAct('cherryPick', { hash: commit.hash }, { success: `Cherry-picked ${shortRev(commit.hash)}` })

export const revertCommit = async (commit: Commit): Promise<void> => {
  const short = shortRev(commit.hash)
  const agreed = await confirmed({
    title: `Revert ${short}?`,
    message: `A new commit undoing "${commit.subject}" is created.`,
    ok: 'Revert',
  })
  if (agreed) await tryAct('revert', { hash: commit.hash }, { success: `Reverted ${short}` })
}

const RESET_CHOICES = (
  [
    ['soft', 'Soft', 'Keep changes staged'],
    ['mixed', 'Mixed', 'Keep changes in the working tree, unstaged'],
    ['keep', 'Keep', 'Keep local changes; refuse if they would be lost'],
    ['hard', 'Hard', 'Discard all local changes'],
  ] as const
).map(([value, label, hint]) => ({ value, label, hint }))

export const resetTo = async (commit: Commit): Promise<void> => {
  const short = shortRev(commit.hash)
  const branch = headLabel()
  const picked = await ask({
    title: `Reset ${branch} to ${short}`,
    message: commit.subject,
    choices: RESET_CHOICES,
    choice: 'mixed',
    ok: 'Reset',
    danger: true,
  })
  if (!picked) return
  const mode = picked.choice as ResetMode
  if (mode === 'hard') {
    const sure = await confirmed({
      title: HARD_RESET_TITLE,
      message: HARD_RESET_NOTE,
      ok: 'Hard Reset',
      danger: true,
    })
    if (!sure) return
  }
  await tryAct(
    'reset',
    { hash: commit.hash, mode },
    { success: `Reset ${branch} to ${short} (${mode})` },
  )
}

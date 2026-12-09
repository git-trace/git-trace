// Stash writes started from the panel: each asks for what it needs, then runs the action.
import type { Stash } from '#src/modules/stash/stash.types.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, copyText, showMenu } from '../../../core/ui/overlay.ts'
import { STASH_TEXT as T } from './stash.constants.ts'

export const stashPush = async (): Promise<void> => {
  const answer = await ask({
    title: T.pushHeading,
    message: T.pushBody,
    input: { placeholder: T.pushHint, optional: true },
    ok: T.pushConfirm,
  })
  if (!answer) return
  await tryAct('stash', answer.value ? { message: answer.value } : {}, { success: T.pushDone })
}

export const stashDrop = async ({ ref, message }: Stash): Promise<void> => {
  const confirmed = await ask({
    title: T.dropHeading(ref),
    message: T.dropBody(message),
    ok: T.dropConfirm,
    danger: true,
  })
  if (!confirmed) return
  await tryAct('stashDrop', { ref }, { success: T.dropDone(ref) })
}

const stashBranch = async ({ ref }: Stash): Promise<void> => {
  const answer = await ask({
    title: T.branchHeading,
    message: T.branchBody(ref),
    input: { placeholder: T.branchHint },
    ok: T.branchConfirm,
  })
  if (!answer) return
  const name = answer.value
  await tryAct('stashBranch', { ref, name }, { success: T.branchDone(name, ref) })
}

export const stashApply = ({ ref }: Stash): Promise<boolean> =>
  tryAct('stashApply', { ref }, { success: T.applyDone(ref) })

const stashPop = ({ ref }: Stash): Promise<boolean> =>
  tryAct('stashPop', { ref }, { success: T.popDone(ref) })

export const stashMenu = (event: MouseEvent, stash: Stash): void => {
  showMenu(event, [
    { head: stash.ref },
    { label: 'Apply', run: () => stashApply(stash) },
    { label: 'Pop (apply and drop)', run: () => stashPop(stash) },
    { label: 'New Branch from Stash…', run: () => stashBranch(stash) },
    '-',
    { label: 'Copy Message', run: () => copyText(stash.message) },
    { label: 'Drop…', danger: true, run: () => stashDrop(stash) },
  ])
}

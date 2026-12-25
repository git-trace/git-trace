// Runs a git action through the worker: one at a time (a fetch goes on beside them), announced with a
// toast, followed by a refresh.
import type { GitAction, GitActionOp } from '#src/core/shared/action.types.ts'
import { CONFLICT_PRONE, opLabel } from '../shared/action-names.constants.ts'
import { lastLines, plural } from './format.utils.ts'
import { sendWrite } from './jobs.service.ts'
import { toast, toastError } from './overlay.ts'
import { errorText, request } from './request.service.ts'
import { state } from '../../shell/panel.store.ts'
import { refreshAll } from '../../modules/workspaces/ui/workspace.controller.ts'

type ActOptions = {
  success?: string
  quiet?: boolean
  /** False when a next step refreshes. A failure always does: that step will not come. */
  refresh?: boolean
  /** The repository to act on, for a step that follows something the panel may have moved on from. */
  repo?: string | null
  /** Git takes longer than a request may; the call goes on waiting for how it ends. */
  onLate?: () => void
}

/** The fields (without `op`) of the action variant that carries the operation O. */
type VariantArgs<A, O> = A extends { op: infer P } ? (O extends P ? Omit<A, 'op'> : never) : never
type ActionArgs<O extends GitActionOp> = VariantArgs<GitAction, O>

const BUSY_TITLE = 'Another Git action is running'
const BUSY_HINT = 'Wait for it to finish, then try again.'
const LATE_HINT = 'The line under the tabs says how it ends.'
const LATE_TOAST_MS = 10_000

/** The worker refuses a write while the repository has another one at work. */
const isBusy = (err: unknown): boolean => (err as { code?: unknown })?.code === 'conflict'

const setActing = (on: boolean): void => {
  state.acting = on
}

/**
 * Runs an action and reports it once git is done, however long that takes; rethrows what git said.
 * Resolves false if another action is busy, or if it failed in a repository no longer on show.
 */
export const act = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // Guards against a double click on Commit or Push running the action twice. A fetch changes nothing
  // the others work on; the worker refuses a second one.
  let holding = op !== 'fetch'
  if (holding && state.acting) {
    toast(BUSY_TITLE, BUSY_HINT, { timeout: 3000 })
    return false
  }
  if (holding) {
    setActing(true)
    state.lastOp = op
  }
  const letGo = (): void => {
    if (holding) setActing(false)
    holding = false
  }
  const repo = o.repo ?? state.repo
  let late = false
  let done = false
  const onLate = (stopHint: string): void => {
    late = true
    letGo()
    const detail = [LATE_HINT, stopHint].filter(Boolean).join('\n')
    toast(`${opLabel(op)} is still running`, detail, { kind: 'warn', timeout: LATE_TOAST_MS })
    o.onLate?.()
  }
  // The line under the tabs names the repository; a toast would seem to be about the one on show.
  const elsewhere = (): boolean => late && repo !== state.repo
  try {
    const output = await sendWrite({ op, ...args, repo } as never, onLate)
    done = true
    if (!o.quiet && !elsewhere()) toast(o.success ?? `${opLabel(op)} done`, lastLines(output))
    return true
  } catch (err) {
    if (isBusy(err)) toast(BUSY_TITLE, errorText(err), { kind: 'warn' })
    if (isBusy(err) || elsewhere()) return false
    throw err
  } finally {
    letGo()
    if (!done || late || o.refresh !== false) void refreshAll()
  }
}

/**
 * "3 conflicts" when a failed action left the repository with conflicts, else null. The status is
 * read afresh because git's own message for a pull is only the output of its fetch step.
 */
const conflictStop = async (op: GitActionOp, repo: string | null): Promise<string | null> => {
  if (!CONFLICT_PRONE.has(op) || !repo) return null
  const status = await request('git.status', { repo }).catch(() => null)
  const conflicted = (status?.files ?? []).filter((file) => file.kind === 'conflict')
  return conflicted.length > 0 ? plural(conflicted.length, 'conflict') : null
}

/** Like act, but a failure becomes a toast. Stopping on conflicts is a warning, other failures errors. */
export const tryAct = async <O extends GitActionOp>(
  op: O,
  args: ActionArgs<O>,
  o: ActOptions = {},
): Promise<boolean> => {
  // If conflicts existed before the call, git refused to start: that is an error, not a stop.
  const conflictedBefore = (state.conflictCount ?? 0) > 0
  const repo = o.repo ?? state.repo
  try {
    return await act(op, args, { ...o, repo })
  } catch (err) {
    const stoppedOn = conflictedBefore ? null : await conflictStop(op, repo)
    if (stoppedOn === null) {
      toastError(`${opLabel(op)} failed`, err)
    } else {
      toast(`${opLabel(op)} stopped on ${stoppedOn}`, 'Resolve them, then continue or commit.', {
        kind: 'warn',
        timeout: 8000,
      })
    }
    return false
  }
}

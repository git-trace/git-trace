// Registers the branches requests, the palette commands for fetch, pull and push, and the ones that open
// the panel's pickers (Checkout to…, Pull from…).
import type { OrcaWorkerApi } from 'orca/worker'
import type { GitActionOp } from '#src/core/shared/action.types.ts'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { lastLines, repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { conflictInfo } from '../../conflicts/worker/conflicts.ts'
import { pushTargets } from './branches.push.ts'
import { branches } from './branches.read.ts'

const NO_FOCUS = 'No Git workspace is focused'
const FETCHED = 'Fetched all remotes'

type SyncOp = Extract<GitActionOp, 'fetch' | 'pull' | 'push'>

const countConflicts = (repo: string): Promise<number> =>
  conflictInfo(repo).then(
    (info) => info.files.length,
    () => 0,
  )

/** The text shown when a palette command fails: conflicts take priority over the raw git error. */
const describeFailure = async (repo: string, op: SyncOp, err: unknown): Promise<string> => {
  const conflicts = await countConflicts(repo)
  if (conflicts > 0) {
    const noun = conflicts === 1 ? 'conflict' : 'conflicts'
    return `${op} stopped on ${conflicts} ${noun}: open the Git panel to resolve them`
  }
  return `${op} failed: ${(err as Error)?.message ?? err}`
}

/** Does the work of one palette command and returns the line shown to the user. */
const perform = async (ctx: WorkerContext, repo: string, op: SyncOp): Promise<string> => {
  if (op !== 'fetch') {
    const output = await ctx.act(repo, { op })
    return lastLines(output, 3) || `${op} done`
  }
  await ctx.tracker.fetchNow(false)
  return FETCHED
}

/** Builds a palette command that acts on the repository focused when the command starts. */
const paletteCommand = (ctx: WorkerContext, op: SyncOp) => async (): Promise<string> => {
  const repo = ctx.tracker.repo()
  if (!repo) return NO_FOCUS
  return perform(ctx, repo, op).catch((err) => describeFailure(repo, op, err))
}

export const registerBranches = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.branches',
    safe((input) => branches(repoOf(input))),
  )
  orca.panels.handle(
    'git.pushTargets',
    safe((input) => pushTargets(repoOf(input), input.branch)),
  )
  orca.commands.register('gittrace.fetch', paletteCommand(ctx, 'fetch'))
  orca.commands.register('gittrace.pull', paletteCommand(ctx, 'pull'))
  orca.commands.register('gittrace.push', paletteCommand(ctx, 'push'))
  orca.commands.register('gittrace.checkout', () => ctx.showFromCommand({ picker: 'checkout' }))
  orca.commands.register('gittrace.pullFrom', () => ctx.showFromCommand({ picker: 'pullFrom' }))
}

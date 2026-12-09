// Registers the branches request and the palette commands that fetch, pull and push.
import type { OrcaWorkerApi } from 'orca/worker'
import type { GitActionOp } from '#src/core/shared/action.types.ts'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { lastLines, repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { conflictInfo } from '../../conflicts/worker/conflicts.ts'
import { branches } from './branches.read.ts'

export const registerBranches = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.branches',
    safe((i) => branches(repoOf(i))),
  )

  /** fetch, pull and push from the palette, on the repository focused when the command started. */
  const runOnFocused =
    (op: Extract<GitActionOp, 'fetch' | 'pull' | 'push'>) => async (): Promise<string> => {
      const repo = ctx.tracker.repo()
      if (!repo) return 'No Git workspace is focused'
      try {
        if (op === 'fetch') {
          await ctx.tracker.fetchNow(false)
          return 'Fetched all remotes'
        }
        return lastLines(await ctx.act(repo, { op }), 3) || `${op} done`
      } catch (err) {
        const conflicts = await conflictInfo(repo).then(
          (c) => c.files.length,
          () => 0,
        )
        if (conflicts)
          return `${op} stopped on ${conflicts} conflict${conflicts === 1 ? '' : 's'}: open the Git panel to resolve them`
        return `${op} failed: ${(err as Error)?.message ?? err}`
      }
    }

  orca.commands.register('gittrace.fetch', runOnFocused('fetch'))
  orca.commands.register('gittrace.pull', runOnFocused('pull'))
  orca.commands.register('gittrace.push', runOnFocused('push'))
}

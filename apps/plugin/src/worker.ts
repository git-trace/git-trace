// Git Trace worker: answers the panel's and the merge editor's git requests, keeps the status bar
// branch indicator current and fetches in the background. The work lives in src/worker/*.
import type { OrcaWorkerApi } from 'orca/worker'
import type { GitAction, GitActionOp, ViewRequest } from '#src/shared/git.types.ts'
import { conflictInfo, readConflict } from './worker/conflicts.ts'
import { type PullMode, runAction } from './worker/git-actions.ts'
import {
  authors,
  branches,
  commitDetails,
  containedIn,
  diff,
  log,
  stashes,
  status,
} from './worker/git-read.ts'
import { GitError } from './worker/git-runner.ts'
import { openBlameTab, openDiffTab, openMergeTab } from './worker/editor-stub.ts'
import { readBlame, readFileHistory } from './worker/file-history.ts'
import { readImage } from './worker/image-read.ts'
import { revealPanel } from './worker/reveal-panel.ts'
import { createStatusTracker } from './worker/status-tracker.ts'
import { listWorkspaces } from './worker/workspaces.ts'
import { readBoard } from './worker/worktree-board.ts'

const repoOf = (input: unknown): string => {
  const repo = (input as { repo?: unknown } | undefined)?.repo
  if (typeof repo !== 'string' || !repo) throw new GitError('No repository selected')
  return repo
}

/** Failures reach the panel with a readable message and a stable code. */
const safe =
  <I, O>(fn: (input: I, panelId: string | null) => Promise<O> | O) =>
  async (input: I, ctx?: { panel?: { id: string } }): Promise<O> => {
    try {
      return await fn((input ?? {}) as I, ctx?.panel?.id ?? null)
    } catch (err) {
      const e = new Error((err as Error)?.message ?? String(err)) as Error & { code: string }
      e.code = (err as { code?: string })?.code ?? 'action_failed'
      throw e
    }
  }

const lastLines = (text: string, n: number): string => text.trim().split('\n').slice(-n).join('\n')

let stopTracker: (() => void) | null = null

const activate = async (orca: OrcaWorkerApi): Promise<void> => {
  const tracker = createStatusTracker(orca)
  stopTracker = tracker.stop
  const pullMode = async (): Promise<PullMode> => {
    const mode = await orca.settings.get('pullMode').catch(() => 'merge')
    return mode === 'rebase' || mode === 'ff-only' ? mode : 'merge'
  }
  const act = async (
    repo: string,
    action: GitAction,
    from: string | null = null,
  ): Promise<string> => {
    try {
      return await runAction(repo, action, { pullMode })
    } finally {
      // Success or not, the repository may have changed (a pull that stopped on conflicts).
      if (repo === tracker.repo()) void tracker.refresh()
      orca.panels.post('repo.changed', { repo, reason: action.op, from })
    }
  }

  orca.panels.handle(
    'repo.context',
    safe(() => listWorkspaces(orca)),
  )
  orca.panels.handle(
    'workspace.focus',
    safe(async (i: { workspaceId?: string }) => {
      if (typeof i.workspaceId !== 'string' || !i.workspaceId)
        throw new GitError('Missing workspace')
      await orca.host.call('workspace.open', { workspaceId: i.workspaceId })
      return { opened: true }
    }),
  )
  orca.panels.handle(
    'git.branches',
    safe((i) => branches(repoOf(i))),
  )
  orca.panels.handle(
    'git.log',
    safe((i) => log(repoOf(i), i)),
  )
  orca.panels.handle(
    'git.authors',
    safe((i) => authors(repoOf(i))),
  )
  orca.panels.handle(
    'git.details',
    safe((i) => commitDetails(repoOf(i), i.hash)),
  )
  orca.panels.handle(
    'git.containedIn',
    safe((i) => containedIn(repoOf(i), i.hash)),
  )
  orca.panels.handle(
    'git.diff',
    safe((i) => diff(repoOf(i), i)),
  )
  orca.panels.handle(
    'git.status',
    safe((i) => status(repoOf(i))),
  )
  orca.panels.handle(
    'worktrees.board',
    safe((i) => readBoard(orca, repoOf(i), i.base || undefined)),
  )
  orca.panels.handle(
    'git.stashes',
    safe((i) => stashes(repoOf(i))),
  )
  orca.panels.handle(
    'git.conflicts',
    safe((i) => conflictInfo(repoOf(i))),
  )
  orca.panels.handle(
    'git.conflict',
    safe((i) => readConflict(repoOf(i), i.path)),
  )
  orca.panels.handle(
    'merge.open',
    safe(async (i) => ({ opened: await openMergeTab(orca, repoOf(i), i.path) })),
  )
  orca.panels.handle(
    'diff.open',
    safe(async (i) => {
      const { tag, ...rest } = i
      const stub = {
        v: 1 as const,
        repo: repoOf(i),
        query: rest.query,
        status: rest.status,
        where: rest.where,
      }
      return { opened: await openDiffTab(orca, stub, String(tag).slice(0, 40)) }
    }),
  )
  orca.panels.handle(
    'git.image',
    safe((i) => readImage(repoOf(i), i.path, i.source)),
  )
  orca.panels.handle(
    'git.blame',
    safe((i) => readBlame(repoOf(i), i.path, i.rev || null)),
  )
  orca.panels.handle(
    'git.fileHistory',
    safe((i) => readFileHistory(repoOf(i), i.path, i.rev || null, i.skip, i.limit)),
  )
  orca.panels.handle(
    'blame.open',
    safe(async (i) => {
      const mode = i.mode === 'history' ? ('history' as const) : ('blame' as const)
      const stub = { v: 1 as const, repo: repoOf(i), path: i.path, rev: i.rev || null, mode }
      return { opened: await openBlameTab(orca, stub) }
    }),
  )
  orca.panels.handle(
    'git.action',
    safe(async (i, panelId) => {
      const output = await act(repoOf(i), i, panelId)
      return { output: typeof output === 'string' ? output.trim().slice(0, 4000) : '' }
    }),
  )

  // A view a command asks for; a panel that is not loaded yet collects it with ui.pending.
  let pending: { view: ViewRequest; at: number } | null = null
  const show = (view: ViewRequest): void => {
    pending = { view, at: Date.now() }
    orca.panels.post('ui.show', view)
  }
  orca.panels.handle(
    'ui.show',
    safe(async (i: ViewRequest) => {
      show(i)
      if (i.reveal) await revealPanel('git')
      return { shown: true }
    }),
  )
  orca.panels.handle('ui.pending', () => {
    const p = pending
    pending = null
    return { view: p && Date.now() - p.at < 20_000 ? p.view : null }
  })
  const showFromCommand = async (view: ViewRequest): Promise<string> => {
    show(view)
    return (await revealPanel('git'))
      ? 'Shown in the Git panel'
      : 'Shown in the Git panel (open it from the right sidebar if it is hidden)'
  }

  /** fetch, pull and push from the palette, on the repository focused when the command started. */
  const runOnFocused =
    (op: Extract<GitActionOp, 'fetch' | 'pull' | 'push'>) => async (): Promise<string> => {
      const repo = tracker.repo()
      if (!repo) return 'No Git workspace is focused'
      try {
        if (op === 'fetch') {
          await tracker.fetchNow(false)
          return 'Fetched all remotes'
        }
        return lastLines(await act(repo, { op }), 3) || `${op} done`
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

  orca.commands.register('gittrace.showLog', () => showFromCommand({ tab: 'log' }))
  orca.commands.register('gittrace.showChanges', () => showFromCommand({ tab: 'changes' }))
  orca.commands.register('gittrace.showWorktrees', () => showFromCommand({ tab: 'board' }))
  orca.commands.register('gittrace.switch', () => showFromCommand({ switcher: true }))
  orca.commands.register('gittrace.conflicts', () =>
    showFromCommand({ tab: 'changes', conflicts: true }),
  )
  orca.commands.register('gittrace.fetch', runOnFocused('fetch'))
  orca.commands.register('gittrace.pull', runOnFocused('pull'))
  orca.commands.register('gittrace.push', runOnFocused('push'))

  orca.events.on('workspace.changed', ({ context }) => tracker.focus(context))
  orca.settings.onDidChange(() => {
    void tracker.reschedule()
    orca.panels.post('settings.changed', {})
  })

  await tracker.reschedule()
  await tracker.focus(await orca.host.call('workspace.readContext').catch(() => null))
}

/** Clears the status and fetch timers. */
export const deactivate = (): void => {
  stopTracker?.()
  stopTracker = null
}

export default activate

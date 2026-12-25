// Starts every view of the panel on the stand-in document, for tests that move the panel from one
// repository to another: setRepo touches all of them, and stops half way when one was not started.
import { type PanelRequest, installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { initBranchTree } from '../../branches/ui/branch-tree.view.ts'
import { initBanner } from '../../changes/ui/banner.view.ts'
import { initChanges } from '../../changes/ui/changes.view.ts'
import { initCommitBox } from '../../changes/ui/commit-box.ts'
import { initConflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { initDetails } from '../../log/ui/details.view.ts'
import { initLog } from '../../log/ui/log.view.ts'
import { initBoard } from '../../worktrees/ui/board.view.ts'
import { initSwitcher } from './switcher.view.ts'

type Answer = (input: Record<string, unknown>) => unknown

/** What the worker answers about a repository in which nothing is going on. */
const QUIET_REPO: Record<string, unknown> = {
  'git.branches': {
    head: { branch: 'main', sha: 'f'.repeat(40) },
    locals: [],
    remotes: [],
    tags: [],
    remotesList: [],
  },
  'git.stashes': [],
  'git.status': { files: [], inProgress: null, branch: 'main', oid: null, ahead: 0, behind: 0 },
  'git.log': { commits: [], hasMore: false },
  'git.conflicts': { op: null, files: [], oursLabel: '', theirsLabel: '' },
  'avatars.get': { avatars: {} },
}

/** Starts the views. `answers` is read at every request, so a test may change it as it goes. */
export const startPanel = (answers: Partial<Record<string, Answer>>) => {
  const panel = installFakePanel(({ name, input }: PanelRequest) => {
    const special = answers[name]
    return special ? special(input) : (QUIET_REPO[name] ?? { output: '' })
  })
  const steps = [
    initLog,
    initDetails,
    initBranchTree,
    initChanges,
    initBoard,
    initCommitBox,
    initBanner,
    initConflictsDialog,
    initSwitcher,
  ]
  steps.forEach((step) => step())
  /** The git writes requested so far, with the repository each was for. */
  const writes = (): [unknown, unknown][] =>
    panel.requests.filter((r) => r.name === 'git.action').map((r) => [r.input.op, r.input.repo])
  return { ...panel, writes }
}

/** An answer the test gives when it wants to. */
export const later = () => {
  let resolve: (value: unknown) => void = () => {}
  const answer = new Promise((done) => (resolve = done))
  return { answer, give: (value: unknown): void => resolve(value) }
}

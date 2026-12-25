// Starts every view of the panel on the stand-in document, for tests that move the panel from one
// repository to another: setRepo touches all of them, and stops half way when one was not started.
import type { GitActionOp } from '#src/core/shared/action.types.ts'
import type { Job } from '#src/core/shared/job.types.ts'
import { type PanelRequest, installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { watchJobs } from '../../../core/ui/jobs.service.ts'
import { initJobs } from '../../../shell/jobs.view.ts'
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
  'git.jobs': { jobs: [] },
}

/** Starts the views. `answers` is read at every request, so a test may change it as it goes. */
export const startPanel = (answers: Partial<Record<string, Answer>>) => {
  const panel = installFakePanel(({ name, input }: PanelRequest) => {
    const special = answers[name]
    return special ? special(input) : (QUIET_REPO[name] ?? { output: '' })
  })
  const steps = [
    watchJobs,
    initJobs,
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

/**
 * A worker whose writes take longer than a request may. `answers` and `emit` are those of the panel. It
 * answers every write with a job, which ends when the test says so.
 */
export const slowWorker = (
  answers: Partial<Record<string, Answer>>,
  emit: (event: string, payload: object) => void,
) => {
  let jobs: Job[] = []
  const tell = (): void => emit('jobs.changed', { jobs })
  answers['git.jobs'] = () => ({ jobs })
  answers['git.action'] = ({ repo, op }) => {
    const id = `job-${jobs.length + 1}`
    const text = 'To stop it, run in a terminal: kill -INT -7'
    const [where, what] = [String(repo), op as GitActionOp]
    jobs = [...jobs, { id, repo: where, op: what, state: 'running', since: 0, text, conflicts: 0 }]
    return { output: text, job: id }
  }
  answers['git.jobSeen'] = ({ id }) => {
    jobs = jobs.filter((job) => job.id !== id)
    return { jobs }
  }
  return {
    tell,
    /** Ends the write that started last. */
    end: (state: 'done' | 'failed', text = '', conflicts = 0): void => {
      jobs = jobs.map((job, i) => (i < jobs.length - 1 ? job : { ...job, state, text, conflicts }))
      tell()
    },
    /** The worker is started again: it knows of no write. */
    restart: (): void => {
      jobs = []
      tell()
    },
  }
}

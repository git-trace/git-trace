// The writes at work in each repository. A panel waits two minutes for an answer at most, and git may take
// longer (a hook that runs the tests, a slow network): then the answer is that it is still running, git
// goes on, and how it ended is kept here until a panel has shown it. One repository has one write at a
// time.
import type { GitActionOp } from '#src/core/shared/action.types.ts'
import type { ActionReply, Job } from '#src/core/shared/job.types.ts'
import { opLabel } from '../shared/action-names.constants.ts'
import { GitError } from './git-runner.ts'

/** A little under the two minutes, so that the answer arrives before the panel gives up. */
export const PANEL_WAIT_MS = 110_000

/** Writes that end sooner than this are never announced: a line that comes and goes only distracts. */
const ANNOUNCE_AFTER_MS = 2000

/** Git and its hooks may print a lot; the end of it says what happened. */
const TEXT_LIMIT = 4000

type Host = {
  /** Tells every open panel the jobs there are. */
  announce: (jobs: Job[]) => void
  /** How to stop the write at work in a repository from a terminal. */
  stopHint: (repo: string) => string
  /** The files a write that failed left in conflict. */
  conflictsAfter: (repo: string, op: GitActionOp) => Promise<number>
}

export type Waiting = {
  /** How long the one who asked can wait for the answer. */
  waitMs: number
  /** Aborts when the one who asked is gone, such as a closed panel. */
  signal?: AbortSignal
}

const newJob = (id: string, repo: string, op: GitActionOp): Job => ({
  id,
  repo,
  op,
  state: 'running',
  since: Date.now(),
  text: '',
  conflicts: 0,
})

export const createJobs = (host: Host) => {
  const jobs = new Map<string, Job>()
  const firstId = Date.now().toString(36)
  let count = 0
  /** The jobs the panels know of; they must hear when one of these is over. */
  const told = new Set<string>()

  const list = (): Job[] => {
    for (const id of jobs.keys()) told.add(id)
    return [...jobs.values()].map((job) =>
      job.state === 'running' ? { ...job, text: host.stopHint(job.repo) } : { ...job },
    )
  }

  const announce = (): void => host.announce(list())

  const forget = (id: string): void => {
    jobs.delete(id)
    if (told.delete(id)) announce()
  }

  /** A person has seen how it ended. A write still at work stays, whatever a panel asks. */
  const seen = (id: string): void => {
    if (jobs.get(id)?.state !== 'running') forget(id)
  }

  const claim = (repo: string, op: GitActionOp): Job => {
    const mine = [...jobs.values()].filter((job) => job.repo === repo)
    const busy = mine.find((job) => job.state === 'running')
    // `conflict` is one of the few codes that Orca passes on to the panel as they are.
    if (busy) {
      const message = `${opLabel(busy.op)} is still running in this repository. Wait until it has ended.`
      throw new GitError(message, { code: 'conflict' })
    }
    // What an earlier write came to is history once the next one starts.
    for (const { id } of mine) forget(id)
    const job = newJob(`${firstId}-${++count}`, repo, op)
    jobs.set(job.id, job)
    return job
  }

  /** Runs `work`; answers with what it printed, or that it is still running when the wait is over. */
  const run = async (
    repo: string,
    op: GitActionOp,
    work: () => Promise<string>,
    { waitMs, signal }: Waiting,
  ): Promise<ActionReply> => {
    const job = claim(repo, op)
    let answered = false
    const isAwaited = (): boolean => !answered && !signal?.aborted
    const notice = setTimeout(announce, ANNOUNCE_AFTER_MS)

    /** Notes how it ended, for the next panel that asks. */
    const keep = async (state: 'done' | 'failed', text: string): Promise<void> => {
      if (state === 'failed') job.conflicts = await host.conflictsAfter(repo, op).catch(() => 0)
      Object.assign(job, { state, text: text.trim().slice(-TEXT_LIMIT) })
      announce()
    }
    const outcome = work().then(
      async (output): Promise<ActionReply> => {
        clearTimeout(notice)
        if (isAwaited()) forget(job.id)
        else await keep('done', output)
        return { output: output.trim().slice(0, TEXT_LIMIT), job: null }
      },
      async (err: unknown): Promise<never> => {
        clearTimeout(notice)
        if (isAwaited()) forget(job.id)
        else await keep('failed', String((err as Error)?.message ?? err))
        throw err
      },
    )

    let patience: ReturnType<typeof setTimeout> | undefined
    const stillRunning = new Promise<ActionReply>((resolve) => {
      patience = setTimeout(() => {
        answered = true
        announce()
        resolve({ output: host.stopHint(repo), job: job.id })
      }, waitMs)
    })
    try {
      return await Promise.race([outcome, stillRunning])
    } finally {
      clearTimeout(patience)
      // Nobody waits for a late failure here: `keep` has it.
      outcome.catch(() => undefined)
    }
  }

  return { run, list, seen }
}

export type Jobs = ReturnType<typeof createJobs>

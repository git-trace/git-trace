// Git writes that take longer than a request may: the list the worker keeps of them, and waiting for how
// one of them ends. For the panel and the merge tab.
import type { PluginRequestInput } from 'orca'
import type { Job } from '#src/core/shared/job.types.ts'
import { request } from './request.service.ts'

const LOST =
  'Git Trace was started again meanwhile, so it does not know how this ended. ' +
  'Look at the log and the changes.'

const READ_TIMEOUT_MS = 10_000

const listeners = new Set<(jobs: Job[]) => void>()

/** Hears every list of jobs that arrives, until the result is called. */
export const onJobs = (fn: (jobs: Job[]) => void): (() => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

const tell = (jobs: Job[]): void => {
  for (const fn of [...listeners]) fn(jobs)
}

/** Starts listening to the worker; a page does this once, before its first write. */
export const watchJobs = (): void => {
  orca.plugin.on('jobs.changed', (news) => tell(news?.jobs ?? []))
}

/** Asks for the list. A page that has just opened, or a worker that has, knows of no earlier event. */
export const readJobs = async (): Promise<void> =>
  tell((await request('git.jobs', undefined, READ_TIMEOUT_MS, true)).jobs ?? [])

/** The person has seen how a write ended. */
export const dismissJob = async (id: string): Promise<void> =>
  tell((await request('git.jobSeen', { id }, READ_TIMEOUT_MS, true)).jobs ?? [])

/** Waits until a running write has ended; rejects with what git said when it failed. */
const outcomeOf = (id: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const off = onJobs((jobs) => {
      const job = jobs.find((j) => j.id === id)
      if (job?.state === 'running') return
      off()
      if (job?.state === 'done') resolve(job.text)
      else reject(new Error(job ? job.text : LOST))
    })
    // It may have ended before this began to listen.
    void readJobs().catch(() => undefined)
  })

/**
 * Sends a write and resolves with what git printed once it is really done. `onLate` is called, with how
 * to stop it, when the worker says that it is still running and the wait goes on without a request.
 */
export const sendWrite = async (
  action: PluginRequestInput<'git.action'>,
  onLate: (stopHint: string) => void,
): Promise<string> => {
  const { output, job } = await request('git.action', action)
  if (!job) return output
  onLate(output)
  return outcomeOf(job)
}

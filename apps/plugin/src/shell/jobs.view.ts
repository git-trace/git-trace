// The lines under the tabs about git writes that take long: which one is running in which repository,
// and how one ended that nobody was waiting for any more. The worker keeps the list, so it is still
// right after the panel was closed or showed another repository.
import type { Job } from '#src/core/shared/job.types.ts'
import { opLabel } from '../core/shared/action-names.constants.ts'
import { $, closest } from '../core/ui/dom.utils.ts'
import { esc, lastLines, plural } from '../core/ui/format.utils.ts'
import { dismissJob, onJobs } from '../core/ui/jobs.service.ts'
import { toastError } from '../core/ui/overlay.ts'
import { state } from './panel.store.ts'

/** Lines of a finished write's output; an error is shown whole. */
const DONE_LINES = 3

let jobs: Job[] = []

const placeOf = ({ repo }: Job): string =>
  state.workspaces.find((w) => w.path === repo)?.name ?? repo.split(/[\\/]/).at(-1) ?? repo

const clock = (since: number): string =>
  new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const titleOf = (job: Job): string => {
  const [what, place] = [opLabel(job.op), placeOf(job)]
  if (job.state === 'running') return `${what} is running in ${place} since ${clock(job.since)}`
  if (job.state === 'done') return `${what} finished in ${place}`
  return job.conflicts > 0
    ? `${what} stopped on ${plural(job.conflicts, 'conflict')} in ${place}`
    : `${what} failed in ${place}`
}

const lineHtml = (job: Job): string => {
  const running = job.state === 'running'
  const text = job.state === 'done' ? lastLines(job.text, DONE_LINES) : job.text
  return [
    `<div class="c-banner c-job${job.state === 'failed' ? ' is-warn' : ''}">`,
    running ? '<span class="c-spinner" aria-hidden="true"></span>' : '',
    `<div class="c-banner_text"><strong>${esc(titleOf(job))}</strong>`,
    text ? `<pre class="c-job_text">${esc(text)}</pre>` : '',
    '</div>',
    running
      ? ''
      : `<button type="button" class="c-btn is-small" data-job="${esc(job.id)}">Dismiss</button>`,
    '</div>',
  ].join('')
}

/** Draws the lines, those of the repository on show first. */
export const drawJobs = (): void => {
  const here = (job: Job): number => Number(job.repo !== state.repo)
  const html = [...jobs].sort((a, b) => here(a) - here(b)).map(lineHtml)
  const box = $('#jobs')
  box.hidden = html.length === 0
  // Redrawn only when it changed, so that text a person is selecting stays selected.
  if (box.innerHTML !== html.join('')) box.innerHTML = html.join('')
}

export const initJobs = (): void => {
  onJobs((latest) => {
    jobs = latest
    drawJobs()
  })
  $('#jobs').addEventListener('click', (e) => {
    const id = closest(e, '[data-job]')?.dataset.job
    if (id) void dismissJob(id).catch((err) => toastError('Could not dismiss it', err))
  })
}

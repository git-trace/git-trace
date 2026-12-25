// The lines under the tabs about git writes that take long: which one runs in which repository, how it
// ended, and that they are still right after the panel showed another repository or was opened again.
import { assert, test } from 'orca/testing'
import { readJobs } from '../core/ui/jobs.service.ts'
import { request } from '../core/ui/request.service.ts'
import { slowWorker, startPanel } from '../modules/workspaces/ui/panel-views.testkit.ts'
import { setRepo } from '../modules/workspaces/ui/workspace.controller.ts'

const A = '/work/alpha'
const B = '/work/beta'

const answers: Parameters<typeof startPanel>[0] = {}
const { find, settle, emit, requests } = startPanel(answers)
const box = find('#jobs')

/** The titles of the lines, in their order. */
const titles = (): string[] =>
  [...box.innerHTML.matchAll(/<strong>(.*?)<\/strong>/g)].map(([, title]) => title)

const startIn = async (repo: string) => {
  const worker = slowWorker(answers, emit)
  worker.restart()
  await setRepo(repo)
  await settle()
  return worker
}

test('a write at work is named with its repository and how to stop it, until it has ended', async () => {
  const worker = await startIn(A)
  assert.equal(box.hidden, true)
  await request('git.action', { repo: A, op: 'pull' })
  worker.tell()
  assert.equal(box.hidden, false)
  assert.match(titles()[0], /^Update is running in alpha since \d/)
  assert.match(box.innerHTML, /kill -INT -7/)
  assert.equal(box.innerHTML.includes('Dismiss'), false)

  worker.end('done', 'Updating 1..2\nFast-forward')
  assert.deepEqual(titles(), ['Update finished in alpha'])
  assert.match(box.innerHTML, /Fast-forward/)
  box.fire('click', { '[data-job]': { job: 'job-1' } })
  await settle()
  assert.equal(box.hidden, true)
})

test('a failed write says what git said, or how many files are in conflict', async () => {
  const worker = await startIn(A)
  await request('git.action', { repo: A, op: 'commit' } as never)
  worker.end('failed', 'lint: <b>2 problems</b>')
  assert.deepEqual(titles(), ['Commit failed in alpha'])
  assert.match(box.innerHTML, /lint: &lt;b&gt;2 problems/)
  worker.restart()
  await request('git.action', { repo: A, op: 'merge', ref: 'topic' })
  worker.end('failed', 'Automatic merge failed', 2)
  assert.deepEqual(titles(), ['Merge stopped on 2 conflicts in alpha'])
})

test('the lines stay when the panel shows another repository, and are right on the way back', async () => {
  const worker = await startIn(A)
  await request('git.action', { repo: A, op: 'pull' })
  await request('git.action', { repo: B, op: 'push' })
  worker.tell()
  assert.deepEqual(
    titles().map((title) => title.split(' since')[0]),
    ['Update is running in alpha', 'Push is running in beta'],
  )
  await setRepo(B)
  assert.deepEqual(
    titles().map((title) => title.split(' since')[0]),
    ['Push is running in beta', 'Update is running in alpha'],
  )
  worker.end('failed', 'rejected')
  await setRepo(A)
  assert.equal(titles()[1], 'Push failed in beta')
})

test('a panel that is opened again asks what is at work', async () => {
  const worker = await startIn(A)
  await request('git.action', { repo: A, op: 'pull' })
  // No event arrives: it was sent while this panel was closed.
  assert.deepEqual(titles(), [])
  requests.length = 0
  await readJobs()
  assert.deepEqual(
    requests.map((r) => r.name),
    ['git.jobs'],
  )
  assert.equal(titles().length, 1)
  worker.end('done')
  assert.deepEqual(titles(), ['Update finished in alpha'])
})

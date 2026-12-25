// Merge drafts on disk: which ones are removed, and which are not.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { createMergeDrafts } from './merge-drafts.ts'

const DAY_MS = 24 * 60 * 60 * 1000

const start = async (t: TestContext) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'git-trace-drafts-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  return { folder, drafts: createMergeDrafts(folder) }
}

test('a draft another window saved since is not removed', async (t) => {
  const { drafts } = await start(t)
  await drafts.write('stub', 'mine')
  await drafts.write('stub', 'theirs')
  await drafts.remove('stub', 'mine')
  assert.equal(await drafts.read('stub'), 'theirs')
  await drafts.remove('stub', 'theirs')
  assert.equal(await drafts.read('stub'), null)
})

test('drafts older than thirty days are swept, with what a crash left', async (t) => {
  const { folder, drafts } = await start(t)
  await drafts.write('old', 'x')
  await writeFile(path.join(folder, 'half.tmp'), 'x')
  const then = new Date(Date.now() - 31 * DAY_MS)
  for (const name of await readdir(folder)) await utimes(path.join(folder, name), then, then)
  await drafts.write('new', 'y')
  await drafts.sweep()
  assert.equal(await drafts.read('new'), 'y')
  assert.equal((await readdir(folder)).length, 1)
})

test('sweeping before any draft was kept is fine', async (t) => {
  const { folder } = await start(t)
  await createMergeDrafts(path.join(folder, 'none')).sweep()
})

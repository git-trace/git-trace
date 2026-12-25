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

const draftOf = (stamp: string, text = '') => JSON.stringify({ stamp, text })

test('each conflict of a file has its own draft; the newest other one is found beside it', async (t) => {
  const { drafts } = await start(t)
  const past = Date.now() / 1000 - 60
  const one = await drafts.write('stub', draftOf('1'))
  await utimes(one.file, past, past)
  const two = await drafts.write('stub', draftOf('2'))
  await drafts.write('other stub', draftOf('3'))
  assert.deepEqual(await drafts.find('stub', '1'), { own: one, aside: two })
  assert.deepEqual(await drafts.find('stub', '3'), { own: null, aside: two })
  assert.deepEqual(await drafts.find('stub', null), { own: null, aside: two })
})

test('a draft another window saved since is not removed', async (t) => {
  const { drafts } = await start(t)
  const mine = await drafts.write('stub', draftOf('1', 'mine'))
  await writeFile(mine.file, draftOf('1', 'theirs'))
  await drafts.remove(mine)
  const { own } = await drafts.find('stub', '1')
  assert.equal(own?.draft, draftOf('1', 'theirs'))
  assert.ok(own)
  await drafts.remove(own)
  assert.equal((await drafts.find('stub', '1')).own, null)
})

test('drafts older than thirty days are swept, with what a crash left', async (t) => {
  const { folder, drafts } = await start(t)
  await drafts.write('stub', draftOf('old'))
  await writeFile(path.join(folder, 'half.tmp'), 'x')
  const then = new Date(Date.now() - 31 * DAY_MS)
  for (const name of await readdir(folder)) await utimes(path.join(folder, name), then, then)
  const recent = await drafts.write('stub', draftOf('new'))
  await drafts.sweep()
  assert.deepEqual(await readdir(folder), [path.basename(recent.file)])
})

test('sweeping before any draft was kept is fine', async (t) => {
  const { folder } = await start(t)
  await createMergeDrafts(path.join(folder, 'none')).sweep()
})

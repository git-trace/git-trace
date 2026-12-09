// Image versions from disk, the index and a commit, as data URLs.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { readImage } from './image-read.ts'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

test('reads each version of an image, and null where it does not exist', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'git-trace-img-'))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', 'user.name', 'Tester')
    writeFileSync(path.join(dir, 'i.png'), Buffer.from([1, 2, 3]))
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'add')
    writeFileSync(path.join(dir, 'i.png'), Buffer.from([4, 5]))
    const head = await readImage(dir, 'i.png', { at: 'rev', rev: 'HEAD' })
    assert.deepEqual(head, { url: 'data:image/png;base64,AQID', size: 3 })
    assert.equal((await readImage(dir, 'i.png', { at: 'index' })).size, 3)
    assert.deepEqual(await readImage(dir, 'i.png', { at: 'disk' }), {
      url: 'data:image/png;base64,BAU=',
      size: 2,
    })
    assert.deepEqual(await readImage(dir, 'gone.png', { at: 'rev', rev: 'HEAD' }), {
      url: null,
      size: 0,
    })
    await assert.rejects(readImage(dir, '../x.png', { at: 'disk' }))
    await assert.rejects(readImage(dir, 'a.txt', { at: 'disk' }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

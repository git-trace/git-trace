// Image versions read from disk, the index and a commit, returned as data URLs.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { readImage } from './image-read.ts'

const run = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'ignore'] })
}

test('each version of an image comes back as its own data URL; a missing one is null', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-image-'))
  try {
    run(repo, 'init', '-q', '-b', 'main')
    run(repo, 'config', 'user.email', 'dev@example.test')
    run(repo, 'config', 'user.name', 'Dev')
    writeFileSync(path.join(repo, 'logo.gif'), Buffer.from([9, 8, 7, 6]))
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'first')
    writeFileSync(path.join(repo, 'logo.gif'), Buffer.from([1, 2]))

    assert.deepEqual(await readImage(repo, 'logo.gif', { at: 'rev', rev: 'HEAD' }), {
      url: 'data:image/gif;base64,CQgHBg==',
      size: 4,
    })
    assert.equal((await readImage(repo, 'logo.gif', { at: 'index' })).size, 4)
    assert.deepEqual(await readImage(repo, 'logo.gif', { at: 'disk' }), {
      url: 'data:image/gif;base64,AQI=',
      size: 2,
    })
    assert.deepEqual(await readImage(repo, 'absent.gif', { at: 'index' }), { url: null, size: 0 })
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('refuses paths that leave the repository and files that are not images', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-image-'))
  try {
    await assert.rejects(readImage(repo, '../outside.png', { at: 'disk' }))
    await assert.rejects(readImage(repo, '/etc/logo.png', { at: 'disk' }))
    await assert.rejects(readImage(repo, 'notes.md', { at: 'disk' }))
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

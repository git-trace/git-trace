// The worker over a real repository in a temp folder: reads, writes, conflicts and the merge tab.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.ts'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const makeRepo = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'git-trace-'))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'Tester')
  writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\nthree\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'first')
  return dir
}

const mount = async (dir: string) => {
  const host = mockHost({
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'w1', kind: 'worktree', name: 'repo', path: dir, branch: 'main', hostId: null },
        ],
        truncated: false,
      },
      'workspace.readContext': {
        workspaceId: 'w1',
        branch: 'main',
        displayName: 'repo',
        terminals: [],
      },
      'statusBar.update': { ok: true },
      'editor.open': { opened: true },
    },
  })
  const worker = await mountWorker(main, { host })
  return { worker, host }
}

/** main and topic both change line two: merging topic stops on a conflict in a.txt. */
const conflicted = (dir: string, base = 'main'): void => {
  git(dir, 'checkout', '-q', '-b', 'topic')
  writeFileSync(path.join(dir, 'a.txt'), 'one\nTOPIC\nthree\n')
  git(dir, 'commit', '-q', '-am', 'topic change')
  git(dir, 'checkout', '-q', base)
  writeFileSync(path.join(dir, 'a.txt'), 'one\nMAIN\nthree\n')
  git(dir, 'commit', '-q', '-am', 'main change')
}

test('reads the log, branches and status, and commits staged work', async () => {
  const dir = makeRepo()
  try {
    const { worker } = await mount(dir)
    writeFileSync(path.join(dir, 'b.txt'), 'new\n')
    let st = await worker.request('git.status', { repo: dir })
    assert.deepEqual(
      st.files.map((f) => [f.path, f.kind]),
      [['b.txt', 'untracked']],
    )
    await worker.request('git.action', { repo: dir, op: 'stage', paths: ['b.txt'] })
    await worker.request('git.action', { repo: dir, op: 'commit', message: 'add b' })
    const page = await worker.request('git.log', { repo: dir })
    assert.deepEqual(
      page.commits.map((c) => c.subject),
      ['add b', 'first'],
    )
    const branches = await worker.request('git.branches', { repo: dir })
    assert.equal(branches.head.branch, 'main')
    st = await worker.request('git.status', { repo: dir })
    assert.equal(st.files.length, 0)
    const details = await worker.request('git.details', { repo: dir, hash: page.commits[0].hash })
    assert.deepEqual(details.files, [{ status: 'A', path: 'b.txt', add: 1, del: 0 }])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('refuses option-like input', async () => {
  const dir = makeRepo()
  try {
    const { worker } = await mount(dir)
    await assert.rejects(
      worker.request('git.action', { repo: dir, op: 'checkout', ref: '--orphan' }),
    )
    await assert.rejects(
      worker.request('git.action', { repo: dir, op: 'createBranch', name: 'bad name' }),
    )
    await assert.rejects(worker.request('git.diff', { repo: dir, stash: 'stash@{0}; rm' }))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stops a merge on a conflict, reads the three sides and writes the resolution', async () => {
  const dir = makeRepo()
  try {
    conflicted(dir)
    const { worker } = await mount(dir)
    await assert.rejects(worker.request('git.action', { repo: dir, op: 'merge', ref: 'topic' }))
    const info = await worker.request('git.conflicts', { repo: dir })
    assert.equal(info.op, 'merge')
    assert.equal(info.oursLabel, 'main')
    assert.equal(info.theirsLabel, 'topic')
    assert.deepEqual(
      info.files.map((f) => [f.path, f.type]),
      [['a.txt', 'both modified']],
    )
    const data = await worker.request('git.conflict', { repo: dir, path: 'a.txt' })
    assert.deepEqual(
      [data.base, data.ours, data.theirs],
      ['one\ntwo\nthree\n', 'one\nMAIN\nthree\n', 'one\nTOPIC\nthree\n'],
    )
    await worker.request('git.action', {
      repo: dir,
      op: 'writeResolved',
      path: 'a.txt',
      content: 'one\nMAIN\nTOPIC\nthree\n',
    })
    assert.equal(readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'one\nMAIN\nTOPIC\nthree\n')
    assert.equal((await worker.request('git.conflicts', { repo: dir })).files.length, 0)
    // A resolved file is not in conflict any more: a stale editor must not overwrite it.
    await assert.rejects(
      worker.request('git.action', { repo: dir, op: 'writeResolved', path: 'a.txt', content: 'x' }),
    )
    await worker.request('git.action', { repo: dir, op: 'commitMerge' })
    assert.equal((await worker.request('git.status', { repo: dir })).inProgress, null)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('opens the merge editor through a stub git never lists', async () => {
  const dir = makeRepo()
  try {
    conflicted(dir)
    const { worker, host } = await mount(dir)
    await assert.rejects(worker.request('git.action', { repo: dir, op: 'merge', ref: 'topic' }))
    assert.deepEqual(await worker.request('merge.open', { repo: dir, path: 'a.txt' }), {
      opened: true,
    })
    const [open] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(open.workspaceId, 'w1')
    assert.equal(open.path, path.join('.git', 'git-trace', 'a.txt (merge).gittrace'))
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, open.path), 'utf8')), {
      v: 1,
      repo: dir,
      path: 'a.txt',
    })
    assert.ok(!git(dir, 'status', '--porcelain').includes('gittrace'))
    await assert.rejects(worker.request('merge.open', { repo: dir, path: '../x' }))
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a linked worktree keeps its stubs in an excluded folder', async () => {
  const dir = makeRepo()
  const linked = path.join(path.dirname(dir), `${path.basename(dir)}-wt`)
  try {
    git(dir, 'worktree', 'add', '-q', '-b', 'side', linked)
    conflicted(linked, 'side')
    const { worker, host } = await mount(linked)
    await assert.rejects(worker.request('git.action', { repo: linked, op: 'merge', ref: 'topic' }))
    await worker.request('merge.open', { repo: linked, path: 'a.txt' })
    const [open] = host.callsOf('editor.open') as { path: string }[]
    assert.equal(open.path, path.join('.git-trace', 'a.txt (merge).gittrace'))
    assert.ok(existsSync(path.join(linked, open.path)))
    assert.ok(!git(linked, 'status', '--porcelain').includes('.git-trace'))
    await worker.deactivate()
  } finally {
    rmSync(linked, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the worktree board compares each worktree with the base and finds shared files', async () => {
  const dir = makeRepo()
  const feat = `${dir}-feat`
  const other = `${dir}-other`
  let worker: Awaited<ReturnType<typeof mount>>['worker'] | null = null
  try {
    git(dir, 'worktree', 'add', '-q', '-b', 'feat', feat)
    git(dir, 'worktree', 'add', '-q', '-b', 'other', other)
    writeFileSync(path.join(feat, 'a.txt'), 'one\nFEAT\nthree\n')
    git(feat, 'commit', '-q', '-am', 'feat change')
    writeFileSync(path.join(dir, 'a.txt'), 'one\nMAIN\nthree\n')
    git(dir, 'commit', '-q', '-am', 'main change')
    writeFileSync(path.join(other, 'a.txt'), 'one\ntwo\nOTHER\n')
    ;({ worker } = await mount(dir))
    const board = await worker.request('worktrees.board', { repo: dir })
    assert.equal(board.base, 'main')
    assert.equal(board.rows[0].isBase, true)
    const row = (b: string) => board.rows.find((r) => r.branch === b)
    const f = row('feat')
    assert.equal(f?.ahead, 1)
    assert.equal(f?.behind, 1)
    assert.deepEqual(f?.conflicts, ['a.txt'])
    const o = row('other')
    assert.equal(o?.dirty, 1)
    assert.deepEqual(
      o?.overlaps.map((x) => x.files),
      [['a.txt']],
    )
  } finally {
    await worker?.deactivate()
    rmSync(feat, { recursive: true, force: true })
    rmSync(other, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

// End-to-end checks of the worker against throwaway git repositories: every case drives the registered
// requests the way the panel and the editor tabs do, and looks at the repository afterwards.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as entry from './worker.ts'

const NOTES = 'notes.txt'
const ORIGINAL = 'alpha\nbeta\ngamma\n'
const lines = (a: string, b: string, c: string): string => [a, b, c].join('\n') + '\n'

/** Runs git in a folder and returns stdout; a failing command throws and fails the test. */
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { stdio: ['pipe', 'pipe', 'pipe'], cwd, encoding: 'utf8' })

const initRepo = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trace-worker-'))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'dev@example.test')
  git(dir, 'config', 'user.name', 'Dev')
  writeFileSync(path.join(dir, NOTES), ORIGINAL)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'initial notes')
  return dir
}

type Mounted = Awaited<ReturnType<typeof mountOn>>

/** Starts the worker with one fake Orca workspace that points at `dir`. */
const mountOn = async (dir: string) => {
  const host = mockHost({
    results: {
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'sandbox',
            path: dir,
            branch: 'main',
            hostId: null,
          },
        ],
        truncated: false,
      },
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'sandbox',
        terminals: [],
      },
      'statusBar.update': { ok: true },
      'editor.open': { opened: true },
    },
  })
  const worker = await mountWorker(entry, { host })
  return { worker, host }
}

/** Creates a repository, hands it to `body`, and always stops the worker and removes the folders. */
const inRepo = async (
  body: (dir: string, mount: (at?: string) => Promise<Mounted>) => Promise<void>,
  extraFolders: (dir: string) => string[] = () => [],
): Promise<void> => {
  const dir = initRepo()
  const started: Mounted[] = []
  const mount = async (at = dir) => {
    const one = await mountOn(at)
    started.push(one)
    return one
  }
  try {
    await body(dir, mount)
  } finally {
    for (const one of started) await one.worker.deactivate()
    for (const folder of [...extraFolders(dir), dir])
      rmSync(folder, { recursive: true, force: true })
  }
}

/** Leaves branch `side` and `base` disagreeing about the middle line of the notes file. */
const divergeMiddleLine = (dir: string, side: string, base: string): void => {
  git(dir, 'checkout', '-q', '-b', side)
  writeFileSync(path.join(dir, NOTES), lines('alpha', 'beta from ' + side, 'gamma'))
  git(dir, 'commit', '-q', '-am', 'edit on ' + side)
  git(dir, 'checkout', '-q', base)
  writeFileSync(path.join(dir, NOTES), lines('alpha', 'beta from ' + base, 'gamma'))
  git(dir, 'commit', '-q', '-am', 'edit on ' + base)
}

test('a new file is reported as untracked until it is staged', async () => {
  await inRepo(async (dir, mount) => {
    const { worker } = await mount()
    writeFileSync(path.join(dir, 'todo.md'), 'ship it\n')
    const before = await worker.request('git.status', { repo: dir })
    assert.deepEqual(
      before.files.map((f) => [f.path, f.kind]),
      [['todo.md', 'untracked']],
    )
    await worker.request('git.action', { repo: dir, op: 'stage', paths: ['todo.md'] })
    const after = await worker.request('git.status', { repo: dir })
    // Staging turns it into a tracked change whose index column says "added".
    assert.deepEqual(
      after.files.map((f) => [f.path, f.kind, f.index]),
      [['todo.md', 'changed', 'A']],
    )
  })
})

test('a commit made through the worker shows in the log, branches and details', async () => {
  await inRepo(async (dir, mount) => {
    const { worker } = await mount()
    writeFileSync(path.join(dir, 'todo.md'), 'ship it\n')
    await worker.request('git.action', { repo: dir, op: 'stage', paths: ['todo.md'] })
    await worker.request('git.action', { repo: dir, op: 'commit', message: 'add the todo list' })
    const log = await worker.request('git.log', { repo: dir })
    assert.deepEqual(
      log.commits.map((c) => c.subject),
      ['add the todo list', 'initial notes'],
    )
    assert.equal((await worker.request('git.branches', { repo: dir })).head.branch, 'main')
    assert.equal((await worker.request('git.status', { repo: dir })).files.length, 0)
    const shown = await worker.request('git.details', { repo: dir, hash: log.commits[0].hash })
    assert.deepEqual(shown.files, [{ status: 'A', path: 'todo.md', add: 1, del: 0 }])
  })
})

test('input that could be read as a git option or a shell fragment is rejected', async () => {
  await inRepo(async (dir, mount) => {
    const { worker } = await mount()
    const attempts = [
      worker.request('git.action', { repo: dir, op: 'checkout', ref: '--detach' }),
      worker.request('git.action', { repo: dir, op: 'createBranch', name: 'two words' }),
      worker.request('git.diff', { repo: dir, stash: 'stash@{1}; touch pwned' }),
    ]
    for (const attempt of attempts) await assert.rejects(attempt)
    assert.ok(!existsSync(path.join(dir, 'pwned')))
  })
})

test('a conflicting merge stops, and the conflict endpoint returns all three versions', async () => {
  await inRepo(async (dir, mount) => {
    divergeMiddleLine(dir, 'develop', 'main')
    const { worker } = await mount()
    await assert.rejects(worker.request('git.action', { repo: dir, op: 'merge', ref: 'develop' }))
    const overview = await worker.request('git.conflicts', { repo: dir })
    assert.deepEqual(
      [overview.op, overview.oursLabel, overview.theirsLabel],
      ['merge', 'main', 'develop'],
    )
    assert.deepEqual(
      overview.files.map((f) => [f.path, f.type]),
      [[NOTES, 'both modified']],
    )
    const sides = await worker.request('git.conflict', { repo: dir, path: NOTES })
    assert.equal(sides.base?.text, ORIGINAL)
    assert.equal(sides.ours?.text, lines('alpha', 'beta from main', 'gamma'))
    assert.equal(sides.theirs?.text, lines('alpha', 'beta from develop', 'gamma'))
  })
})

test('a written resolution settles the file, finishes the merge and cannot be written twice', async () => {
  await inRepo(async (dir, mount) => {
    divergeMiddleLine(dir, 'develop', 'main')
    const { worker } = await mount()
    await assert.rejects(worker.request('git.action', { repo: dir, op: 'merge', ref: 'develop' }))
    const resolved = 'alpha\nbeta from main\nbeta from develop\ngamma\n'
    const { stamp } = await worker.request('git.conflict', { repo: dir, path: NOTES })
    const write = { repo: dir, op: 'writeResolved', path: NOTES, stamp } as const
    await worker.request('git.action', { ...write, content: resolved })
    assert.equal(readFileSync(path.join(dir, NOTES), 'utf8'), resolved)
    assert.equal((await worker.request('git.conflicts', { repo: dir })).files.length, 0)
    // The file is no longer in conflict, so a second editor holding old text must not overwrite it.
    await assert.rejects(worker.request('git.action', { ...write, content: 'stale' }))
    await worker.request('git.action', { repo: dir, op: 'commitMerge' })
    assert.equal((await worker.request('git.status', { repo: dir })).inProgress, null)
    assert.equal(readFileSync(path.join(dir, NOTES), 'utf8'), resolved)
  })
})

test('merge.open writes a hidden stub, opens it in Orca and refuses paths outside the repo', async () => {
  await inRepo(async (dir, mount) => {
    divergeMiddleLine(dir, 'develop', 'main')
    const { worker, host } = await mount()
    await assert.rejects(worker.request('git.action', { repo: dir, op: 'merge', ref: 'develop' }))
    const reply = await worker.request('merge.open', { repo: dir, path: NOTES })
    assert.deepEqual(reply, { opened: true })
    const calls = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(calls.length, 1)
    assert.equal(calls[0].workspaceId, 'ws-1')
    assert.equal(calls[0].path, path.join('.git', 'git-trace', NOTES + ' (merge).gittrace'))
    const stub = JSON.parse(readFileSync(path.join(dir, calls[0].path), 'utf8'))
    assert.deepEqual(stub, { v: 1, repo: dir, path: NOTES })
    // The stub lives under .git, so it never appears as an untracked file.
    assert.ok(!git(dir, 'status', '--porcelain').includes('gittrace'))
    await assert.rejects(worker.request('merge.open', { repo: dir, path: '../escape.txt' }))
  })
})

test('diffs share one tab that follows the last one opened, unless a new tab is asked for', async () => {
  await inRepo(async (dir, mount) => {
    const { worker, host } = await mount()
    const open = (tag: string, newTab = false) =>
      worker.request('diff.open', {
        v: 1,
        repo: dir,
        query: { path: NOTES, staged: tag === 'staged' },
        status: 'M',
        where: tag,
        tag,
        newTab,
      })
    const shared = async () => (await worker.request('diff.shared', { repo: dir })).stub
    assert.equal(await shared(), null)

    await open('changes')
    await open('staged')
    assert.equal((await shared())?.where, 'staged')
    assert.equal((await shared())?.sharedTag, 'staged')

    // A tab of its own leaves what the shared tab shows alone.
    await open('changes', true)
    assert.equal((await shared())?.where, 'staged')
    const paths = (host.callsOf('editor.open') as { path: string }[]).map((c) => c.path)
    const at = (name: string) => path.join('.git', 'git-trace', name)
    assert.deepEqual(paths, [
      at('Diff.gitdiff'),
      at('Diff.gitdiff'),
      at(`${NOTES} (changes).gitdiff`),
    ])
    assert.equal(worker.posts.filter((p) => p.event === 'diff.shared').length, 2)
  })
})

test('in a linked worktree the stub goes to a folder git ignores through info/exclude', async () => {
  let linked = ''
  await inRepo(
    async (dir, mount) => {
      linked = `${dir}-linked`
      git(dir, 'worktree', 'add', '-q', '-b', 'topic', linked)
      divergeMiddleLine(linked, 'develop', 'topic')
      const { worker, host } = await mount(linked)
      await assert.rejects(
        worker.request('git.action', { repo: linked, op: 'merge', ref: 'develop' }),
      )
      await worker.request('merge.open', { repo: linked, path: NOTES })
      const [call] = host.callsOf('editor.open') as { path: string }[]
      assert.equal(call.path, path.join('.git-trace', NOTES + ' (merge).gittrace'))
      assert.ok(existsSync(path.join(linked, call.path)))
      assert.ok(!git(linked, 'status', '--porcelain').includes('.git-trace'))
    },
    (dir) => [`${dir}-linked`],
  )
})

test('the board lists each worktree against the base with ahead, behind, conflicts and overlaps', async () => {
  await inRepo(
    async (dir, mount) => {
      const laneA = `${dir}-lane-a`
      const laneB = `${dir}-lane-b`
      git(dir, 'worktree', 'add', '-q', '-b', 'lane-a', laneA)
      git(dir, 'worktree', 'add', '-q', '-b', 'lane-b', laneB)
      writeFileSync(path.join(laneA, NOTES), lines('alpha', 'beta from lane-a', 'gamma'))
      git(laneA, 'commit', '-q', '-am', 'edit on lane-a')
      writeFileSync(path.join(dir, NOTES), lines('alpha', 'beta from main', 'gamma'))
      git(dir, 'commit', '-q', '-am', 'edit on main')
      // lane-b only has an uncommitted edit, on the last line.
      writeFileSync(path.join(laneB, NOTES), lines('alpha', 'beta', 'gamma from lane-b'))
      const { worker } = await mount()
      const board = await worker.request('worktrees.board', { repo: dir })
      assert.equal(board.base, 'main')
      assert.equal(board.rows[0].isBase, true)
      const byBranch = (name: string) => board.rows.find((r) => r.branch === name)
      const a = byBranch('lane-a')
      assert.deepEqual([a?.ahead, a?.behind], [1, 1])
      assert.deepEqual(a?.conflicts, [NOTES])
      const b = byBranch('lane-b')
      assert.equal(b?.dirty, 1)
      assert.deepEqual(
        b?.overlaps.map((o) => o.files),
        [[NOTES]],
      )
    },
    (dir) => [`${dir}-lane-a`, `${dir}-lane-b`],
  )
})

// Which repository the status bar, and with it the Fetch, Pull and Push commands, is on.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { createStatusTracker } from './status-tracker.ts'

/** Two repositories and a plain folder; the test decides when each list of workspaces arrives. */
const withTracker = async (
  run: (
    tracker: ReturnType<typeof createStatusTracker>,
    focus: (name: string) => { answer: () => void; done: Promise<void> },
    pathOf: (name: string) => string,
  ) => Promise<void>,
): Promise<void> => {
  const root = mkdtempSync(path.join(tmpdir(), 'git-trace-focus-'))
  const pathOf = (name: string) => path.join(root, name)
  for (const name of ['old', 'new', 'plain']) mkdirSync(pathOf(name))
  for (const name of ['old', 'new']) execFileSync('git', ['init', '-q'], { cwd: pathOf(name) })
  const workspaces = ['old', 'new', 'plain'].map((name) => ({
    id: name,
    kind: 'folder',
    name,
    path: pathOf(name),
    branch: null,
    hostId: 'local',
  }))
  const answers: (() => void)[] = []
  const call = (method: string) =>
    method === 'workspace.list'
      ? new Promise((done) => answers.push(() => done({ workspaces })))
      : Promise.resolve({})
  const orca = {
    host: { call },
    panels: { post: () => undefined },
    log: () => undefined,
  } as unknown as OrcaWorkerApi
  const tracker = createStatusTracker(orca)
  const focus = (name: string) => {
    const done = tracker.followFocus({ workspaceId: name, branch: '', displayName: name })
    return { answer: answers[answers.length - 1], done }
  }
  try {
    await run(tracker, focus, pathOf)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('a slow answer about the repository left behind does not bring it back', async () => {
  await withTracker(async (tracker, focus, pathOf) => {
    const [before, after] = [focus('old'), focus('new')]
    after.answer()
    await after.done
    before.answer()
    await before.done
    assert.equal(tracker.repo(), pathOf('new'))
  })
})

test('a plain folder keeps the last repository, also one whose answer is still to come', async () => {
  await withTracker(async (tracker, focus, pathOf) => {
    const [before, after] = [focus('old'), focus('plain')]
    after.answer()
    await after.done
    before.answer()
    await before.done
    assert.equal(tracker.repo(), pathOf('old'))
  })
})

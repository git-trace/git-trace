// A pull while a fetch of the same repository is at work. Both use FETCH_HEAD, and the pull must get the
// branch it was asked for and nothing of the fetch. The remote makes them overlap: it lets the fetch wait
// until the pull has started, and the pull until the fetch is over.
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as entry from '../../../worker.ts'
import { commitFile, identify, run } from './remote-sandbox.testkit.ts'

/** The background fetch runs when a test says so. */
const AUTO_FETCH_MS = 15 * 60_000
let fetchInBackground = (): void => assert.fail('no background fetch was set up')
const realInterval = globalThis.setInterval
Object.assign(globalThis, {
  setInterval: (fn: () => void, ms: number) => {
    if (ms === AUTO_FETCH_MS) fetchInBackground = fn
    return realInterval(fn, ms)
  },
})

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const until = async (isTrue: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 250 && !isTrue(); turn++) await wait(20)
  assert.ok(isTrue(), 'it never happened')
}

type FetchKind = 'button' | 'palette' | 'background'
type Pull = { rebase: boolean; remote?: string; branch?: string }
type Case = { by: FetchKind; pull: Pull; log: string[] }

const from = { remote: 'origin', branch: 'feature' }
const CASES: Record<string, Case> = {
  'a merge of another branch, beside the button': {
    by: 'button',
    pull: { rebase: false, ...from },
    log: ["Merge branch 'feature'", 'feature', 'mine', 'base'],
  },
  'a merge of another branch, beside the palette command': {
    by: 'palette',
    pull: { rebase: false, ...from },
    log: ["Merge branch 'feature'", 'feature', 'mine', 'base'],
  },
  'a merge of another branch, beside the background fetch': {
    by: 'background',
    pull: { rebase: false, ...from },
    log: ["Merge branch 'feature'", 'feature', 'mine', 'base'],
  },
  'a rebase on another branch': {
    by: 'button',
    pull: { rebase: true, ...from },
    log: ['mine', 'feature', 'base'],
  },
  'a merge of the upstream': {
    by: 'button',
    pull: { rebase: false },
    log: ["Merge branch 'main'", 'theirs', 'mine', 'base'],
  },
  'a rebase on the upstream': {
    by: 'button',
    pull: { rebase: true },
    log: ['mine', 'theirs', 'base'],
  },
}

const root = mkdtempSync(path.join(tmpdir(), 'trace-overlap-'))

type Place = { repo: string; fetching: string; fetched: string }

/** main is one commit ahead of a remote whose main and feature each have one that is not here yet. */
const prepare = (name: string): Place => {
  const at = (file: string): string => path.join(root, name, file)
  const [origin, other, repo] = ['origin.git', 'other', 'repo'].map(at)
  run(root, 'init', '-q', '--bare', '-b', 'main', origin)
  run(root, 'init', '-q', '-b', 'main', other)
  identify(other)
  commitFile(other, 'base')
  run(other, 'remote', 'add', 'origin', origin)
  run(other, 'push', '-q', 'origin', 'main')
  run(root, 'clone', '-q', origin, repo)
  identify(repo)
  commitFile(repo, 'mine')
  run(other, 'checkout', '-q', '-b', 'feature')
  commitFile(other, 'feature')
  run(other, 'checkout', '-q', 'main')
  commitFile(other, 'theirs')
  run(other, 'push', '-q', 'origin', 'main', 'feature')

  const [fetching, pulling, fetched, server] = ['fetching', 'pulling', 'fetched', 'server'].map(at)
  const lines = [
    '#!/bin/sh',
    'await() { n=0; until [ -e "$1" ] || [ $n -ge 200 ]; do sleep 0.02; n=$((n+1)); done; }',
    `if mkdir '${fetching}' 2>/dev/null; then await '${pulling}'`,
    `else touch '${pulling}'; await '${fetched}'; fi`,
    'git-upload-pack "$@"',
  ]
  writeFileSync(server, `${lines.join('\n')}\n`)
  chmodSync(server, 0o755)
  run(repo, 'config', 'remote.origin.uploadpack', `'${server}'`)
  return { repo, fetching, fetched }
}

const [major, minor] = run(root, 'version').match(/\d+/g)!.map(Number)
/** An older git refuses the pull instead; git-fetch.test.ts has that. */
const canRunBoth = process.platform !== 'win32' && (major > 2 || (major === 2 && minor >= 41))

const places = Object.keys(CASES).map((_, i) => prepare(`case-${i}`))
const focusOn = ({ repo }: Place) => ({
  workspaceId: repo,
  branch: 'main',
  displayName: 'repo',
  terminals: [],
})
const workspaces = places.map(({ repo }) => ({
  id: repo,
  kind: 'worktree',
  name: 'repo',
  path: repo,
  branch: 'main',
  hostId: null,
}))
const worker = await mountWorker(entry, {
  host: mockHost({
    results: {
      'workspace.list': { workspaces, truncated: false },
      'workspace.readContext': focusOn(places[0]),
      'statusBar.update': { ok: true },
    },
  }),
})

const hasFetched = (repo: string): boolean =>
  worker.posts.some(({ event, payload }) => {
    const change = payload as { repo?: string; reason?: string }
    return event === 'repo.changed' && change.repo === repo && change.reason === 'fetch'
  })

const FETCHES: Record<FetchKind, (repo: string) => Promise<unknown>> = {
  button: (repo) => worker.request('git.action', { repo, op: 'fetch' }),
  palette: async () => assert.equal(await worker.command('gittrace.fetch'), 'Fetched all remotes'),
  background: async (repo) => {
    fetchInBackground()
    await until(() => hasFetched(repo))
  },
}

for (const [i, [name, { by, pull, log }]] of Object.entries(CASES).entries())
  test(`a pull gets only its own branch while a fetch is at work: ${name}`, async () => {
    if (!canRunBoth) return
    const place = places[i]
    const { repo } = place
    await worker.emit('workspace.changed', { context: focusOn(place) })
    const fetch = FETCHES[by](repo)
    await until(() => existsSync(place.fetching))
    const pulled = worker.request('git.action', { repo, op: 'pull', ...pull }).then(
      ({ job }) => job,
      (err: Error) => err.message,
    )
    await fetch
    writeFileSync(place.fetched, '')
    assert.equal(await pulled, null)
    const subjects = run(repo, 'log', '--topo-order', '--format=%s').trim().split('\n')
    assert.deepEqual(
      subjects.map((subject) => subject.replace(/ of .*/, '')).sort(),
      [...log].sort(),
    )
    assert.equal(run(repo, 'log', '-1', '--format=%s', 'origin/main'), 'theirs\n')
  })

test('nothing is left of the repositories', async () => {
  await worker.deactivate()
  rmSync(root, { recursive: true, force: true })
})

// The bridge between webviews and the worker's handlers: replies, errors, timeouts and posts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FrameCall, FrameMessage, HostMessage } from '@/shared/bridge.types.ts'
import { createPanelBridge, type FrameServices } from './panel-bridge.ts'

const fakeWebview = () => {
  const sent: HostMessage[] = []
  let listener: ((m: FrameMessage) => unknown) | null = null
  return {
    sent,
    channel: {
      postMessage: (m: HostMessage) => void sent.push(m),
      onDidReceiveMessage: (l: (m: FrameMessage) => unknown) => {
        listener = l
        return { dispose: () => void (listener = null) }
      },
    },
    /** The page starts, for the first time or again. */
    load: () => listener?.({ t: 'loaded' }),
    call: async (id: number, call: FrameCall) => {
      await listener?.({ t: 'call', id, call })
    },
  }
}

const store = new Map<string, unknown>()
const makeBridge = (beforeCommit: FrameServices['beforeCommit'] = async () => true) =>
  createPanelBridge({
    storageGet: (key) => store.get(key) ?? null,
    storageSet: async (key, value) => void store.set(key, value),
    settingsGet: (key) => (key === 'pullMode' ? 'rebase' : null),
    beforeCommit,
  })

test('a request reaches its handler with the input and the asking panel', async () => {
  const bridge = makeBridge()
  const view = fakeWebview()
  const link = bridge.attach(view.channel, 'panel', 'git')
  let seen: unknown = null
  bridge.handle('git.status', (input, ctx) => {
    seen = { input, panel: ctx.panel }
    return { files: [] }
  })
  await view.call(1, { method: 'request', name: 'git.status', input: { repo: '/r' } })
  assert.deepEqual(seen, {
    input: { repo: '/r' },
    panel: { id: link.id, surface: 'panel', contributionId: 'git' },
  })
  assert.deepEqual(view.sent, [{ t: 'reply', id: 1, ok: true, value: { files: [] } }])
})

test('a failing handler answers with its message and code', async () => {
  const bridge = makeBridge()
  const view = fakeWebview()
  bridge.attach(view.channel, 'panel', 'git')
  bridge.handle('git.action', () => {
    throw Object.assign(new Error('Branch exists'), { code: 'conflict' })
  })
  await view.call(2, { method: 'request', name: 'git.action', input: null })
  await view.call(3, { method: 'request', name: 'nope', input: null })
  assert.deepEqual(view.sent[0], {
    t: 'reply',
    id: 2,
    ok: false,
    error: { message: 'Branch exists', code: 'conflict' },
  })
  assert.equal(
    view.sent[1].t === 'reply' && !view.sent[1].ok && view.sent[1].error.code,
    'not_found',
  )
})

test('a request that outlives its timeout fails with timeout', async () => {
  const bridge = makeBridge()
  const view = fakeWebview()
  bridge.attach(view.channel, 'panel', 'git')
  bridge.handle('slow', () => new Promise(() => undefined))
  await view.call(4, { method: 'request', name: 'slow', input: null, timeoutMs: 5 })
  assert.equal(view.sent[0].t === 'reply' && !view.sent[0].ok && view.sent[0].error.code, 'timeout')
})

test('a handler hears when the webview that asked is closed, and only that one', async () => {
  const bridge = makeBridge()
  const views = [fakeWebview(), fakeWebview()]
  const links = views.map((view) => bridge.attach(view.channel, 'panel', 'git'))
  const signals = [] as (AbortSignal | undefined)[]
  bridge.handle('git.action', (_input, ctx) => {
    signals.push(ctx.signal)
    return new Promise(() => undefined)
  })
  for (const [id, view] of views.entries())
    void view.call(id, { method: 'request', name: 'git.action', input: null, timeoutMs: 50 })
  links[0].dispose()
  assert.deepEqual(
    signals.map((signal) => signal?.aborted),
    [true, false],
  )
})

test('a handler hears when the page that asked was loaded again', async () => {
  const bridge = makeBridge()
  const view = fakeWebview()
  const link = bridge.attach(view.channel, 'editor', 'merge')
  const signals = [] as (AbortSignal | undefined)[]
  bridge.handle('git.action', (_input, ctx) => {
    signals.push(ctx.signal)
    return new Promise(() => undefined)
  })
  const ask = (id: number) =>
    void view.call(id, { method: 'request', name: 'git.action', input: null, timeoutMs: 50 })
  const aborted = () => signals.map((signal) => signal?.aborted)
  view.load()
  ask(1)
  assert.deepEqual(aborted(), [false])
  view.load()
  ask(2)
  assert.deepEqual(aborted(), [true, false])
  link.dispose()
  assert.deepEqual(aborted(), [true, true])
})

test('posts reach every open webview, or the one named, and stop after dispose', () => {
  const bridge = makeBridge()
  const a = fakeWebview()
  const b = fakeWebview()
  const linkA = bridge.attach(a.channel, 'panel', 'git')
  bridge.attach(b.channel, 'editor', 'diff')
  bridge.post('repo.changed', { repo: '/r' })
  bridge.post('ui.show', { tab: 'log' }, linkA.id)
  linkA.dispose()
  bridge.postFrame('workspace.changed', { context: null })
  assert.equal(a.sent.length, 2)
  assert.deepEqual(b.sent, [
    { t: 'event', scope: 'plugin', name: 'repo.changed', payload: { repo: '/r' } },
    { t: 'event', scope: 'frame', name: 'workspace.changed', payload: { context: null } },
  ])
})

test('an editor tab reads its stub; the panel has no document', async () => {
  const bridge = makeBridge()
  const tab = fakeWebview()
  const panel = fakeWebview()
  bridge.attach(tab.channel, 'editor', 'merge', { text: () => '{"v":1}' })
  bridge.attach(panel.channel, 'panel', 'git')
  await tab.call(5, { method: 'document.get' })
  await panel.call(6, { method: 'document.get' })
  assert.deepEqual(tab.sent[0], {
    t: 'reply',
    id: 5,
    ok: true,
    value: { version: 1, readOnly: true, content: { kind: 'text', text: '{"v":1}' } },
  })
  assert.deepEqual(panel.sent[0], { t: 'reply', id: 6, ok: true, value: null })
})

test('the extension host can ask the worker too', async () => {
  const bridge = makeBridge()
  bridge.handle('git.echo', (input) => ({ input }))
  assert.deepEqual(await bridge.request('git.echo', 1), { input: 1 })
  await assert.rejects(bridge.request('git.none', 1), /no request named/)
})

test('storage and settings answer from the shared services', async () => {
  const bridge = makeBridge()
  const view = fakeWebview()
  bridge.attach(view.channel, 'panel', 'git')
  await view.call(7, { method: 'storage.set', key: 'favorites', value: ['main'] })
  await view.call(8, { method: 'storage.get', key: 'favorites' })
  await view.call(9, { method: 'settings.get', key: 'pullMode' })
  assert.deepEqual(
    view.sent.map((m) => (m.t === 'reply' && m.ok ? m.value : 'error')),
    [null, ['main'], 'rebase'],
  )
})

test('the extension host hears the worker posts until it stops listening', () => {
  const bridge = makeBridge()
  const heard: unknown[] = []
  const listening = bridge.onPost((name, payload) => heard.push([name, payload]))
  bridge.post('repo.changed', { repo: '/r' })
  listening.dispose()
  bridge.post('repo.changed', { repo: '/s' })
  assert.deepEqual(heard, [['repo.changed', { repo: '/r' }]])
})

test('the question before a commit waits for the person, however long that takes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let answer: (may: boolean) => void = () => undefined
  const asked: unknown[] = []
  const bridge = makeBridge((commit) => {
    asked.push(commit)
    return new Promise((resolve) => (answer = resolve))
  })
  const view = fakeWebview()
  bridge.attach(view.channel, 'panel', 'git')
  const commit = { repo: '/r', all: false }
  const waiting = view.call(1, { method: 'commit.before', commit })
  t.mock.timers.tick(10 * 60_000)
  assert.deepEqual([asked, view.sent], [[commit], []])
  answer(false)
  await waiting
  assert.deepEqual(view.sent, [{ t: 'reply', id: 1, ok: true, value: false }])
})

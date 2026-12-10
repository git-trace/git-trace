// The panel cache: batching, keys, stored misses and what a failed request does.
import { assert, test } from 'orca/testing'
import { createAvatarCache } from './avatar-cache.ts'

const PICTURE = 'data:image/png;base64,iVBORw=='

/** A timer that runs only when the test says so. */
const manualTimer = () => {
  const pending: Array<() => void> = []
  return {
    setTimer: (run: () => void) => void pending.push(run),
    fire: () => pending.splice(0).forEach((run) => run()),
    count: () => pending.length,
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

test('addresses asked within the delay go out as one batch, normalised and without repeats', async () => {
  const timer = manualTimer()
  const sent: string[][] = []
  let changes = 0
  const cache = createAvatarCache({
    send: async (emails) => {
      sent.push(emails)
      return { 'ada@example.com': PICTURE, 'bob@example.com': null }
    },
    onChange: () => changes++,
    maxBatch: 10,
    delayMs: 50,
    setTimer: timer.setTimer,
  })
  assert.equal(cache.lookup('Ada@Example.com'), undefined)
  assert.equal(cache.lookup(' ada@example.com '), undefined)
  assert.equal(cache.lookup('bob@example.com'), undefined)
  assert.equal(timer.count(), 1)
  timer.fire()
  await settle()
  assert.deepEqual(sent, [['ada@example.com', 'bob@example.com']])
  assert.equal(changes, 1)
  assert.equal(cache.lookup('ADA@example.com'), PICTURE)
  assert.equal(cache.lookup('bob@example.com'), null)
  assert.equal(timer.count(), 0)
})

test('a request holds at most maxBatch addresses; the rest follows in another one', async () => {
  const timer = manualTimer()
  const sent: string[][] = []
  const cache = createAvatarCache({
    send: async (emails) => {
      sent.push(emails)
      return {}
    },
    onChange: () => undefined,
    maxBatch: 2,
    delayMs: 50,
    setTimer: timer.setTimer,
  })
  for (const name of ['a', 'b', 'c']) cache.lookup(`${name}@example.com`)
  timer.fire()
  timer.fire()
  await settle()
  assert.deepEqual(sent, [['a@example.com', 'b@example.com'], ['c@example.com']])
})

test('a text that is not an address is null at once and never sent', () => {
  const timer = manualTimer()
  const cache = createAvatarCache({
    send: async () => ({}),
    onChange: () => undefined,
    maxBatch: 2,
    delayMs: 50,
    setTimer: timer.setTimer,
  })
  assert.equal(cache.lookup('nobody'), null)
  assert.equal(timer.count(), 0)
})

test('a failed request stores nothing, does not redraw, and the next ask tries again', async () => {
  const timer = manualTimer()
  let calls = 0
  let changes = 0
  const cache = createAvatarCache({
    send: async () => {
      if (++calls === 1) throw new Error('worker busy')
      return { 'ada@example.com': PICTURE }
    },
    onChange: () => changes++,
    maxBatch: 5,
    delayMs: 50,
    setTimer: timer.setTimer,
  })
  cache.lookup('ada@example.com')
  timer.fire()
  await settle()
  assert.equal(changes, 0)
  assert.equal(cache.lookup('ada@example.com'), undefined)
  timer.fire()
  await settle()
  assert.equal(cache.lookup('ada@example.com'), PICTURE)
  assert.equal(changes, 1)
})

test('only an image data URL is accepted from the worker', async () => {
  const timer = manualTimer()
  const cache = createAvatarCache({
    send: async () => ({ 'ada@example.com': 'javascript:alert(1)' }),
    onChange: () => undefined,
    maxBatch: 5,
    delayMs: 50,
    setTimer: timer.setTimer,
  })
  cache.lookup('ada@example.com')
  timer.fire()
  await settle()
  assert.equal(cache.lookup('ada@example.com'), null)
})

// The promise cache: shared loads, kept hits, misses that expire, and the size limit.
import { assert, test } from 'orca/testing'
import { createTtlCache } from './ttl-cache.ts'

test('concurrent asks share one load and a found value stays', async () => {
  const cache = createTtlCache<string>({ max: 10, missTtlMs: 1000, now: () => 0 })
  let loads = 0
  const load = async (): Promise<string> => {
    loads++
    return 'picture'
  }
  const both = await Promise.all([cache.get('a', load), cache.get('a', load)])
  assert.deepEqual(both, ['picture', 'picture'])
  assert.equal(await cache.get('a', load), 'picture')
  assert.equal(loads, 1)
})

test('a miss or a failed load is remembered until its time is up', async () => {
  let clock = 0
  const cache = createTtlCache<string>({ max: 10, missTtlMs: 1000, now: () => clock })
  let loads = 0
  const answers: (string | null | Error)[] = [null, new Error('offline'), 'late']
  const load = async (): Promise<string | null> => {
    const next = answers[loads++]
    if (next instanceof Error) throw next
    return next
  }
  assert.equal(await cache.get('a', load), null)
  clock = 999
  assert.equal(await cache.get('a', load), null)
  assert.equal(loads, 1)
  clock = 1000
  assert.equal(await cache.get('a', load), null)
  assert.equal(loads, 2)
  clock = 2000
  assert.equal(await cache.get('a', load), 'late')
  clock = 9_999_999
  assert.equal(await cache.get('a', load), 'late')
  assert.equal(loads, 3)
})

test('a load that throws before returning a promise is a miss', async () => {
  const cache = createTtlCache<string>({ max: 10, missTtlMs: 1000, now: () => 0 })
  const load = (): Promise<string | null> => {
    throw new Error('sync failure')
  }
  assert.equal(await cache.get('a', load), null)
})

test('the oldest entry goes first when the cache is full', async () => {
  const cache = createTtlCache<string>({ max: 2, missTtlMs: 1000, now: () => 0 })
  const loaded: string[] = []
  const loader = (key: string) => async (): Promise<string> => {
    loaded.push(key)
    return key
  }
  await cache.get('a', loader('a'))
  await cache.get('b', loader('b'))
  await cache.get('c', loader('c'))
  await cache.get('b', loader('b'))
  await cache.get('a', loader('a'))
  assert.deepEqual(loaded, ['a', 'b', 'c', 'a'])
})

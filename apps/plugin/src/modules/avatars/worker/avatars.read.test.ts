// The reader end to end with a fake network: sources per host, caching, the GitLab memory and the
// setting.
import { assert, test } from 'orca/testing'
import type { Fetch } from './avatar-download.ts'
import { createAvatarReader, emailsOf } from './avatars.read.ts'
import { parseRemote } from './avatar-source.ts'

const PNG = Uint8Array.from([137, 80, 78, 71])
const PNG_URL = 'data:image/png;base64,iVBORw=='
const GITLAB = parseRemote('git@gitlab.example.org:team/app.git')

type Route = (url: string) => Response | null

/** A network that answers by URL and counts the calls; unknown URLs are a 404. */
const network = (route: Route) => {
  const calls: string[] = []
  const fetchImpl: Fetch = async (input) => {
    const url = String(input)
    calls.push(url)
    return route(url) ?? new Response('not found', { status: 404 })
  }
  return { calls, fetchImpl }
}

const image = (): Response => new Response(PNG, { headers: { 'content-type': 'image/png' } })

const readerWith = (fetchImpl: Fetch, over: { enabled?: boolean; now?: () => number } = {}) =>
  createAvatarReader({
    fetch: fetchImpl,
    remoteOf: async () => GITLAB,
    isEnabled: async () => over.enabled ?? true,
    now: over.now,
  })

test('a noreply address is answered by GitHub alone, the key being the lower-cased address', async () => {
  const net = network((url) =>
    url.startsWith('https://avatars.githubusercontent.com/u/9?') ? image() : null,
  )
  const out = await readerWith(net.fetchImpl).read('/r', [' 9+Octo@users.noreply.github.com '])
  assert.deepEqual(out, { '9+octo@users.noreply.github.com': PNG_URL })
  assert.equal(net.calls.length, 1)
})

test('a GitLab remote shows GitLab pictures only: its "none" is not followed by Gravatar', async () => {
  const net = network((url) => {
    if (url.includes('/api/v4/avatar?email=ada%40example.com')) {
      return new Response(JSON.stringify({ avatar_url: 'https://cdn.example.org/ada.png' }))
    }
    if (url.includes('/api/v4/avatar'))
      return new Response(JSON.stringify({ message: '404 Avatar Not Found' }), { status: 404 })
    if (url === 'https://cdn.example.org/ada.png') return image()
    if (url.startsWith('https://www.gravatar.com/avatar/')) return image()
    return null
  })
  const out = await readerWith(net.fetchImpl).read('/r', ['ada@example.com', 'bob@example.com'])
  assert.equal(out['ada@example.com'], PNG_URL)
  // GitLab says Bob has no picture: that stands, even though Gravatar would answer.
  assert.equal(out['bob@example.com'], null)
  assert.ok(net.calls.some((u) => u === 'https://cdn.example.org/ada.png'))
  assert.ok(!net.calls.some((u) => u.startsWith('https://www.gravatar.com/')))
})

const githubReader = (fetchImpl: Fetch) =>
  createAvatarReader({
    fetch: fetchImpl,
    remoteOf: async () => parseRemote('git@github.com:team/app.git'),
    isEnabled: async () => true,
  })

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test("a GitHub remote shows the GitHub account's picture; a private repository falls back to search", async () => {
  const net = network((url) => {
    if (url.startsWith('https://api.github.com/repos/team/app/commits')) {
      return json({ message: 'Not Found' }, 404)
    }
    if (url.startsWith('https://api.github.com/search/commits')) {
      return json({
        items: [{ author: { avatar_url: 'https://avatars.githubusercontent.com/u/5?v=4' } }],
      })
    }
    if (url.startsWith('https://avatars.githubusercontent.com/u/5?')) return image()
    if (url.startsWith('https://www.gravatar.com/')) return image()
    return null
  })
  const out = await githubReader(net.fetchImpl).read('/r', ['ada@example.com'])
  assert.equal(out['ada@example.com'], PNG_URL)
  assert.ok(net.calls.some((u) => u.includes('/u/5?v=4&s=')))
  assert.ok(!net.calls.some((u) => u.startsWith('https://www.gravatar.com/')))
})

test('a commit GitHub ties to no account ends the search: initials, no Gravatar', async () => {
  const net = network((url) => {
    if (url.startsWith('https://api.github.com/repos/')) return json([{ author: null }])
    if (url.startsWith('https://www.gravatar.com/')) return image()
    return null
  })
  const out = await githubReader(net.fetchImpl).read('/r', ['ada@example.com'])
  assert.deepEqual(out, { 'ada@example.com': null })
  assert.equal(net.calls.length, 1)
})

test('a server that does not answer like GitLab is asked only once', async () => {
  const net = network((url) =>
    url.startsWith('https://www.gravatar.com/') ? null : new Response('<html>'),
  )
  const reader = readerWith(net.fetchImpl)
  await reader.read('/r', ['a@example.com'])
  await reader.read('/r', ['b@example.com', 'c@example.com'])
  const asked = net.calls.filter((u) => u.startsWith('https://gitlab.example.org/'))
  assert.equal(asked.length, 1)
})

test('answers, also "none", are cached; a miss is tried again after its time', async () => {
  let clock = 0
  const net = network(() => null)
  const reader = createAvatarReader({
    fetch: net.fetchImpl,
    remoteOf: async () => null,
    isEnabled: async () => true,
    now: () => clock,
  })
  assert.deepEqual(await reader.read('/r', ['ada@example.com']), { 'ada@example.com': null })
  await reader.read('/r', ['ada@example.com'])
  assert.equal(net.calls.length, 1)
  clock = 11 * 60_000
  await reader.read('/r', ['ada@example.com'])
  assert.equal(net.calls.length, 2)
})

test('two reads at the same moment share one download', async () => {
  const net = network(() => image())
  const reader = readerWith(net.fetchImpl)
  await Promise.all([
    reader.read('/r', ['ada@example.com']),
    reader.read('/r', ['ADA@example.com']),
  ])
  assert.equal(net.calls.filter((u) => u.startsWith('https://www.gravatar.com/')).length, 1)
})

test('with the setting off every address is null and nothing is fetched', async () => {
  const net = network(() => image())
  const out = await readerWith(net.fetchImpl, { enabled: false }).read('/r', ['ada@example.com'])
  assert.deepEqual(out, { 'ada@example.com': null })
  assert.equal(net.calls.length, 0)
})

test('an offline network gives null for every address and never throws', async () => {
  const offline: Fetch = async () => {
    throw new TypeError('fetch failed')
  }
  const out = await readerWith(offline).read('/r', ['ada@example.com', 'not an address'])
  assert.deepEqual(out, { 'ada@example.com': null, 'not an address': null })
})

test('a request is validated: a list of strings, within the limit', () => {
  assert.deepEqual(emailsOf({ emails: ['a@b.c'] }), ['a@b.c'])
  assert.throws(() => emailsOf({}))
  assert.throws(() => emailsOf({ emails: 'a@b.c' }))
  assert.throws(() => emailsOf({ emails: ['a@b.c', 7] }))
  assert.throws(() => emailsOf({ emails: Array.from({ length: 500 }, (_, i) => `u${i}@b.c`) }))
})

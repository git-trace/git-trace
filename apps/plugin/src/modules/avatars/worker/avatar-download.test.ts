// Downloads with a fake fetch: images become data URLs, everything else is null.
import { assert, test } from 'orca/testing'
import { askGitlab, downloadImage, MAX_IMAGE_BYTES, type Fetch } from './avatar-download.ts'

const PNG_BYTES = Uint8Array.from([137, 80, 78, 71])
const PNG_URL = 'data:image/png;base64,iVBORw=='

const answering =
  (body: BodyInit | null, init: ResponseInit = {}): Fetch =>
  async () =>
    new Response(body, init)

const png = (extra: Record<string, string> = {}): ResponseInit => ({
  headers: { 'content-type': 'image/png', ...extra },
})

test('an image answer becomes a data URL; the type parameters are ignored', async () => {
  const fetchImpl = answering(PNG_BYTES, {
    headers: { 'content-type': 'image/png; charset=binary' },
  })
  assert.equal(await downloadImage(fetchImpl, 'https://img.example/a'), PNG_URL)
})

test('errors, empty bodies and other types give null', async () => {
  const url = 'https://img.example/a'
  assert.equal(await downloadImage(answering(PNG_BYTES, { ...png(), status: 404 }), url), null)
  assert.equal(await downloadImage(answering(null, png()), url), null)
  assert.equal(
    await downloadImage(
      answering('<html></html>', { headers: { 'content-type': 'text/html' } }),
      url,
    ),
    null,
  )
  assert.equal(
    await downloadImage(answering('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }), url),
    null,
  )
  assert.equal(await downloadImage(answering(PNG_BYTES), url), null)
})

test('a body past the cap gives null, declared or not', async () => {
  const url = 'https://img.example/a'
  const huge = new Uint8Array(MAX_IMAGE_BYTES + 1)
  assert.equal(await downloadImage(answering(huge, png()), url), null)
  const declared = answering(PNG_BYTES, png({ 'content-length': String(MAX_IMAGE_BYTES + 1) }))
  assert.equal(await downloadImage(declared, url), null)
  const justFits = new Uint8Array(MAX_IMAGE_BYTES)
  const fitting = await downloadImage(answering(justFits, png()), url)
  assert.ok(fitting?.startsWith('data:image/png;base64,'))
})

test('a network failure or a timeout gives null instead of throwing', async () => {
  const offline: Fetch = async () => {
    throw new TypeError('fetch failed')
  }
  assert.equal(await downloadImage(offline, 'https://img.example/a'), null)
  const step = {
    kind: 'gitlab',
    origin: 'https://gl.example',
    apiUrl: 'https://gl.example/api',
  } as const
  assert.deepEqual(await askGitlab(offline, step), { kind: 'not-gitlab' })
})

test('the request is a plain GET that follows redirects with a deadline', async () => {
  let seen: RequestInit | undefined
  const spy: Fetch = async (_url, init) => {
    seen = init
    return new Response(PNG_BYTES, png())
  }
  await downloadImage(spy, 'https://img.example/a')
  assert.equal(seen?.redirect, 'follow')
  assert.ok(seen?.signal instanceof AbortSignal)
})

test('asking GitLab: JSON with a picture, a 404 message, and a page that is not JSON', async () => {
  const step = {
    kind: 'gitlab',
    origin: 'https://gl.example',
    apiUrl: 'https://gl.example/api',
  } as const
  const json = { headers: { 'content-type': 'application/json' } }
  assert.deepEqual(
    await askGitlab(
      answering(JSON.stringify({ avatar_url: 'https://cdn.example/a.png' }), json),
      step,
    ),
    { kind: 'avatar', url: 'https://cdn.example/a.png' },
  )
  assert.deepEqual(
    await askGitlab(
      answering(JSON.stringify({ message: '404 Avatar Not Found' }), { ...json, status: 404 }),
      step,
    ),
    { kind: 'none' },
  )
  assert.deepEqual(await askGitlab(answering('<html>sign in</html>'), step), { kind: 'not-gitlab' })
})

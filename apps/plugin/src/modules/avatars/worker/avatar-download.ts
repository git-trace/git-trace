// The network side of avatars: downloads a picture as a data: URL and asks a GitLab server or
// GitHub for a picture's address. Every failure (offline, timeout, bad certificate, wrong type, too large) is a
// plain "nothing": callers never see an exception and nothing is logged. `fetch` is passed in so
// that tests run without a network.
import {
  readGithubAnswer,
  readGitlabAnswer,
  type AvatarStep,
  type GithubAnswer,
  type GitlabAnswer,
} from './avatar-source.ts'

export type Fetch = typeof fetch

export const FETCH_TIMEOUT_MS = 5000
export const MAX_IMAGE_BYTES = 256 * 1024
const MAX_JSON_BYTES = 32 * 1024

// SVG is left out: it can carry markup, and a photo is all that is wanted here.
const IMAGE_TYPE = /^image\/(?!svg)[a-z0-9.+-]+$/

type Answer = { status: number; ok: boolean; type: string; bytes: Buffer }

/** Reads a body but gives up (null) as soon as it grows past `max`, so a huge answer is never held. */
const readCapped = async (stream: ReadableStream<Uint8Array> | null, max: number) => {
  if (!stream) return Buffer.concat([])
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(chunks)
    total += value.length
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
}

/** One GET with a deadline over the whole answer; redirects are followed. null on any failure. */
const get = async (
  fetchImpl: Fetch,
  url: string,
  accept: string,
  max: number,
): Promise<Answer | null> => {
  try {
    const res = await fetchImpl(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept },
    })
    const declared = Number(res.headers.get('content-length') ?? 0)
    if (declared > max) {
      await res.body?.cancel().catch(() => undefined)
      return null
    }
    const bytes = await readCapped(res.body, max)
    if (!bytes) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    return { status: res.status, ok: res.ok, type, bytes }
  } catch {
    return null
  }
}

/** The picture at `url` as "data:<type>;base64,...", or null unless it is a small raster image. */
export const downloadImage = async (fetchImpl: Fetch, url: string): Promise<string | null> => {
  const got = await get(fetchImpl, url, 'image/*', MAX_IMAGE_BYTES)
  if (!got || !got.ok || got.bytes.length === 0 || !IMAGE_TYPE.test(got.type)) return null
  return `data:${got.type};base64,${got.bytes.toString('base64')}`
}

/** A JSON answer, or null when nothing readable came back. */
const getJson = async (fetchImpl: Fetch, url: string, accept: string) => {
  const got = await get(fetchImpl, url, accept, MAX_JSON_BYTES)
  if (!got) return null
  try {
    return { status: got.status, body: JSON.parse(got.bytes.toString('utf8')) as unknown }
  } catch {
    return null
  }
}

/** Asks a server's GitLab endpoint for the address of a picture. */
export const askGitlab = async (
  fetchImpl: Fetch,
  step: Extract<AvatarStep, { kind: 'gitlab' }>,
): Promise<GitlabAnswer> => {
  const got = await getJson(fetchImpl, step.apiUrl, 'application/json')
  return got ? readGitlabAnswer(got.status, got.body, step.origin) : { kind: 'not-gitlab' }
}

/** Asks GitHub's API which account made a commit with the address, for that account's picture. */
export const askGithub = async (
  fetchImpl: Fetch,
  step: Extract<AvatarStep, { kind: 'github' }>,
): Promise<GithubAnswer> => {
  const got = await getJson(fetchImpl, step.apiUrl, 'application/vnd.github+json')
  return got ? readGithubAnswer(got.body, step.size) : { kind: 'unknown' }
}

// One version of an image file as a data URL, for the side-by-side image diff.
import { readFile, stat } from 'node:fs/promises'
import type { ImageSource } from '#src/modules/diff/diff.types.ts'
import { assertPaths, assertRev } from '../../../core/worker/git-guards.ts'
import { GitError, hostPath, runGitBuffer } from '../../../core/worker/git-runner.ts'

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  svg: 'image/svg+xml',
}
const MAX_BYTES = 15 * 1024 * 1024

export const imageMime = (file: string): string | undefined =>
  MIME[file.split('.').pop()?.toLowerCase() ?? '']

/** url null: the file is not in that version, or too large to show (size says which). */
export const readImage = async (
  repo: string,
  file: string,
  src: ImageSource,
): Promise<{ url: string | null; size: number }> => {
  assertPaths([file])
  if (file.startsWith('/') || file.split('/').includes('..')) throw new GitError('Invalid path')
  const mime = imageMime(file)
  if (!mime) throw new GitError('Not an image file')
  let buf: Buffer
  try {
    if (src.at === 'disk') {
      const full = hostPath(repo, file)
      const { size } = await stat(full)
      if (size > MAX_BYTES) return { url: null, size }
      buf = await readFile(full)
    } else {
      const spec = src.at === 'index' ? `:${file}` : `${assertRev(src.rev)}:${file}`
      buf = await runGitBuffer(repo, ['cat-file', 'blob', spec], { maxBytes: MAX_BYTES })
    }
  } catch (err) {
    if (err instanceof GitError && /Invalid/.test(err.message)) throw err
    return { url: null, size: 0 }
  }
  return { url: `data:${mime};base64,${buf.toString('base64')}`, size: buf.length }
}

// Turns the full screenshots from capture-shots.mjs into the website's images, at 2x and 1x, in both
// themes. Sources are 2x WebP files named <shot>.webp and <shot>-light.webp.
//
//   node site-images.mjs --from <dir with the screenshots>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
export const IMAGES = join(HERE, '../../src/assets/images')

/** Screens shown on the page, in both themes (the page follows the visitor's colour scheme). */
export const WHOLE = ['log', 'changes', 'board', 'switcher', 'merge', 'blame', 'diff']

const ffmpeg = (input, filter, output) =>
  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    input,
    '-vf',
    filter,
    '-c:v',
    'libwebp',
    '-quality',
    '84',
    '-compression_level',
    '6',
    output,
  ])

export const makeSiteImages = (from) => {
  const out = join(IMAGES, 'demo')
  mkdirSync(out, { recursive: true })
  for (const suffix of ['', '-light']) {
    for (const name of WHOLE) {
      const src = join(from, `${name}${suffix}.webp`)
      if (!existsSync(src)) throw new Error(`missing screenshot ${src}`)
      ffmpeg(src, 'null', join(out, `${name}${suffix}.webp`))
      ffmpeg(src, 'scale=iw/2:-1:flags=lanczos', join(out, `${name}${suffix}-sm.webp`))
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--from')
  if (i === -1) throw new Error('usage: node site-images.mjs --from <dir>')
  makeSiteImages(resolve(process.argv[i + 1]))
  console.log(`wrote ${IMAGES}/demo`)
}

// Records the website's demo video and screenshots of Git Trace on the demo repository, through the
// harness (harness.mjs), in headless Chrome. A drawn pointer shows where each click lands.
//
//   node record-demo.mjs --demo <dir> [--theme dark|light] [--out <dir>] [--harness http://127.0.0.1:4400]
// Writes <out>/demo-<theme>.mp4 and <out>/demo-<theme>.jpg (poster), and the chapter start times to
// src/data/demo-chapters-<theme>.json for the website's chapter list.
// The run commits in the demo repository, so it rebuilds the repository first.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { createDriver } from './demo-driver.mjs'
import { scenes } from './demo-scenes.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const DEMO = resolve(arg('demo', ''))
const THEME = arg('theme', 'dark')
const OUT = resolve(arg('out', join(HERE, '../../public/demo')))
const HARNESS = arg('harness', 'http://127.0.0.1:4400')
const W = 1440
const H = 900
const SCALE = 4 / 3
const FPS = 30

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

execFileSync('bash', [join(HERE, 'make-demo-repo.sh'), DEMO], { stdio: 'ignore' })
mkdirSync(OUT, { recursive: true })
mkdirSync(join(HERE, '../../src/data'), { recursive: true })
const frames = join(OUT, `.frames-${THEME}`)
rmSync(frames, { recursive: true, force: true })
mkdirSync(frames)

const page = await launch({ width: W, height: H, scale: SCALE })
await page.goto(`${HARNESS}/__stage.html?theme=${THEME}&panel=460`)

const ctx = await createDriver(page)
const { waitFor } = ctx
await waitFor('panel', '.c-log_row', 'Merge branch')
await waitFor('panel', '.c-avatar img', '')
await sleep(1200)

let n = 0
let first = 0
page.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const t = metadata.timestamp
  if (!first) first = t
  writeFileSync(
    join(frames, `${String(n++).padStart(6, '0')}-${Math.round((t - first) * 1000)}.jpg`),
    Buffer.from(data, 'base64'),
  )
  void page.send('Page.screencastFrameAck', { sessionId })
})
await page.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })
const started = Date.now()
const chapters = []
for (const scene of scenes) {
  chapters.push({ id: scene.id, time: Math.round((Date.now() - started) / 100) / 10 })
  console.log(`${scene.id} at ${chapters.at(-1).time}s`)
  await scene.run(ctx)
}
await sleep(1500)
await page.send('Page.stopScreencast')
await sleep(300)
await page.close()

// Frames arrive only when something changes: hold each one until the next, then resample to FPS.
const files = execFileSync('ls', [frames]).toString().trim().split('\n')
const list = files.map((f, i) => {
  const t = Number(f.split('-')[1].replace('.jpg', ''))
  const next = files[i + 1] ? Number(files[i + 1].split('-')[1].replace('.jpg', '')) : t + 1500
  return `file '${join(frames, f)}'\nduration ${((next - t) / 1000).toFixed(3)}`
})
list.push(`file '${join(frames, files.at(-1))}'`)
writeFileSync(join(frames, 'list.txt'), list.join('\n'))
const mp4 = join(OUT, `demo-${THEME}.mp4`)
execFileSync('ffmpeg', [
  '-y',
  '-v',
  'error',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  join(frames, 'list.txt'),
  '-vf',
  `fps=${FPS},scale=1920:1200:flags=lanczos,format=yuv420p`,
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '24',
  '-movflags',
  '+faststart',
  '-an',
  mp4,
])
// The poster is a frame of the merge chapter, with the three columns of the merge tab open.
const posterAt = String((chapters.find((c) => c.id === 'merge')?.time ?? 0) + 10)
execFileSync('ffmpeg', [
  '-y',
  '-v',
  'error',
  '-ss',
  posterAt,
  '-i',
  mp4,
  '-frames:v',
  '1',
  '-q:v',
  '3',
  join(OUT, `demo-${THEME}.jpg`),
])
writeFileSync(
  join(HERE, `../../src/data/demo-chapters-${THEME}.json`),
  `${JSON.stringify(chapters, null, 2)}\n`,
)
rmSync(frames, { recursive: true, force: true })
console.log(`wrote ${mp4} (${files.length} frames)`)

// Takes screenshots of Git Trace on the demo repository through the harness, in headless Chrome at
// twice the CSS size, as WebP files in <out> (a temp folder by default). Rebuilds the demo
// repository first. After the light run, site-images.mjs makes the website's images from them.
//
//   node capture-shots.mjs --demo <dir> [--theme dark|light] [--out <dir>] [--harness http://127.0.0.1:4400]
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { createDriver } from './demo-driver.mjs'
import { makeSiteImages } from './site-images.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const DEMO = resolve(arg('demo', ''))
const THEME = arg('theme', 'dark')
const OUT = resolve(arg('out', join(tmpdir(), 'git-trace-shots')))
const HARNESS = arg('harness', 'http://127.0.0.1:4400')
const W = 1440
const H = 900
const PANEL = 460
const CTRL = 2
const suffix = THEME === 'dark' ? '' : `-${THEME}`

execFileSync('bash', [join(HERE, 'make-demo-repo.sh'), DEMO], { stdio: 'ignore' })
mkdirSync(OUT, { recursive: true })

const page = await launch({ width: W, height: H, scale: 2 })
const CLIPS = {
  panel: { x: W - PANEL, y: 0, width: PANEL, height: H },
  editor: { x: 0, y: 0, width: W - PANEL - 1, height: H },
  stage: { x: 0, y: 0, width: W, height: H },
}

/** Saves one region of the page as <name>.webp at 2x. */
const shot = async (name, clip) => {
  const { data } = await page.send('Page.captureScreenshot', {
    format: 'png',
    clip: { ...clip, scale: 1 },
  })
  const png = join(OUT, `.${name}.png`)
  writeFileSync(png, Buffer.from(data, 'base64'))
  const file = `${name}${suffix}`
  const webp = (out, scale) =>
    execFileSync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      png,
      '-vf',
      `scale=iw*${scale}:-1:flags=lanczos`,
      '-c:v',
      'libwebp',
      '-quality',
      '84',
      '-compression_level',
      '6',
      join(OUT, out),
    ])
  webp(`${file}.webp`, 1)
  rmSync(png)
  console.log(`saved ${file}`)
}

const open = async (panelW = PANEL) => {
  await page.goto(`${HARNESS}/__stage.html?theme=${THEME}&panel=${panelW}`)
  const d = await createDriver(page, { pointer: false, start: { x: 4, y: H - 4 } })
  await d.waitFor('panel', '.c-log_row', 'Merge branch')
  await d.waitFor('panel', '.c-avatar img', '')
  return d
}
const rest = (d) => d.moveTo({ x: 4, y: H - 4 })
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const d = await open()
await pause(800)
await shot('log', CLIPS.panel)

await d.click('panel', '.c-log_row', 'feat(blame,diff): syntax colours')
await d.waitFor('panel', '#detailsPane .c-file', 'blame-render.ts')
await d.click('panel', '#detailsPane .c-file', 'blame-render.ts')
await d.waitFor('editor', '.p-difftab_bar', 'blame-render.ts')
await rest(d)
await pause(1500)
await shot('details', CLIPS.panel)
await shot('diff', CLIPS.editor)
await shot('stage-diff', CLIPS.stage)

const main = join(DEMO, 'git-trace')
await d.openTab('blame', {
  repo: main,
  path: 'apps/plugin/src/core/worker/git-runner.ts',
  rev: null,
  mode: 'blame',
})
await d.waitFor('editor', '.p-blame_bar', 'git-runner.ts')
await pause(2500)
await shot('blame', CLIPS.editor)
await d.click('editor', '[data-mode=history]')
await pause(2500)
await rest(d)
await shot('history', CLIPS.editor)

await d.click('panel', '.c-tab[data-tab=changes]')
await d.waitFor('panel', '#changesList .c-file', 'overlay.ts')
await d.click('panel', '#changesList .c-file', 'overlay.ts')
await d.waitFor('editor', '.p-difftab_bar', 'overlay.ts')
await rest(d)
await pause(1200)
await shot('changes', CLIPS.panel)
await shot('stage-changes', CLIPS.stage)

await d.click('panel', '.c-tab[data-tab=board]')
await d.waitFor('panel', '.c-wt_name', 'git-trace-ipc')
await rest(d)
await pause(1500)
await shot('board', CLIPS.panel)

await d.key('k', CTRL)
await d.waitFor('panel', '.c-sw_item', 'git-trace-ipc')
await pause(800)
await shot('switcher', CLIPS.panel)
await d.type('ipc', 60)
await d.key('Enter')
await d.waitFor('panel', '#banner', 'Merge in progress')
await d.click('panel', '[data-banner=resolve]')
await d.waitFor('panel', '#conflictsModal [data-cf=merge]', 'Merge')
await d.click('panel', '#conflictsModal [data-cf=merge]')
await d.waitFor('editor', '.p-merge_take', '')
await rest(d)
await pause(1500)
await shot('conflicts', CLIPS.panel)
await shot('merge', CLIPS.editor)
await shot('stage-merge', CLIPS.stage)

// The panel opened wide: branch tree, log and commit details side by side.
const wide = await open(1100)
if (!(await wide.has('panel', '.c-tree_label', 'main')))
  await wide.click('panel', '#toggleBranches')
await wide.click('panel', '.c-log_row', "Merge branch 'perf/graph-lanes'")
await wide.waitFor('panel', '#detailsPane .c-file', 'ui.constants')
await rest(wide)
await pause(1500)
await shot('wide-log', { x: W - 1100, y: 0, width: 1100, height: H })

await page.close()
// Both themes are needed for the contact sheet, so the site images are made after the light run.
if (THEME === 'light') makeSiteImages(OUT)

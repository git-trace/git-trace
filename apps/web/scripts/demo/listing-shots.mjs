// Takes Git Trace's images for Orca's plugin catalog (apps/plugin/images, named in orca-plugin.json)
// on the demo repository, through the harness, in headless Chrome. The catalog keeps screenshots at
// 1920x1200 at most and shows the cover about 800 CSS pixels wide, so each window is drawn straight
// at the size its image is kept at (nothing is scaled afterwards), and the cover's window is small
// enough for its text to stay readable on the page. Rebuilds the demo repository first.
//
//   node listing-shots.mjs --demo <dir> [--harness http://127.0.0.1:4400]
import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { createDriver } from './demo-driver.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const OUT = resolve(HERE, '../../../plugin/images')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const DEMO = resolve(arg('demo', ''))
const HARNESS = arg('harness', 'http://127.0.0.1:4400')
/** Wider than 440 CSS pixels, or the log drops its author column. */
const PANEL = 460
const CTRL = 2
/** Window sizes in CSS pixels, and the device pixel ratio that draws each at its image's size. */
const SHOTS = { width: 1280, height: 800, scale: 1920 / 1280 }
const COVER = { width: 1024, height: 640, scale: 1600 / 1024 }
/** The merge editor's three columns need Orca's usual window to show whole conflict lines. */
const MERGE = { width: 1440, height: 900, scale: 1920 / 1440 }

execFileSync('bash', [join(HERE, 'make-demo-repo.sh'), DEMO], { stdio: 'ignore' })
const page = await launch(SHOTS)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const resize = async ({ width, height, scale }) => {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  })
  await pause(1200)
}

/** Saves the whole window as <name>.webp, lossless, so the catalog encodes it only once. */
const shot = async (name, size = SHOTS) => {
  if (size !== SHOTS) await resize(size)
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  if (size !== SHOTS) await resize(SHOTS)
  const png = join(OUT, `.${name}.png`)
  writeFileSync(png, Buffer.from(data, 'base64'))
  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    png,
    '-c:v',
    'libwebp',
    '-lossless',
    '1',
    '-compression_level',
    '6',
    join(OUT, `${name}.webp`),
  ])
  rmSync(png)
  console.log(`saved ${name}`)
}

const open = async (theme, panel = PANEL) => {
  await page.goto(`${HARNESS}/__stage.html?theme=${theme}&panel=${panel}`)
  const d = await createDriver(page, { pointer: false, start: { x: 4, y: SHOTS.height - 4 } })
  await d.waitFor('panel', '.c-log_row', 'Merge branch')
  await d.waitFor('panel', '.c-avatar img', '')
  return d
}
const rest = (d) => d.moveTo({ x: 4, y: SHOTS.height - 4 })

/** Opens one file of a commit in the diff tab, from the log. */
const openDiff = async (d) => {
  await d.click('panel', '.c-log_row', 'fix(branches): pull the branch')
  await d.waitFor('panel', '#detailsPane .c-file', 'branch-picker.view.ts')
  await d.click('panel', '#detailsPane .c-file', 'branch-picker.view.ts')
  await d.waitFor('editor', '.p-difftab_bar', 'branch-picker.view.ts')
  await rest(d)
  await pause(1500)
}

// The light run comes first: the dark one ends on another worktree.
const light = await open('light')
await openDiff(light)
await light.key('k', CTRL)
await light.waitFor('panel', '.c-sw_item', 'git-trace-ipc')
await pause(800)
await shot('light')

const d = await open('dark')
await openDiff(d)
await shot('cover', COVER)

await d.openTab('blame', {
  repo: join(DEMO, 'git-trace'),
  path: 'apps/plugin/src/core/worker/git-runner.ts',
  rev: null,
  mode: 'blame',
})
await d.waitFor('editor', '.p-blame_bar', 'git-runner.ts')
await d.click('panel', '.c-tab[data-tab=board]')
await d.waitFor('panel', '.c-wt_name', 'git-trace-ipc')
await rest(d)
await pause(2500)
await shot('blame')

// The panel opened across the whole window: branch tree, log and commit details side by side.
const wide = await open('dark', SHOTS.width)
if (!(await wide.has('panel', '.c-tree_label', 'main')))
  await wide.click('panel', '#toggleBranches')
await wide.click('panel', '.c-log_row', "Merge branch 'perf/graph-lanes'")
await wide.waitFor('panel', '#detailsPane .c-file', 'ui.constants')
await rest(wide)
await pause(1500)
await shot('wide')

// The ipc worktree stopped on a conflict: its banner opens the conflicts dialog, then the merge tab.
const m = await open('dark')
await m.click('panel', '.c-tab[data-tab=changes]')
await m.key('k', CTRL)
await m.waitFor('panel', '.c-sw_item', 'git-trace-ipc')
await m.type('ipc', 60)
await m.key('Enter')
await m.waitFor('panel', '#banner', 'Merge in progress')
await m.click('panel', '[data-banner=resolve]')
await m.waitFor('panel', '#conflictsModal [data-cf=merge]', 'Merge')
await m.click('panel', '#conflictsModal [data-cf=merge]')
await m.waitFor('editor', '.p-merge_take', '')
await m.click('panel', '#conflictsModal [data-cf=close]')
await m.waitFor('panel', '#changesList .c-file', 'request.service.ts')
await rest(m)
await pause(1500)
await shot('merge', MERGE)

await page.close()

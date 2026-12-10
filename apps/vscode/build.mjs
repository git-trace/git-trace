// Builds the VS Code extension from the Orca plugin's sources into dist/: the extension host bundle
// (the plugin's worker and the VS Code adapter), one browser bundle per page plus the frame shim,
// the page stylesheets and the pages themselves. A few plugin files are swapped for VS Code ones.
import { build } from 'esbuild'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginSrc = path.resolve(here, '../plugin/src')
const dist = path.join(here, 'dist')
const pages = path.join(dist, 'webview')

/** Page name -> its entry script in the plugin. */
const PAGES = {
  panel: 'shell/panel-main.ts',
  merge: 'modules/conflicts/ui/merge-main.ts',
  diff: 'modules/diff/ui/diff-main.ts',
  blame: 'modules/blame/ui/blame-main.ts',
}
const STYLES = ['main', 'merge', 'diff', 'blame']

/** Plugin files that only make sense in Orca: its CLI that reveals the panel, the host's name and
 *  how text is written with AI (VS Code can ask Copilot). */
const SWAPS = {
  'core/worker/reveal-panel.ts': 'src/host/reveal-panel.ts',
  'core/shared/host-name.ts': 'src/host/host-name.ts',
  'core/worker/ai-text.ts': 'src/host/ai-text.ts',
}

const swapOrcaFiles = {
  name: 'swap-orca-files',
  setup: (b) =>
    b.onResolve({ filter: /(reveal-panel|host-name|ai-text)\.ts$/ }, (args) => {
      const asked = path.resolve(args.resolveDir, args.path)
      const swap = SWAPS[path.relative(pluginSrc, asked).split(path.sep).join('/')]
      return swap ? { path: path.join(here, swap) } : undefined
    }),
}

const common = {
  bundle: true,
  logLevel: 'warning',
  tsconfig: path.join(here, 'tsconfig.json'),
  plugins: [swapOrcaFiles],
  legalComments: 'none',
}

await rm(dist, { recursive: true, force: true })
await mkdir(pages, { recursive: true })

await Promise.all([
  build({
    ...common,
    entryPoints: [path.join(here, 'src/extension.ts')],
    outfile: path.join(dist, 'extension.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
  }),
  build({
    ...common,
    entryPoints: Object.values(PAGES).map((p) => ({
      in: path.join(pluginSrc, p),
      out: path.basename(p, '.ts'),
    })),
    outdir: pages,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
  }),
  build({
    ...common,
    entryPoints: [path.join(here, 'src/frame/orca-frame.shim.ts')],
    outfile: path.join(pages, 'orca-frame.js'),
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  }),
  build({
    ...common,
    entryPoints: [
      ...STYLES.map((s) => ({ in: path.join(pluginSrc, `assets/styles/${s}.css`), out: s })),
      { in: path.join(here, 'src/frame/theme-bridge.css'), out: 'theme-bridge' },
    ],
    outdir: pages,
  }),
  ...Object.keys(PAGES).map((page) =>
    copyFile(path.join(pluginSrc, `${page}.html`), path.join(pages, `${page}.html`)),
  ),
])
process.stdout.write(`Built ${path.relative(process.cwd(), dist)}\n`)

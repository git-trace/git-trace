// The esbuild plugin that puts VS Code's versions of a few plugin files into a bundle. The build and
// the tests that run the extension host's code share it.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginSrc = path.resolve(here, '../plugin/src')

/** Plugin files that only make sense in Orca: its CLI that reveals the panel, the host's name and
 *  how text is written with AI (VS Code can ask Copilot). */
const SWAPS = {
  'core/worker/reveal-panel.ts': 'src/host/reveal-panel.ts',
  'core/shared/host-name.ts': 'src/host/host-name.ts',
  'core/worker/ai-text.ts': 'src/host/ai-text.ts',
}

/** Start processes for these files only, so that git is the one VS Code uses (host/git-process.ts). */
const GIT_STARTERS = ['git-runner.ts', 'git-write.ts'].map((file) =>
  path.join(pluginSrc, 'core/worker', file),
)
const GIT_PROCESS = path.join(here, 'src/host/git-process.ts')

export const swapOrcaFiles = {
  name: 'swap-orca-files',
  setup: (b) => {
    b.onResolve({ filter: /^node:child_process$/ }, (args) =>
      GIT_STARTERS.includes(args.importer) ? { path: GIT_PROCESS } : undefined,
    )
    b.onResolve({ filter: /(reveal-panel|host-name|ai-text)\.ts$/ }, (args) => {
      const asked = path.resolve(args.resolveDir, args.path)
      const swap = SWAPS[path.relative(pluginSrc, asked).split(path.sep).join('/')]
      return swap ? { path: path.join(here, swap) } : undefined
    })
  },
}

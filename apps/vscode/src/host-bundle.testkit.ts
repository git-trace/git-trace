// Runs extension host code in Node's tests: a file is bundled as build.mjs does it, and what it
// imports from `vscode` is the stand-in a test gives.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'

const appDir = path.resolve(import.meta.dirname, '..')
const nodeRequire = createRequire(import.meta.url)
// Named through a variable: the build script has no types.
const swapsFile = '../build.swaps.mjs'

/** The exports of one file of src, on a stand-in for VS Code. */
export const loadOnVscode = async <T>(file: string, vscode: object): Promise<T> => {
  const { swapOrcaFiles } = await import(swapsFile)
  const { outputFiles } = await build({
    entryPoints: [path.join(appDir, 'src', file)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
    tsconfig: path.join(appDir, 'tsconfig.json'),
    plugins: [swapOrcaFiles],
    logLevel: 'silent',
  })
  const module = { exports: {} as T }
  const load = (name: string): unknown => (name === 'vscode' ? vscode : nodeRequire(name))
  new Function('require', 'module', 'exports', outputFiles[0].text)(load, module, module.exports)
  return module.exports
}

/** VS Code's EventEmitter, as far as the extension uses it. */
export class FakeEmitter<T> {
  private readonly listeners = new Set<(value: T) => unknown>()
  readonly event = (listener: (value: T) => unknown) => {
    this.listeners.add(listener)
    return { dispose: () => void this.listeners.delete(listener) }
  }
  fire(value: T): void {
    for (const listener of this.listeners) listener(value)
  }
  dispose(): void {
    this.listeners.clear()
  }
}

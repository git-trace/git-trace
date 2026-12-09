// Brings the Git panel into view for a palette command. A plugin has no host call for that, so the
// worker starts the CLI that ships inside Orca (`orca plugin open <key> --panel git`).
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CONTENT_HASH = /^[0-9a-f]{64}$/i
const KEY_PART = /^[a-z0-9][a-z0-9-]*$/i
const DEFAULT_ID = 'git-trace'
const CLI_TIMEOUT_MS = 15_000

/**
 * The key Orca registers this copy under. An installed plugin sits in plugins/<key>/<content hash>/;
 * a folder loaded for development is known as local.<id>.
 */
export const pluginKeyFor = (root: string, id: string): string => {
  const segments = root.split(/[\\/]+/).filter(Boolean)
  const [key = '', hash = ''] = segments.slice(-2)
  // A key is "<publisher>.<id>": two dot-separated parts, each starting with a letter or digit.
  const parts = key.split('.')
  const wellFormed = parts.length === 2 && parts.every((part) => KEY_PART.test(part))
  const installed = CONTENT_HASH.test(hash) && wellFormed && key.endsWith(`.${id}`)
  return installed ? key : `local.${id}`
}

/**
 * The CLI inside the running app. A bare `orca` from PATH is not an option: on Linux that name
 * belongs to the screen reader.
 */
export const orcaCli = (
  resourcesPath: string | undefined,
  platform: string = process.platform,
  exists = existsSync,
): string | null => {
  if (!resourcesPath?.length) return null
  const onWindows = platform === 'win32'
  const joiner = onWindows ? path.win32 : path.posix
  const names = onWindows ? ['orca.exe'] : ['orca', 'orca-ide']
  const found = names.map((name) => joiner.join(resourcesPath, 'bin', name)).find((p) => exists(p))
  return found ?? null
}

// This file is src/core/worker/reveal-panel.ts; the plugin folder (with the manifest) is three up.
const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

let cachedKey: string | undefined

const ownKey = (): string => {
  if (cachedKey !== undefined) return cachedKey
  let id = DEFAULT_ID
  try {
    const manifest = JSON.parse(readFileSync(path.join(pluginRoot, 'orca-plugin.json'), 'utf8'))
    id = manifest.id || id
  } catch {
    // no readable manifest: fall back to the default id
  }
  cachedKey = pluginKeyFor(pluginRoot, id)
  return cachedKey
}

/** Runs the CLI and resolves with its stdout, or null when it failed or timed out. */
const runCli = (cli: string, args: string[]): Promise<string | null> =>
  new Promise((done) => {
    execFile(cli, args, { timeout: CLI_TIMEOUT_MS, windowsHide: true }, (err, stdout) =>
      done(err ? null : String(stdout)),
    )
  })

/** Opens a panel of this plugin in Orca's right sidebar; true when Orca confirms it is shown. */
export const revealPanel = async (panel: string): Promise<boolean> => {
  const cli = orcaCli((process as unknown as { resourcesPath?: string }).resourcesPath)
  if (!cli) return false
  const which = ['--panel', panel]
  const reply = await runCli(cli, ['plugin', 'open', ownKey(), ...which, '--json'])
  if (reply === null) return false
  try {
    return JSON.parse(reply).ok === true
  } catch {
    return false
  }
}

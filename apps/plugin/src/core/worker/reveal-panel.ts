// Brings the Git panel into view from a palette command. Plugins have no host call for this, so the
// worker runs Orca's own CLI (`orca plugin open <key> --panel git`), which ships inside the app.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The key Orca knows this copy by: an installed plugin lives in plugins/<key>/<content hash>/,
 * a development folder loads as local.<id>.
 */
export const pluginKeyFor = (root: string, id: string): string => {
  const parts = root.split(/[\\/]+/).filter(Boolean)
  const [hash, key] = [parts.at(-1) ?? '', parts.at(-2) ?? '']
  if (
    /^[0-9a-f]{64}$/i.test(hash) &&
    /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/i.test(key) &&
    key.endsWith(`.${id}`)
  )
    return key
  return `local.${id}`
}

/** Orca's CLI inside the running app; never a bare `orca` from PATH (on Linux that is the screen reader). */
export const orcaCli = (
  resourcesPath: string | undefined,
  platform: string = process.platform,
  exists = existsSync,
): string | null => {
  if (!resourcesPath) return null
  const join = platform === 'win32' ? path.win32.join : path.posix.join
  for (const name of platform === 'win32' ? ['orca.exe'] : ['orca', 'orca-ide']) {
    const file = join(resourcesPath, 'bin', name)
    if (exists(file)) return file
  }
  return null
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

let ownKey: string | null = null
const pluginKey = (): string => {
  if (ownKey) return ownKey
  let id = 'git-trace'
  try {
    id = JSON.parse(readFileSync(path.join(root, 'orca-plugin.json'), 'utf8')).id || id
  } catch {
    // keep the default id
  }
  ownKey = pluginKeyFor(root, id)
  return ownKey
}

/** Opens a panel of this plugin in Orca's right sidebar; true when Orca says it is shown. */
export const revealPanel = (panel: string): Promise<boolean> => {
  const cli = orcaCli((process as unknown as { resourcesPath?: string }).resourcesPath)
  if (!cli) return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile(
      cli,
      ['plugin', 'open', pluginKey(), '--panel', panel, '--json'],
      { timeout: 15_000, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(false)
        try {
          resolve(JSON.parse(stdout).ok === true)
        } catch {
          resolve(false)
        }
      },
    )
  })
}

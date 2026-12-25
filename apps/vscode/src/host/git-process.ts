// Which git the extension starts. The plugin runs the `git` on the PATH; VS Code also has the
// `git.path` setting and looks where installers put git, so both start the same one. git-runner.ts
// (reads) and git-write.ts (writes) get this `spawn` in place of node:child_process, options untouched
// (see build.swaps.mjs).
import * as childProcess from 'node:child_process'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import * as vscode from 'vscode'

/** The built-in Git extension may be slow to start; without its answer the PATH decides. */
const ASK_TIMEOUT_MS = 5_000

type GitExtension = { getAPI(version: 1): { git: { path: string } } }

let gitFile = 'git'

export const spawn = (
  file: string,
  args: readonly string[],
  options: childProcess.SpawnOptions,
): childProcess.ChildProcess => childProcess.spawn(file === 'git' ? gitFile : file, args, options)

/** The git VS Code found itself; null when its Git extension is off or found none. */
const gitOfVscode = async (): Promise<string | null> => {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git')
  if (!extension) return null
  const exports = await extension.activate()
  return exports.getAPI(1).git.path || null
}

/**
 * The first file `git.path` names; it takes one path or several to try in turn. Only the person's own
 * settings count: with the Git extension off, VS Code no longer knows that a workspace may not set it,
 * and a repository could name a program of its own.
 */
const gitOfSetting = async (): Promise<string | null> => {
  const setting = vscode.workspace.getConfiguration('git').inspect<string | string[] | null>('path')
  const value = setting?.globalValue
  for (const file of [value ?? []].flat()) {
    if (!path.isAbsolute(file)) continue
    const found = await stat(file).catch(() => null)
    if (found?.isFile()) return file
  }
  return null
}

/** Looks git up once, before anything runs it. */
export const locateGit = async (): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ASK_TIMEOUT_MS)
  })
  const asked = gitOfVscode().catch(() => null)
  gitFile = (await Promise.race([asked, late])) ?? (await gitOfSetting()) ?? 'git'
  clearTimeout(timer)
}
